-- Initial MVP schema. Source of truth: docs/architecture/database-schema.md
-- (ADR-0009). Until the first release this is the only migration and is
-- edited in place (ADR-0015); reset a local database with `pnpm db:fresh`.
--
-- Conventions: ids are UUID v7 text, timestamps ISO-8601 UTC text, booleans
-- INTEGER 0/1, structured request parts JSON text (validated by serde in Rust).
-- Secrets are stored in plaintext (ADR-0008).

CREATE TABLE collections (
    id          TEXT    PRIMARY KEY NOT NULL,
    name        TEXT    NOT NULL,
    description TEXT,
    sort_order  INTEGER NOT NULL,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);

CREATE TABLE folders (
    id               TEXT    PRIMARY KEY NOT NULL,
    collection_id    TEXT    NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    parent_folder_id TEXT    REFERENCES folders (id) ON DELETE CASCADE,
    name             TEXT    NOT NULL,
    sort_order       INTEGER NOT NULL,
    created_at       TEXT    NOT NULL,
    updated_at       TEXT    NOT NULL
);

CREATE INDEX folders_tree_idx ON folders (collection_id, parent_folder_id, sort_order);

CREATE TABLE requests (
    id            TEXT    PRIMARY KEY NOT NULL,
    collection_id TEXT    NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    folder_id     TEXT    REFERENCES folders (id) ON DELETE CASCADE,
    name          TEXT    NOT NULL,
    method        TEXT    NOT NULL
        CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS')),
    url           TEXT    NOT NULL,
    params_json   TEXT    NOT NULL,
    headers_json  TEXT    NOT NULL,
    body_json     TEXT    NOT NULL,
    auth_json     TEXT    NOT NULL,
    sort_order    INTEGER NOT NULL,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);

CREATE INDEX requests_tree_idx ON requests (collection_id, folder_id, sort_order);

-- Environment groups whose variables their environments inherit (ADR-0014).
CREATE TABLE environment_groups (
    id         TEXT    PRIMARY KEY NOT NULL,
    name       TEXT    NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL,
    created_at TEXT    NOT NULL,
    updated_at TEXT    NOT NULL
);

CREATE TABLE environment_group_variables (
    id         TEXT    PRIMARY KEY NOT NULL,
    group_id   TEXT    NOT NULL REFERENCES environment_groups (id) ON DELETE CASCADE,
    key        TEXT    NOT NULL,
    value      TEXT    NOT NULL,
    is_secret  INTEGER NOT NULL DEFAULT 0 CHECK (is_secret IN (0, 1)),
    enabled    INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    sort_order INTEGER NOT NULL,
    UNIQUE (group_id, key)
);

CREATE TABLE environments (
    id         TEXT    PRIMARY KEY NOT NULL,
    group_id   TEXT    REFERENCES environment_groups (id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    is_active  INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    sort_order INTEGER NOT NULL,
    created_at TEXT    NOT NULL,
    updated_at TEXT    NOT NULL
);

-- Names are unique per group; ungrouped environments share the '' group.
CREATE UNIQUE INDEX environments_group_name ON environments (COALESCE(group_id, ''), name);

CREATE INDEX environments_group_idx ON environments (group_id, sort_order);

-- At most one active environment.
CREATE UNIQUE INDEX environments_one_active ON environments (is_active) WHERE is_active = 1;

CREATE TABLE environment_variables (
    id             TEXT    PRIMARY KEY NOT NULL,
    environment_id TEXT    NOT NULL REFERENCES environments (id) ON DELETE CASCADE,
    key            TEXT    NOT NULL,
    value          TEXT    NOT NULL,
    is_secret      INTEGER NOT NULL DEFAULT 0 CHECK (is_secret IN (0, 1)),
    enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    sort_order     INTEGER NOT NULL,
    UNIQUE (environment_id, key)
);

CREATE TABLE history_entries (
    id                      TEXT    PRIMARY KEY NOT NULL,
    request_id              TEXT    REFERENCES requests (id) ON DELETE SET NULL,
    environment_id          TEXT    REFERENCES environments (id) ON DELETE SET NULL,
    request_snapshot_json   TEXT    NOT NULL,
    method                  TEXT    NOT NULL,
    url                     TEXT    NOT NULL,
    status_code             INTEGER,
    status_text             TEXT,
    duration_ms             INTEGER,
    response_size_bytes     INTEGER,
    response_headers_json   TEXT,
    response_content_type   TEXT,
    response_body           TEXT,
    response_body_truncated INTEGER NOT NULL DEFAULT 0 CHECK (response_body_truncated IN (0, 1)),
    error_code              TEXT,
    error_message           TEXT,
    created_at              TEXT    NOT NULL
);

CREATE INDEX history_entries_created_at_idx ON history_entries (created_at DESC);
CREATE INDEX history_entries_request_id_idx ON history_entries (request_id);

CREATE TABLE tab_session (
    id         TEXT    PRIMARY KEY NOT NULL,
    request_id TEXT    REFERENCES requests (id) ON DELETE SET NULL,
    title      TEXT    NOT NULL,
    draft_json TEXT,
    position   INTEGER NOT NULL,
    is_active  INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1))
);

CREATE TABLE app_settings (
    key        TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL
);
