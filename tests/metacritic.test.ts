import assert from "node:assert/strict";
import { test } from "node:test";
import { acciones, subirImagen } from "../server/acciones.ts";
import { direcciones, leerFicha, pedirCaratula } from "../server/metacritic.ts";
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
test("rellena un juego añadido a mano con la ficha elegida", async () => {
  const { db, sqlite } = crearD1();
  sqlite.exec(`INSERT INTO games (id, title, status, genres, created_at, updated_at) VALUES (1, 'Final fantasy x', 'completado', '', 0, 0), (2, 'Zelda Majora', 'completado', 'mío', 0, 0)`);
  const img = (n: string) => ({ "@type": "ImageObject", contentUrl: `https://www.metacritic.com/a/img/resize/ab/catalog/provider/6/3/${n}.jpg?auto=webp&fit=crop` });
  const pagina = (name: string, slug: string) => html({ name, datePublished: "2001-12-17", url: `https://www.metacritic.com/game/${slug}/`, genre: "JRPG", gamePlatform: ["PlayStation 2"], aggregateRating: { ratingValue: 92 }, screenshot: [img("ancha"), img("6-1-9-13")] });
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => (String(u).endsWith("/final-fantasy-x/") ? new Response(pagina("Final Fantasy X", "final-fantasy-x")) : String(u).endsWith("/mm/") ? new Response(pagina("The Legend of Zelda: Majora's Mask", "mm")) : new Response("", { status: 404 }));
    const { ficha } = await acciones.metacriticBuscar.hacer(db, { id: 1, url: null });
    assert.deepEqual(ficha, { url: "https://www.metacritic.com/game/final-fantasy-x/", titulo: "Final Fantasy X", anio: 2001, nota: 92, generos: ["JRPG"], plataformas: ["PlayStation 2"], caratula: "6/3/6-1-9-13.jpg" });
    const { caratula: _c, ...datos } = ficha!;
    await acciones.metacriticAplicar.hacer(db, { id: 1, ...datos });
    const g = (await acciones.getGame.hacer(db, { id: 1 })).game!;
    assert.deepEqual([g.title, g.metacriticUrl, g.metacriticScore, g.releaseYear, g.platforms, g.genres, g.status], ["Final Fantasy X", ficha!.url, 92, 2001, "PlayStation 2", "JRPG", "completado"]);
    assert.equal((await acciones.metacriticBuscar.hacer(db, { id: 2, url: null })).ficha, null, "título distinto");
    const otra = (await acciones.metacriticBuscar.hacer(db, { id: 2, url: "https://www.metacritic.com/game/mm/" })).ficha!;
    const { caratula: _d, ...suyos } = otra;
    await acciones.metacriticAplicar.hacer(db, { id: 2, ...suyos });
    const z = (await acciones.getGame.hacer(db, { id: 2 })).game!;
    assert.deepEqual([z.title, z.genres, z.metacriticScore], ["Zelda Majora", "mío", 92], "lo escrito a mano se queda");
    await assert.rejects(acciones.metacriticBuscar.hacer(db, { id: 2, url: "https://ejemplo.com/game/x/" }), /ficha de Metacritic/);
    globalThis.fetch = async () => new Response("", { status: 403 });
    await assert.rejects(acciones.metacriticBuscar.hacer(db, { id: 2, url: null }), /no responde/);
    assert.equal((await pedirCaratula("../../x")).status, 400);
    assert.equal((await pedirCaratula("6/3/a.jpg")).status, 502);
  } finally { globalThis.fetch = original; }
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
