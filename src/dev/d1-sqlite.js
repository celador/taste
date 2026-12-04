// A small D1 stand-in on node:sqlite, for tests and the local dev server only.
import { DatabaseSync } from "node:sqlite";

export function sqliteD1(path = ":memory:") {
  const raw = new DatabaseSync(path);
  const statement = (sql, args = []) => ({
    bind: (...a) => statement(sql, a),
    async run() {
      const r = raw.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(r.changes) } };
    },
    async first() {
      return raw.prepare(sql).get(...args) ?? null;
    },
    async all() {
      return { success: true, results: raw.prepare(sql).all(...args) };
    },
  });
  return { raw, prepare: (sql) => statement(sql), exec: (sql) => raw.exec(sql) };
}
