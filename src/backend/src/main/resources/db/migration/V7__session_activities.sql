-- What was done in each break, in order: songs played, articles read, videos watched and games played.
-- Sessions recorded before this migration keep only their counters.

CREATE TABLE session_activities (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    position INT NOT NULL,
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('MUSIC', 'NEWS', 'VIDEO', 'GAME')),
    title VARCHAR(300) NOT NULL,
    detail VARCHAR(300),
    url VARCHAR(1000),
    occurred_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_session_activities_session ON session_activities (session_id, position);
