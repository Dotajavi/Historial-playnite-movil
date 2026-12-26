import assert from "node:assert/strict";
import { test } from "node:test";
import { acciones, subirImagen } from "../server/acciones.ts";
import { direcciones, leerFicha } from "../server/metacritic.ts";
import { crearD1 } from "./d1.ts";

const html = (d: object) => `<script type="application/ld+json" data-hid="x">${JSON.stringify({ "@type": "VideoGame", ...d })}</script>`;
const wake = html({ name: "Alan Wake II", datePublished: "2023-10-27", url: "https://www.metacritic.com/game/alan-wake-ii/", aggregateRating: { ratingValue: 89 } });

test("direcciones: romanos, & y símbolos", () => {
  assert.ok(direcciones("Alan Wake 2", 2023).includes("https://www.metacritic.com/game/alan-wake-ii/"));
  assert.ok(direcciones("Baldur's Gate III", null).includes("https://www.metacritic.com/game/baldurs-gate-3/"));
  assert.equal(direcciones("Commandos™: Origins (Win)", null)[0], "https://www.metacritic.com/game/commandos-origins/");
});
test("solo acepta la ficha si coinciden nombre y año", () => {
  assert.deepEqual(leerFicha(wake, "Alan Wake 2", 2023), { url: "https://www.metacritic.com/game/alan-wake-ii/", nota: 89 });
  assert.equal(leerFicha(wake, "Alan Wake", 2010), null);
  assert.equal(leerFicha(html({ name: "DOOM", datePublished: "2016-05-13", url: "https://www.metacritic.com/game/doom/" }), "Doom", 1993), null);
  assert.ok(leerFicha(wake, "Alan Wake II", 2021), "acceso anticipado");
  assert.equal(leerFicha(html({ name: "X", url: "https://www.metacritic.com/game/x/" }), "X", null)!.nota, null);
});
test("si cambia la carátula en Playnite se renueva, salvo que haya una propia", async () => {
  const { db, sqlite } = crearD1();
  sqlite.exec("INSERT INTO games (id, title, created_at, updated_at) VALUES (1, 'A', 0, 0); INSERT INTO playnite_game_ids VALUES ('p', 1, 0)");
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer;
  const subir = (q: string) => subirImagen(db, new URL(`http://x/img?juego=1&${q}`), png, { tipo: "dueno", nombre: "" });
  const origen = async () => (await acciones.caratulasPendientes.hacer(db, {})).juegos[0]?.origen;
  await subir("tipo=playnite&origen=vieja");
  assert.equal(await origen(), "vieja");
  await subir("tipo=playnite&origen=nueva");
  assert.equal(await origen(), "nueva");
  await subir("tipo=caratula");
  assert.equal(await origen(), undefined);
  await subir("tipo=playnite&origen=otra");
  assert.match((await acciones.getGame.hacer(db, { id: 1 })).game!.coverUrl!, /caratula-/);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM images").get()!.n, 1);
});
test("la automatización no pisa enlace, nota ni carátula puestos a mano", async () => {
  const { db, sqlite } = crearD1();
  sqlite.exec(`INSERT INTO games (id, title, status, metacritic_url, cover_key, created_at, updated_at) VALUES (1, 'A', 'jugado', 'https://www.metacritic.com/game/mia/', 'propia', 0, 0), (2, 'B', 'jugado', NULL, NULL, 0, 0), (3, 'C', 'biblioteca', NULL, NULL, 0, 0)`);
  await acciones.metacriticGuardar.hacer(db, { id: 1, url: "https://www.metacritic.com/game/otra/", nota: 70 });
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer;
  for (const j of [1, 2]) assert.equal((await subirImagen(db, new URL(`http://x/img?tipo=playnite&juego=${j}`), png, { tipo: "dueno", nombre: "" })).status, 200);
  const g = (await acciones.getGame.hacer(db, { id: 1 })).game!;
  assert.deepEqual([g.metacriticUrl, g.metacriticScore, g.coverUrl], ["https://www.metacritic.com/game/mia/", 70, "/img/propia"]);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM images").get()!.n, 1);
  assert.deepEqual((await acciones.metacriticPendientes.hacer(db, { limite: 10 })).juegos.map((j) => j.id), [2]);
});
