import assert from "node:assert/strict";
import { test } from "node:test";
import { canjear, huella, identificar, nuevaLlave, olvidarVistas, type Entorno } from "../server/acceso.ts";
import { ejecutar, subirImagen } from "../server/acciones.ts";
import { crearD1 } from "./d1.ts";

const WEB = "https://ejemplo.pages.dev/";
const entrar = (env: Entorno, headers: Record<string, string>, url = WEB) => { olvidarVistas(); return identificar(new Request(url, { headers }), env); };
const cookie = (l: string) => ({ cookie: `otra=1; __Host-registro=${l}` });
const bearer = (l: string) => ({ authorization: `Bearer ${l}` });
async function meter(db: D1Database, tipo: string, caduca: number | null = null) {
  const l = nuevaLlave();
  await db.prepare("INSERT INTO llaves (huella, tipo, nombre, creada, caduca) VALUES (?, ?, ?, 0, ?)").bind(await huella(l), tipo, `n-${tipo}`, caduca).run();
  return l;
}
const enUnaHora = () => Date.now() + 3_600_000;

test("una invitación da acceso una sola vez", async () => {
  const { db, sqlite } = crearD1();
  const inv = await meter(db, "invitacion", enUnaHora());
  const [a, b] = await Promise.all([canjear(db, inv), canjear(db, inv)]);
  const llave = a ?? b;
  assert.ok(llave && !(a && b), "de dos intentos a la vez solo vale uno");
  assert.equal(await canjear(db, inv), null);
  assert.deepEqual(await entrar({ DB: db }, cookie(llave)), { tipo: "dueno", nombre: "" });
  assert.equal(await entrar({ DB: db }, cookie(inv)), null, "la invitación no sirve de llave");
  assert.equal(JSON.stringify(sqlite.prepare("SELECT * FROM llaves").all()).includes(llave), false, "en la base solo está la huella");
  sqlite.exec("UPDATE llaves SET anulada = 1 WHERE tipo = 'dueno'");
  assert.equal(await entrar({ DB: db }, cookie(llave)), null, "anulada");
});
test("invitaciones que no valen", async () => {
  const { db, sqlite } = crearD1();
  const anulada = await meter(db, "invitacion", enUnaHora());
  sqlite.exec("UPDATE llaves SET anulada = 1");
  const malas = [anulada, await meter(db, "invitacion", 1), await meter(db, "invitacion", null), await meter(db, "pc"), nuevaLlave(), "", "' OR 1=1 --", null, 5, {}];
  for (const m of malas) assert.equal(await canjear(db, m), null);
});
test("sin una llave válida no entra nadie", async () => {
  const { db } = crearD1();
  const env = { DB: db };
  const dueno = await meter(db, "dueno"), pc = await meter(db, "pc");
  assert.equal((await entrar(env, bearer(pc)))?.tipo, "pc");
  const malas: Record<string, string>[] = [
    {}, cookie(""), cookie(nuevaLlave()), bearer(nuevaLlave()), cookie(await huella(dueno)), { cookie: `x__Host-registro=${dueno}` },
    bearer(dueno), cookie(pc), { authorization: pc }, { ...cookie(dueno), ...bearer("mala") }, bearer(await meter(db, "pc", 1)),
  ];
  for (const [i, h] of malas.entries()) assert.equal(await entrar(env, h), null, `caso ${i}`);
});
test("solo la web de este PC entra sin llave", async () => {
  const { db } = crearD1();
  assert.equal((await entrar({ DB: db, LOCAL: "1" }, {}, "http://localhost:8788/"))?.tipo, "dueno");
  assert.equal(await entrar({ DB: db, LOCAL: "1" }, {}), null);
  assert.equal(await entrar({ DB: db }, {}, "http://localhost:8788/"), null);
});

test("la llave del PC solo sirve para importar", async () => {
  const { db } = crearD1();
  const pc = { tipo: "pc", nombre: "PC" } as const;
  assert.equal((await ejecutar(db, { action: "playniteEstado", args: {} }, pc)).status, 200);
  for (const a of ["listHistory", "getGame", "updateGame", "deleteGame", "deleteCredit"]) assert.equal((await ejecutar(db, { action: a, args: { id: 1 } }, pc)).status, 403, a);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer;
  for (const t of ["caratula", "captura"]) assert.equal((await subirImagen(db, new URL(`http://x/img?juego=1&tipo=${t}`), png, pc)).status, 403, t);
});
