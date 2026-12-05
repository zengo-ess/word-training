import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

interface TemplateDeck {
  id: string;
  name: string;
  language: string;
}

interface TemplateWord {
  id: string;
  foreign_word: string;
  native_word: string;
  transcription: string | null;
  example_sentence: string | null;
  image_url: string | null;
  audio_url: string | null;
}

// Встроенные колоды (is_builtin = 1) — скрытые шаблоны. Пользователь получает
// их личные копии и дальше правит как свои, не задевая других.
// Картинки и озвучка общие: копия ссылается на те же файлы. Это безопасно,
// потому что удаление озвучки идёт по id слова, а у копии он свой.
// Прогресс пользователя по словам шаблона (если он учил их до появления копий)
// переезжает на слова копии.
export function copyTemplatesToUser(db: Database.Database, userId: string): void {
  const templates = db
    .prepare("SELECT id, name, language FROM decks WHERE is_builtin = 1 ORDER BY created_at ASC")
    .all() as TemplateDeck[];
  const listWords = db.prepare(
    `SELECT id, foreign_word, native_word, transcription, example_sentence, image_url, audio_url
     FROM words WHERE deck_id = ? ORDER BY created_at ASC`,
  );
  const insertDeck = db.prepare(
    "INSERT INTO decks (id, name, is_builtin, user_id, language) VALUES (?, ?, 0, ?, ?)",
  );
  const insertWord = db.prepare(
    `INSERT INTO words (id, deck_id, foreign_word, native_word, transcription, example_sentence, image_url, audio_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const moveProgress = db.prepare("UPDATE progress SET word_id = ? WHERE user_id = ? AND word_id = ?");
  const markCopied = db.prepare("UPDATE users SET templates_copied = 1 WHERE id = ?");

  db.transaction(() => {
    for (const template of templates) {
      const deckId = randomUUID();
      insertDeck.run(deckId, template.name, userId, template.language);
      for (const w of listWords.all(template.id) as TemplateWord[]) {
        const wordId = randomUUID();
        insertWord.run(
          wordId,
          deckId,
          w.foreign_word,
          w.native_word,
          w.transcription,
          w.example_sentence,
          w.image_url,
          w.audio_url,
        );
        moveProgress.run(wordId, userId, w.id);
      }
    }
    markCopied.run(userId);
  })();
}

// Для пользователей, зарегистрированных до появления шаблонов
export function copyTemplatesToPendingUsers(db: Database.Database): void {
  const pending = db.prepare("SELECT id FROM users WHERE templates_copied = 0").all() as { id: string }[];
  for (const { id } of pending) {
    copyTemplatesToUser(db, id);
  }
}
