package com.breakly.dto;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import com.breakly.entity.BreakSession;
import com.breakly.entity.SessionActivity;
import com.breakly.entity.ServiceType;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

// DTOs for recording and querying break sessions and user streak statistics.
public final class SessionDto {

    private SessionDto() {
    }

    public record CreateSessionRequest(
            @NotNull UUID clientId,
            @NotNull Instant startedAt,
            @NotNull Instant endedAt,
            @Min(1) int plannedSeconds,
            @Min(0) int actualSeconds,
            @NotNull BreakSession.EndReason endReason,
            @Min(0) int musicSeconds,
            @Min(0) int articlesOpened,
            @Min(0) int videosWatched,
            @Min(0) Integer gamesPlayed, // optional: older clients and queued offline sessions omit it
            Set<ServiceType> servicesUsed,
            // optional: what was done, in order. Entries are cleaned up by the service rather than rejected,
            // so a session queued offline is never refused because of one odd title.
            @Size(max = MAX_ACTIVITIES) List<ActivityDto> activities) {
    }

    public static final int MAX_ACTIVITIES = 100;

    /** A song (title, artist), an article (title, source), a video (title, channel) or a game (title, publisher). */
    public record ActivityDto(ServiceType kind, String title, String detail, String url, Instant at) {

        public static ActivityDto from(SessionActivity a) {
            return new ActivityDto(a.getKind(), a.getTitle(), a.getDetail(), a.getUrl(), a.getOccurredAt());
        }
    }

    public record SessionResponse(
            UUID id,
            UUID clientId,
            Instant startedAt,
            Instant endedAt,
            int plannedSeconds,
            int actualSeconds,
            BreakSession.EndReason endReason,
            int musicSeconds,
            int articlesOpened,
            int videosWatched,
            int gamesPlayed,
            Set<ServiceType> servicesUsed,
            List<ActivityDto> activities) {

        public static SessionResponse from(BreakSession s) {
            return new SessionResponse(s.getId(), s.getClientId(), s.getStartedAt(), s.getEndedAt(),
                    s.getPlannedSeconds(), s.getActualSeconds(), s.getEndReason(), s.getMusicSeconds(),
                    s.getArticlesOpened(), s.getVideosWatched(), s.getGamesPlayed(), s.getServicesUsed(),
                    s.getActivities().stream().map(ActivityDto::from).toList());
        }
    }

    public record PageResponse<T>(List<T> items, int page, int size, long totalElements, boolean hasNext) {
    }

    public record StatsResponse(int currentStreak, int longestStreak, long totalSessions, long totalMinutes) {
    }
}

