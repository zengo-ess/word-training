/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable sonarjs/no-duplicate-string */
import { describe, it, expect, beforeEach } from "vitest";
import type Database from "better-sqlite3";
import { createConnection } from "../../db/connection.js";
import { runMigrations } from "../../db/migrate.js";
import { createUser, getUser } from "../../auth/users.repository.js";
import { upsertProgress } from "../../training/progress.repository.js";
import { listDecks } from "../decks.repository.js";
import { copyTemplatesToUser, copyTemplatesToPendingUsers } from "../deckTemplates.js";

const TEMPLATE_EN = "6f1c2b7e-3d4a-4f5b-8c9d-0e1f2a3b4c5d";
const TEMPLATE_DE = "a7b8c9d0-e1f2-4a3b-9c4d-5e6f7a8b9c0d";
const TEMPLATE_WORD = "c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f";

let db: Database.Database;

beforeEach(() => {
  db = createConnection(":memory:");
  runMigrations(db);
  db.prepare("INSERT INTO decks (id, name, is_builtin, language) VALUES (?, ?, 1, 'en')").run(TEMPLATE_EN, "Животные");
  db.prepare("INSERT INTO decks (id, name, is_builtin, language) VALUES (?, ?, 1, 'de')").run(TEMPLATE_DE, "Tiere");
  db.prepare(
    `INSERT INTO words (id, deck_id, foreign_word, native_word, transcription, image_url, audio_url)
     VALUES (?, ?, 'cat', 'кот', '/kæt/', '/uploads/cat.webp', '/uploads/audio/cat.m4a')`,
  ).run(TEMPLATE_WORD, TEMPLATE_EN);
});

function wordsOf(deckId: string): { id: string; foreign_word: string; image_url: string; audio_url: string }[] {
  return db.prepare("SELECT * FROM words WHERE deck_id = ?").all(deckId) as {
    id: string;
    foreign_word: string;
    image_url: string;
    audio_url: string;
  }[];
}

describe("copyTemplatesToUser", () => {
  it("выдаёт личные копии всех шаблонов обоих языков с теми же картинками и озвучкой", () => {
    const user = createUser(db, "Аня", "salt:hash");
    copyTemplatesToUser(db, user.id);

    const en = listDecks(db, user.id, "en");
    const de = listDecks(db, user.id, "de");
    expect(en.map((d) => d.name)).toEqual(["Животные"]);
    expect(de.map((d) => d.name)).toEqual(["Tiere"]);
    expect(en[0].is_builtin).toBe(0);
    expect(en[0].id).not.toBe(TEMPLATE_EN);

    const [copy] = wordsOf(en[0].id);
    expect(copy.foreign_word).toBe("cat");
    expect(copy.id).not.toBe(TEMPLATE_WORD);
    expect(copy.image_url).toBe("/uploads/cat.webp");
    expect(copy.audio_url).toBe("/uploads/audio/cat.m4a");
    expect(getUser(db, user.id)?.templates_copied).toBe(1);
  });

  it("копии разных пользователей независимы", () => {
    const a = createUser(db, "Аня", "salt:a");
    const b = createUser(db, "Саша", "salt:b");
    copyTemplatesToUser(db, a.id);
    copyTemplatesToUser(db, b.id);

    const deckA = listDecks(db, a.id, "en")[0];
    db.prepare("DELETE FROM words WHERE deck_id = ?").run(deckA.id);

    const deckB = listDecks(db, b.id, "en")[0];
    expect(wordsOf(deckB.id)).toHaveLength(1);
    expect(wordsOf(TEMPLATE_EN)).toHaveLength(1);
  });

  it("переносит прогресс пользователя со слов шаблона на слова копии", () => {
    const user = createUser(db, "Саша", "salt:hash");
    upsertProgress(db, user.id, TEMPLATE_WORD, { currentType: 3, learnedAt: null, nextReviewAt: null });
    copyTemplatesToUser(db, user.id);

    const [copy] = wordsOf(listDecks(db, user.id, "en")[0].id);
    const rows = db.prepare("SELECT word_id FROM progress WHERE user_id = ?").all(user.id) as { word_id: string }[];
    expect(rows).toEqual([{ word_id: copy.id }]);
  });
});

describe("copyTemplatesToPendingUsers", () => {
  it("выдаёт копии только тем, кто их ещё не получал", () => {
    const done = createUser(db, "Аня", "salt:a");
    copyTemplatesToUser(db, done.id);
    const pending = createUser(db, "Саша", "salt:b");

    copyTemplatesToPendingUsers(db);
    copyTemplatesToPendingUsers(db);

    expect(listDecks(db, done.id, "en")).toHaveLength(1);
    expect(listDecks(db, pending.id, "en")).toHaveLength(1);
  });
});
