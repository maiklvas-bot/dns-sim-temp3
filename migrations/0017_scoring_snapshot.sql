-- Балл считает сервер: снимок оценок на старте смены и происхождение сохранённого балла.
ALTER TABLE simulation_sessions ADD COLUMN scoring_snapshot_json TEXT;
ALTER TABLE session_results ADD COLUMN score_source TEXT;
