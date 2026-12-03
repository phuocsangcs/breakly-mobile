package com.breakly;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import com.breakly.entity.User;
import com.breakly.repository.UserRepository;

// End-to-end tests for what a break contained (V7 session_activities) against a real PostgreSQL:
// order is kept, junk entries are dropped instead of failing the upload, old clients still work, users are isolated.
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class SessionActivitiesIntegrationTests {

    @Autowired
    MockMvc mvc;

    @Autowired
    UserRepository users;

    UUID alice;
    UUID bob;

    @BeforeEach
    void setUp() {
        alice = users.save(new User("alice-" + UUID.randomUUID() + "@test.dev", "x", "Alice")).getId();
        bob = users.save(new User("bob-" + UUID.randomUUID() + "@test.dev", "x", "Bob")).getId();
    }

    private static String session(UUID clientId, String activitiesJson) {
        return """
                {"clientId":"%s","startedAt":"2026-12-01T08:00:00Z","endedAt":"2026-12-01T08:20:00Z",
                 "plannedSeconds":1200,"actualSeconds":1200,"endReason":"COMPLETED",
                 "musicSeconds":300,"articlesOpened":1,"videosWatched":1,"gamesPlayed":1,
                 "servicesUsed":["MUSIC","NEWS","VIDEO","GAME"]%s}
                """.formatted(clientId, activitiesJson == null ? "" : ",\"activities\":" + activitiesJson);
    }

    @Test
    void keepsActivitiesInOrderAndDropsUnusableOnes() throws Exception {
        String longTitle = "x".repeat(400);
        String activities = """
                [{"kind":"MUSIC","title":"Snowfall","detail":"Joystock","at":"2026-12-01T08:01:00Z"},
                 {"kind":"NEWS","title":"  ","detail":"VnExpress"},
                 {"kind":"NEWS","title":"%s","detail":"VnExpress","url":"https://vnexpress.net/a.html"},
                 {"title":"No kind"},
                 {"kind":"VIDEO","title":"Rain sounds","detail":"Calm Channel","url":"https://youtu.be/abc"},
                 {"kind":"GAME","title":"Wordle","detail":"The New York Times"}]
                """.formatted(longTitle);

        mvc.perform(post("/api/v1/sessions").with(jwt().jwt(j -> j.subject(alice.toString())))
                .contentType(MediaType.APPLICATION_JSON).content(session(UUID.randomUUID(), activities)))
                .andExpect(status().is2xxSuccessful())
                .andExpect(jsonPath("$.activities.length()").value(4));

        mvc.perform(get("/api/v1/sessions").with(jwt().jwt(j -> j.subject(alice.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].activities.length()").value(4))
                .andExpect(jsonPath("$.items[0].activities[0].kind").value("MUSIC"))
                .andExpect(jsonPath("$.items[0].activities[0].title").value("Snowfall"))
                .andExpect(jsonPath("$.items[0].activities[0].at").value("2026-12-01T08:01:00Z"))
                .andExpect(jsonPath("$.items[0].activities[1].title").value("x".repeat(300)))
                .andExpect(jsonPath("$.items[0].activities[2].url").value("https://youtu.be/abc"))
                // Undated entries take the session start.
                .andExpect(jsonPath("$.items[0].activities[3].at").value("2026-12-01T08:00:00Z"))
                .andExpect(jsonPath("$.items[0].activities[3].detail").value("The New York Times"));

        // Bob does not see Alice's break.
        mvc.perform(get("/api/v1/sessions").with(jwt().jwt(j -> j.subject(bob.toString()))))
                .andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    void sessionsFromOlderClientsHaveNoActivities() throws Exception {
        mvc.perform(post("/api/v1/sessions").with(jwt().jwt(j -> j.subject(alice.toString())))
                .contentType(MediaType.APPLICATION_JSON).content(session(UUID.randomUUID(), null)))
                .andExpect(status().is2xxSuccessful())
                .andExpect(jsonPath("$.activities.length()").value(0));
    }
}
