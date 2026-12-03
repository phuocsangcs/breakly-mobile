package com.breakly.client;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import com.breakly.common.AppException;
import com.breakly.common.ErrorCode;
import com.breakly.config.AppProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

// Jamendo API v3 client (free Creative Commons music). The client_id never leaves the server.
@Component
public class JamendoClient {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Track(
            String id,
            String name,
            int duration,
            @JsonProperty("artist_name") String artistName,
            @JsonProperty("album_name") String albumName,
            String image,
            String audio,
            String shareurl,
            @JsonProperty("license_ccurl") String licenseUrl,
            @JsonProperty("audiodownload") String audioDownload,
            @JsonProperty("audiodownload_allowed") Boolean audioDownloadAllowed) {

        /** MP3 download link, only when the artist allows downloads for this track. */
        public String downloadUrl() {
            return Boolean.TRUE.equals(audioDownloadAllowed) && audioDownload != null && !audioDownload.isBlank()
                    ? audioDownload
                    : null;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Headers(String status, int code, @JsonProperty("error_message") String errorMessage) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record TracksResponse(Headers headers, List<Track> results) {
    }

    private static final Logger log = LoggerFactory.getLogger(JamendoClient.class);

    // Separate client for the audio probes: short timeouts, many small requests in parallel.
    private static final HttpClient PROBE = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private final RestClient http;
    private final AppProperties.Jamendo cfg;

    public JamendoClient(RestClient externalRestClient, AppProperties props) {
        this.http = externalRestClient;
        this.cfg = props.jamendo();
    }

    public List<Track> tracksByTag(String tag, int limit) {
        if (cfg.clientId() == null || cfg.clientId().isBlank()) {
            throw new AppException(ErrorCode.UPSTREAM_UNAVAILABLE, "Music provider is not configured");
        }
        // Jamendo sometimes answers "success" with zero results for a tag that normally has hundreds of
        // tracks; an immediate retry usually returns the full list.
        List<Track> tracks = List.of();
        for (int attempt = 0; attempt < EMPTY_RESULT_ATTEMPTS && tracks.isEmpty(); attempt++) {
            tracks = fetch(tag, limit);
        }
        return withoutMissingAudio(tag, tracks);
    }

    /**
     * Jamendo still lists some tracks whose audio file is gone: the stream link answers 404 with an HTML page,
     * so the app's player stays silent. Each link is probed for its first byte (in parallel) and those tracks
     * are dropped. A probe that times out or cannot connect keeps the track, so a slow network never empties a station.
     */
    private List<Track> withoutMissingAudio(String tag, List<Track> tracks) {
        List<CompletableFuture<Boolean>> missing = tracks.stream().map(t -> audioMissing(t.audio())).toList();
        List<Track> kept = new ArrayList<>(tracks.size());
        for (int i = 0; i < tracks.size(); i++) {
            if (!missing.get(i).join()) {
                kept.add(tracks.get(i));
            }
        }
        if (kept.size() < tracks.size()) {
            log.info("Jamendo tag '{}': dropped {} of {} tracks whose audio is missing", tag,
                    tracks.size() - kept.size(), tracks.size());
        }
        return kept;
    }

    private static CompletableFuture<Boolean> audioMissing(String url) {
        if (url == null || url.isBlank()) {
            return CompletableFuture.completedFuture(true);
        }
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(5))
                    .header("Range", "bytes=0-0")
                    .header("User-Agent", "BreaklyBackend/1.0")
                    .GET()
                    .build();
            return PROBE.sendAsync(req, HttpResponse.BodyHandlers.discarding())
                    .thenApply(r -> r.statusCode() >= 400
                            || !r.headers().firstValue("Content-Type").orElse("audio/mpeg").startsWith("audio"))
                    .exceptionally(e -> false);
        } catch (IllegalArgumentException e) {
            return CompletableFuture.completedFuture(true);
        }
    }

    private static final int EMPTY_RESULT_ATTEMPTS = 3;

    private List<Track> fetch(String tag, int limit) {
        try {
            TracksResponse res = http.get()
                    .uri(cfg.baseUrl() + "/tracks/?client_id={cid}&format=json&limit={limit}&fuzzytags={tag}"
                            + "&audioformat=mp32&audiodlformat=mp32&imagesize=300&order=popularity_total",
                            cfg.clientId(), limit, tag)
                    .retrieve()
                    .body(TracksResponse.class);
            if (res == null || res.headers() == null || !"success".equals(res.headers().status())) {
                String msg = res != null && res.headers() != null ? res.headers().errorMessage() : "empty response";
                throw new AppException(ErrorCode.UPSTREAM_UNAVAILABLE, "Jamendo error: " + msg);
            }
            return res.results() == null ? List.of() : res.results();
        } catch (RestClientException e) {
            throw new AppException(ErrorCode.UPSTREAM_UNAVAILABLE, "Music provider unavailable", e);
        }
    }
}

