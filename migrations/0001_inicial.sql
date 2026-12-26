CREATE TABLE games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  -- Claves sin acentos ni mayúsculas para buscar y ordenar en SQL.
  sort_title TEXT NOT NULL DEFAULT '',
  meta_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'jugando',
  hours REAL NOT NULL DEFAULT 0,
  personal_score REAL,
  platform TEXT NOT NULL DEFAULT '',
  genres TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  finished_at TEXT,
  last_played_at TEXT,
  metacritic_score INTEGER,
  metacritic_url TEXT,
  platforms TEXT NOT NULL DEFAULT '',
  release_year INTEGER,
  times_played INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  installed INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  playnite_added_at TEXT,
  cover_key TEXT,
  metacritic_checked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX games_status_title_idx ON games (status, sort_title);
CREATE INDEX games_status_hours_idx ON games (status, hours);

CREATE TABLE credit_shots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX credit_shots_game_idx ON credit_shots (game_id);

-- Carátulas y capturas, ya reducidas en el navegador antes de subirlas.
CREATE TABLE images (
  key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER,
  game_title TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX activity_kind_id_idx ON activity (kind, id);

CREATE TABLE playnite_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  playnite_id TEXT NOT NULL DEFAULT '',
  session_at TEXT NOT NULL,  -- instante en ISO UTC
  local_at TEXT NOT NULL,    -- el mismo instante en hora de Madrid
  minutes REAL NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX playnite_sessions_game_session_unique ON playnite_sessions (game_id, session_at);
CREATE INDEX playnite_sessions_at_idx ON playnite_sessions (session_at);

CREATE TABLE playnite_game_ids (
  playnite_id TEXT PRIMARY KEY,
  game_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX playnite_game_ids_game_idx ON playnite_game_ids (game_id);

-- Ids de fichas eliminadas a mano: la importación no las vuelve a crear.
CREATE TABLE playnite_ignored (
  playnite_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Última actualización de Playnite (fila única, id = 1).
CREATE TABLE playnite_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at INTEGER,
  generated_at TEXT,
  message TEXT NOT NULL DEFAULT '',
  error TEXT,
  error_at INTEGER
);
INSERT INTO playnite_state (id) VALUES (1);
