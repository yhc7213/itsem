// d1-local.mjs — a stand-in for Cloudflare D1 built on Node's own SQLite, with the same calls worker.js uses.
// It lets the tests and the local server run the real worker without a Cloudflare account.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));

class Statement {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }

  bind(...args) { return new Statement(this.db, this.sql, args); }

  async first(column) {
    const row = this.db.prepare(this.sql).get(...this.args);
    if (row == null) return null;
    return column ? row[column] : { ...row };
  }

  async all() {
    return { success: true, results: this.db.prepare(this.sql).all(...this.args).map((r) => ({ ...r })) };
  }

  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
}

// file: a path to keep the data between runs, or ':memory:'
export function openLocalD1(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(join(HERE, 'schema.sql'), 'utf8'));
  return {
    prepare: (sql) => new Statement(db, sql),
    async batch(list) {
      const out = [];
      for (const s of list) out.push(await s.run());
      return out;
    },
    close: () => db.close(),
  };
}
