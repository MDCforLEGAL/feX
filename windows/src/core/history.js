/**
 * Persistent chat history for the Windows agent.
 * Uses the built-in node:sqlite module, so there is no native dependency.
 */
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from './config.js';
import { isHistoryMessage } from './protocol.js';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  origin TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'text',
  ts INTEGER NOT NULL,
  meta TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages (ts);
CREATE INDEX IF NOT EXISTS idx_messages_text ON messages (text);
`;

/**
 * Open (or create) the history database.
 * Pass ':memory:' as file for tests.
 */
export function openHistory(file = path.join(dataDir(), 'fex.db')) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const insert = db.prepare(
    'INSERT OR REPLACE INTO messages (id, role, text, origin, source, ts, meta) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const byTs = db.prepare('SELECT * FROM messages ORDER BY ts DESC LIMIT ?');
  const since = db.prepare('SELECT * FROM messages WHERE ts > ? ORDER BY ts ASC LIMIT ?');
  const search = db.prepare(
    'SELECT * FROM messages WHERE text LIKE ? ORDER BY ts DESC LIMIT ?',
  );
  const clear = db.prepare('DELETE FROM messages');

  const toObject = (row) => ({
    id: row.id,
    role: row.role,
    text: row.text,
    origin: row.origin,
    source: row.source,
    ts: Number(row.ts),
    meta: row.meta ? JSON.parse(row.meta) : undefined,
  });

  return {
    db,
    /** Add one message. Returns the stored message. */
    add(input) {
      const message = {
        id: input.id ?? randomUUID(),
        role: input.role ?? 'user',
        text: String(input.text ?? ''),
        origin: input.origin ?? 'windows',
        source: input.source ?? 'text',
        ts: Number(input.ts ?? Date.now()),
        meta: input.meta,
      };
      if (!isHistoryMessage(message)) throw new Error('invalid history message');
      insert.run(
        message.id,
        message.role,
        message.text,
        message.origin,
        message.source,
        message.ts,
        message.meta ? JSON.stringify(message.meta) : null,
      );
      return message;
    },
    recent(limit = 50) {
      return byTs.all(limit).map(toObject);
    },
    newerThan(ts, limit = 200) {
      return since.all(ts, limit).map(toObject);
    },
    search(query, limit = 50) {
      return search.all(`%${query}%`, limit).map(toObject);
    },
    clear() {
      clear.run();
      return true;
    },
    close() {
      try {
        db.close();
      } catch {
        /* already closed */
      }
    },
  };
}
