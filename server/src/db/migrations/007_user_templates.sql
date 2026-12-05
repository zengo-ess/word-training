-- Встроенные колоды стали шаблонами: каждый пользователь получает их личные копии.
-- Флаг отмечает, что копии уже выданы, чтобы не дублировать их при перезапуске.
ALTER TABLE users ADD COLUMN templates_copied INTEGER NOT NULL DEFAULT 0
  CHECK (templates_copied IN (0, 1));
