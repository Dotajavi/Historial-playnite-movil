// D1 de mentira sobre node:sqlite, con sus dos límites que más importan:
// 100 parámetros por consulta y batch() que entra entero o no entra.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export function crearD1() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(f, dir), "utf8"));
  const preparar = (sql: string, datos: SQLInputValue[] = []) => ({
    bind: (...v: unknown[]) => {
      if (v.length > 100) throw new Error("D1: too many SQL variables");
      return preparar(sql, v.map((x) => (x instanceof ArrayBuffer ? new Uint8Array(x) : x)) as SQLInputValue[]);
    },
    all: async () => ({ results: sqlite.prepare(sql).all(...datos) }),
    first: async () => sqlite.prepare(sql).get(...datos) ?? null,
    run: async () => sqlite.prepare(sql).run(...datos),
  });
  const d1 = {
    prepare: (sql: string) => preparar(sql),
    batch: async (pasos: ReturnType<typeof preparar>[]) => {
      sqlite.exec("BEGIN");
      try {
        const r = [];
        for (const p of pasos) r.push(await p.all());
        sqlite.exec("COMMIT");
        return r;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db: d1 as unknown as D1Database, sqlite };
}
