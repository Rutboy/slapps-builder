import { DatabaseSync } from "node:sqlite";

export const storageLimits = Object.freeze({
  value: 256 * 1024,
  space: 5 * 1024 * 1024,
  keys: 1000,
  total: 64 * 1024 * 1024,
  databasePages: 32768,
});

export class StorageFault extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const migrations = [
  `
  CREATE TABLE storage (
    environment TEXT NOT NULL,
    app_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL CHECK(json_valid(value)),
    bytes INTEGER NOT NULL CHECK(bytes >= 0),
    footprint INTEGER NOT NULL CHECK(footprint >= bytes),
    revision INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (environment, app_id, user_id, key)
  ) STRICT, WITHOUT ROWID;
`,
];
const space = "WHERE environment = ? AND app_id = ? AND user_id = ?";
const selection = space + " AND key = ?";

function transaction(database, operation) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function validValue(value, depth = 0) {
  if (depth > 64) return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  return (
    typeof value === "object" &&
    Object.values(value).every((child) => validValue(child, depth + 1))
  );
}

function validateKey(key) {
  if (
    typeof key !== "string" ||
    !key.length ||
    [...key].length > 128 ||
    /[\p{Cc}\p{Cs}]/u.test(key)
  )
    throw new StorageFault("INVALID_KEY");
}

export function openStorage(path, limits = storageLimits) {
  const database = new DatabaseSync(path, { timeout: 500 });
  try {
    database.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;");
    database.exec("PRAGMA max_page_count = " + limits.databasePages);
    transaction(database, () => {
      const { user_version: version } = database
        .prepare("PRAGMA user_version")
        .get();
      if (version < 0 || version > migrations.length)
        throw new Error("Unsupported storage schema.");
      for (let i = version; i < migrations.length; i++) {
        database.exec(migrations[i]);
        database.exec("PRAGMA user_version = " + (i + 1));
      }
    });
    const usage = database.prepare(
      `SELECT count(*) AS keys, coalesce(sum(bytes), 0) AS bytes FROM storage ${space}`,
    );
    const total = database.prepare(
      "SELECT coalesce(sum(footprint), 0) AS bytes FROM storage",
    );
    const previous = database.prepare(
      `SELECT bytes, footprint FROM storage ${selection}`,
    );
    const read = database.prepare(`SELECT value FROM storage ${selection}`);
    const list = database.prepare(
      `SELECT key FROM storage ${space} ORDER BY key`,
    );
    const rows = database.prepare(
      `SELECT key, value FROM storage ${space} ORDER BY key`,
    );
    const remove = database.prepare(`DELETE FROM storage ${selection}`);
    const clear = database.prepare(`DELETE FROM storage ${space}`);
    const write = database.prepare(`
      INSERT INTO storage VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT (environment, app_id, user_id, key) DO UPDATE SET
        value = excluded.value, bytes = excluded.bytes, footprint = excluded.footprint,
        revision = storage.revision + 1, updated_at = excluded.updated_at
    `);

    function set(scope, key, value) {
      validateKey(key);
      if (!validValue(value)) throw new StorageFault("INVALID_VALUE");
      const json = JSON.stringify(value);
      const bytes = Buffer.byteLength(json);
      const footprint =
        bytes +
        Buffer.byteLength(key) +
        scope.reduce((sum, id) => sum + Buffer.byteLength(id), 64);
      if (bytes > limits.value) throw new StorageFault("QUOTA_EXCEEDED");
      return transaction(database, () => {
        const old = previous.get(...scope, key);
        const used = usage.get(...scope);
        if (
          used.keys + (old ? 0 : 1) > limits.keys ||
          used.bytes - (old?.bytes ?? 0) + bytes > limits.space ||
          total.get().bytes - (old?.footprint ?? 0) + footprint > limits.total
        ) {
          throw new StorageFault("QUOTA_EXCEEDED");
        }
        const now = Date.now();
        write.run(...scope, key, json, bytes, footprint, now, now);
        return true;
      });
    }

    return {
      set,
      get(scope, key) {
        validateKey(key);
        const row = read.get(...scope, key);
        return row
          ? { found: true, value: JSON.parse(row.value) }
          : { found: false };
      },
      remove(scope, key) {
        validateKey(key);
        remove.run(...scope, key);
        return true;
      },
      keys: (scope) => list.all(...scope).map(({ key }) => key),
      usage: (scope) => ({ ...usage.get(...scope), limit: limits.space }),
      export: (scope) =>
        rows
          .all(...scope)
          .map(({ key, value }) => ({ key, value: JSON.parse(value) })),
      clear(scope) {
        clear.run(...scope);
        return true;
      },
      close: () => database.close(),
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
