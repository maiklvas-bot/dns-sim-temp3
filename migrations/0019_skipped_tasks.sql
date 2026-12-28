-- Правило оценки 2: показ задачи, ошибка кейса и журнал звонков переживают live-смену.
CREATE TABLE session_task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES simulation_sessions(id) ON DELETE CASCADE,
  task_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  shown_elapsed INTEGER,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX session_task_events_key_idx ON session_task_events (session_id, task_key, kind);
CREATE TABLE session_call_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES simulation_sessions(id) ON DELETE CASCADE,
  call_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX session_call_log_key_idx ON session_call_log (session_id, call_key);
ALTER TABLE session_results ADD COLUMN scoring_rule INTEGER;
ALTER TABLE session_results ADD COLUMN task_report_json TEXT;
ALTER TABLE session_results ADD COLUMN shift_end_json TEXT;
