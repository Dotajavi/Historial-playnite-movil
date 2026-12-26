// Lleva a la web publicada, recién creada y vacía, lo que hay en la base local.
// Se usa una sola vez, al instalar:  npm run subir-datos
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

const LOCAL = process.env.REGISTRO_LOCAL ?? ".wrangler/state";
// REGISTRO_DESTINO: otra base local en vez de la publicada, para ensayar.
const destino = process.env.REGISTRO_DESTINO ? ["--local", "--persist-to", process.env.REGISTRO_DESTINO] : ["--remote", "--env", "production"];
const TABLAS = ["games", "credit_shots", "activity", "playnite_sessions", "playnite_game_ids", "playnite_ignored"];
function d1(...args: string[]): string {
  return execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "registro-juegos", ...destino, "--yes", "--json", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 1e8, env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" } });
}
function contar(): number {
  const s = d1("--command", "SELECT count(*) n FROM games");
  return JSON.parse(s.slice(s.indexOf("[")))[0].results[0].n;
}
const texto = (v: SQLOutputValue): string => (v === null ? "NULL" : typeof v === "string" ? `'${v.replaceAll("'", "''")}'` : String(v));

const dir = join(LOCAL, "v3/d1/miniflare-D1DatabaseObject");
const base = new DatabaseSync(join(dir, readdirSync(dir).find((f) => /^[0-9a-f]{64}\.sqlite$/.test(f))!), { readOnly: true });
const juegos = Number(base.prepare("SELECT count(*) n FROM games").get()!.n);
if (!juegos) throw new Error("La base local está vacía: ejecuta antes «npm run web» y «npm run importar».");
if (contar()) throw new Error("La web publicada ya tiene juegos: no se toca nada.");

const tmp = mkdtempSync(join(tmpdir(), "registro-"));
try {
  const ficheros: string[] = [];
  let sql = "";
  const cerrar = () => {
    if (!sql) return;
    ficheros.push(join(tmp, `${ficheros.length}.sql`));
    writeFileSync(ficheros.at(-1)!, sql);
    sql = "";
  };
  // Las imágenes van primero y se pueden repetir: si algo falla a medias, basta
  // con volver a ejecutarlo. D1 admite 100 KB por instrucción: van en trozos.
  const TROZO = 80_000;
  for (const r of base.prepare("SELECT key, content_type, bytes, created_at FROM images ORDER BY key").iterate()) {
    const h = Buffer.from(r.bytes as Uint8Array).toString("hex");
    sql += `INSERT OR REPLACE INTO images (key, content_type, bytes, created_at) VALUES (${texto(r.key!)}, ${texto(r.content_type!)}, x'${h.slice(0, TROZO)}', ${r.created_at});\n`;
    for (let i = TROZO; i < h.length; i += TROZO) sql += `UPDATE images SET bytes = CAST(bytes || x'${h.slice(i, i + TROZO)}' AS BLOB) WHERE key = ${texto(r.key!)};\n`;
    if (sql.length > 3e7) cerrar();
  }
  cerrar();
  for (const t of TABLAS) {
    const columnas = base.prepare(`PRAGMA table_info(${t})`).all().map((c) => String(c.name));
    let filas: string[] = [], largo = 0;
    const soltar = () => {
      if (filas.length) sql += `INSERT INTO ${t} (${columnas.join(", ")}) VALUES ${filas.join(",")};\n`;
      filas = []; largo = 0;
    };
    for (const r of base.prepare(`SELECT * FROM ${t}`).iterate()) {
      const fila = `(${columnas.map((c) => texto(r[c]!)).join(",")})`;
      const l = Buffer.byteLength(fila);
      if (largo + l > 60_000 || filas.length >= 200) soltar();
      filas.push(fila); largo += l;
    }
    soltar();
  }
  cerrar();
  for (const [i, f] of ficheros.entries()) { console.log(`Subiendo parte ${i + 1} de ${ficheros.length}…`); d1("--file", f); }
  const subidos = contar();
  if (subidos !== juegos) throw new Error(`Han llegado ${subidos} juegos de ${juegos}.`);
  console.log(`Listo: ${juegos} juegos en la web.`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
