-- Решение участника принимается один раз: ключ «канал:элемент:этап:заход» уникален в смене.
ALTER TABLE session_answers ADD COLUMN decision_key TEXT;
CREATE UNIQUE INDEX session_answers_decision_key_idx
  ON session_answers (session_id, decision_key) WHERE decision_key IS NOT NULL;
