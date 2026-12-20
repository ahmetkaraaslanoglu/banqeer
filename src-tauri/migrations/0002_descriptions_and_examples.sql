-- 0002: descriptions and saved example responses (ADR-0020).
-- Additive only: existing rows are kept as they are (ADR-0009).

-- Markdown descriptions; NULL when empty. Collections already have one.
ALTER TABLE requests ADD COLUMN description TEXT;
ALTER TABLE folders ADD COLUMN description TEXT;

-- Responses saved as examples of a request (task 0037).
CREATE TABLE request_examples (
    id            TEXT    PRIMARY KEY NOT NULL,
    request_id    TEXT    NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
    name          TEXT    NOT NULL,
    status_code   INTEGER NOT NULL,
    status_text   TEXT,
    headers_json  TEXT    NOT NULL,
    content_type  TEXT,
    body          TEXT    NOT NULL,
    sort_order    INTEGER NOT NULL,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);

CREATE INDEX request_examples_request_idx ON request_examples (request_id, sort_order);
