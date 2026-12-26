import assert from "node:assert/strict";
import { test } from "node:test";
import { acciones, ejecutar, portada as calcularPortada } from "../server/acciones.ts";
import { calcularCambios, ficheroActividad, ficheroBiblioteca } from "../server/playnite.ts";
import { crearD1 } from "./d1.ts";

const YO = { tipo: "dueno", nombre: "" } as const;

const GTA = { nombre: "Grand Theft Auto VI", id_playnite: "gta" };
const bib = (...juegos: object[]) => ficheroBiblioteca.parse({ generado_el: "2026-12-26T10:00:00+01:00", juegos });
const act = (...juegos: object[]) => ficheroActividad.parse({ generado_el: "2026-12-26T10:00:00+01:00", juegos });
const sesion = (fecha: string, minutos: number) => ({ fecha, minutos });
const alta = { title: "", status: "jugando", hours: 0, personalScore: null, platform: "", genres: "", notes: "", startedAt: null, finishedAt: null, lastPlayedAt: null, metacriticScore: null, metacriticUrl: null } as const;

async function importar(db: D1Database, b: ReturnType<typeof bib>, a: ReturnType<typeof act>) {
  const c = calcularCambios(await acciones.playniteEstado.hacer(db, {}), b, a);
  await acciones.playniteAplicar.hacer(db, c);
  return c;
}
const nuevo = async (db: D1Database, d: object) => (await acciones.addGame.hacer(db, { ...alta, ...d } as never)).id;
const leer = async (db: D1Database, id: number) => (await acciones.getGame.hacer(db, { id })).game!;

test("las sesiones no se suman a un total que ya las incluye", async () => {
  const { db } = crearD1();
  const id = await nuevo(db, { title: "Zelda", hours: 10 });
  await importar(db, bib({ nombre: "Zelda", id_playnite: "z", estado: "Played", horas_jugadas: 11 }),
    act({ nombre: "Zelda", id_playnite: "z", sesiones_recientes: [sesion("2026-12-26T09:00:00+01:00", 60)] }));
  assert.equal((await leer(db, id)).hours, 11);
});

test("una sesión llega a su ficha por id aunque el título sea otro", async () => {
  const { db, sqlite } = crearD1();
  const id = await nuevo(db, { title: "Mi GTA" });
  sqlite.prepare("INSERT INTO playnite_game_ids VALUES ('gta', ?, 0)").run(id);
  const c = await importar(db, bib(GTA), act({ ...GTA, sesiones_recientes: [sesion("2026-12-25T23:30:00+01:00", 5)] }));
  assert.equal(c.nuevos.length, 0);
  assert.equal(c.sesiones[0]!.gameId, id);
});

test("«Grand Theft Auto VI» llega a «Gta 6» por alias sin crear otra ficha", async () => {
  const { db } = crearD1();
  const id = await nuevo(db, { title: "Gta 6" });
  const c = await importar(db, bib(GTA), act({ ...GTA, sesiones_recientes: [sesion("2026-12-25T23:30:00+01:00", 5)] }));
  assert.equal(c.nuevos.length, 0);
  assert.equal(c.sesiones[0]!.gameId, id);
  assert.equal((await leer(db, id)).title, "Gta 6");
});

test("reimportar no cambia nada", async () => {
  const { db } = crearD1();
  const b = bib({ nombre: "Hades", id_playnite: "h1", fuente: "Steam", horas_jugadas: 3 }, { nombre: "Hades", id_playnite: "h2", fuente: "Epic", horas_jugadas: 2 });
  const a = act({ nombre: "Hades", id_playnite: "h1", sesiones_recientes: [sesion("2026-12-25T10:00:00+01:00", 20)] });
  const primera = await importar(db, b, a);
  assert.equal(primera.nuevos.length, 1);
  assert.equal(primera.nuevos[0]!.hours, 5);
  const segunda = await importar(db, b, a);
  assert.deepEqual([segunda.nuevos, segunda.cambios, segunda.ids, segunda.sesiones], [[], [], [], []]);
});

test("no pisa estado, nota ni notas; solo biblioteca con sesión pasa a jugado", async () => {
  const { db } = crearD1();
  const pausado = await nuevo(db, { title: "Alan Wake II", status: "pausado", personalScore: 8.5, notes: "capítulo 3", hours: 20 });
  const guardado = await nuevo(db, { title: "Dispatch", status: "biblioteca" });
  await importar(db,
    bib({ nombre: "Alan Wake 2", id_playnite: "a", estado: "Completed", horas_jugadas: 12 }, { nombre: "Dispatch", id_playnite: "d", estado: "Not Played" }),
    act({ nombre: "Alan Wake 2", id_playnite: "a", sesiones_recientes: [sesion("2026-12-25T10:00:00+01:00", 20)] },
      { nombre: "Dispatch", id_playnite: "d", sesiones_recientes: [sesion("2026-12-25T11:00:00+01:00", 2)] }));
  const g = await leer(db, pausado);
  assert.deepEqual([g.status, g.personalScore, g.notes, g.hours, g.title], ["pausado", 8.5, "capítulo 3", 20, "Alan Wake II"]);
  assert.equal((await leer(db, guardado)).status, "jugado");
});

test("un juego eliminado a mano no vuelve al reimportar", async () => {
  const { db } = crearD1();
  const b = bib({ nombre: "Demo mala", id_playnite: "m", horas_jugadas: 1 });
  const { nuevos } = await importar(db, b, act());
  await acciones.deleteGame.hacer(db, { id: nuevos[0]!.id });
  assert.equal((await importar(db, b, act())).nuevos.length, 0);
});

test("un juego eliminado solo vuelve si se juega después, y sin sus partidas de antes", async () => {
  const { db } = crearD1();
  const cuando = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const b = bib({ nombre: "Prueba corta", id_playnite: "m", estado: "Played", horas_jugadas: 0.1, ultima_vez: cuando(-60) });
  const antes = sesion(cuando(-60), 5);
  const a1 = act({ nombre: "Prueba corta", id_playnite: "m", sesiones_recientes: [antes] });
  const { nuevos } = await importar(db, b, a1);
  await acciones.deleteGame.hacer(db, { id: nuevos[0]!.id });
  const igual = await importar(db, b, a1);
  assert.deepEqual([igual.nuevos, igual.sesiones], [[], []]);
  const a2 = act({ nombre: "Prueba corta", id_playnite: "m", sesiones_recientes: [antes, sesion(cuando(60), 30)] });
  const vuelve = await importar(db, b, a2);
  assert.deepEqual([vuelve.nuevos.length, vuelve.nuevos[0]!.status, vuelve.sesiones.map((s) => s.minutes)], [1, "jugado", [30]]);
  const otra = await importar(db, b, a2);
  assert.deepEqual([otra.nuevos, otra.cambios, otra.sesiones], [[], [], []]);
  // La última vez de Playnite, sin zona horaria, no lo revive el mismo día.
  const { db: db2 } = crearD1();
  const hoy = (d: number) => bib({ nombre: "Otro", id_playnite: "o", estado: "Played", horas_jugadas: 1, ultima_vez: cuando(d * 1440).slice(0, 10) + "T23:59:00" });
  await acciones.deleteGame.hacer(db2, { id: (await importar(db2, hoy(0), act())).nuevos[0]!.id });
  assert.equal((await importar(db2, hoy(-1), act())).nuevos.length, 0);
  assert.equal((await importar(db2, hoy(2), act())).nuevos.length, 1);
  // Eliminarlo otra vez cuenta desde la nueva fecha.
  await db.prepare("UPDATE playnite_ignored SET created_at = 0").run();
  await acciones.deleteGame.hacer(db, { id: vuelve.nuevos[0]!.id });
  assert.equal((await importar(db, b, a1)).nuevos.length, 0);
});

test("dos fichas posibles: no se elige ninguna y se avisa", async () => {
  const { db } = crearD1();
  await nuevo(db, { title: "Doom" });
  await nuevo(db, { title: "DOOM" });
  const c = await importar(db, bib({ nombre: "Doom", id_playnite: "x" }), act());
  assert.equal(c.nuevos.length + c.cambios.length, 0);
  assert.match(c.mensaje, /varias fichas posibles: Doom/);
});

test("si una parte falla no se guarda nada", async () => {
  const { db, sqlite } = crearD1();
  const c = calcularCambios(await acciones.playniteEstado.hacer(db, {}), bib({ nombre: "A", id_playnite: "a" }), act());
  await nuevo(db, { title: "Alta simultánea" }); // ocupa el id calculado
  await assert.rejects(acciones.playniteAplicar.hacer(db, c));
  assert.equal(sqlite.prepare("SELECT count(*) n FROM games").get()!.n, 1);
});

test("portada e historial: día de Madrid, orden por hora y sin inventar duración", async () => {
  const { db } = crearD1();
  await importar(db, bib({ nombre: "Uno", id_playnite: "1" }, { nombre: "Dos", id_playnite: "2" }),
    act({ nombre: "Uno", id_playnite: "1", sesiones_recientes: [sesion("2026-12-26T00:10:00+01:00", 8.4)] },
      { nombre: "Dos", id_playnite: "2", sesiones_recientes: [sesion("2026-12-25T22:00:00+01:00", 30)] }));
  await nuevo(db, { title: "A mano", lastPlayedAt: "2026-12-26" });
  const { portada, counts } = await acciones.getSummary.hacer(db, {});
  assert.equal(counts.jugado, 2);
  assert.equal(portada.lastSession!.title, "Uno");
  assert.equal(portada.lastDay!.date, "2026-12-26");
  assert.deepEqual(portada.week.map((d) => d.minutes), [0, 0, 0, 0, 0, 30, 8.4]);
  const h = await acciones.listHistory.hacer(db, {});
  assert.deepEqual(h.recentPlayed.map((g) => [g.title, g.lastSessionMinutes]), [["Uno", 8.4], ["A mano", null], ["Dos", 30]]);
  // Editar una ficha no la sube en el historial.
  await acciones.setStatus.hacer(db, { id: h.recentPlayed[2]!.id, status: "completado" });
  assert.equal((await acciones.listHistory.hacer(db, {})).recentPlayed[0]!.title, "Uno");
});

test("buscar sin acentos, con símbolos y por páginas; 300 juegos", async () => {
  const { db } = crearD1();
  await importar(db, bib({ nombre: "Pokémon Ópalo 100%", id_playnite: "p", horas_jugadas: 1 },
    ...Array.from({ length: 300 }, (_, i) => ({ nombre: `Juego ${i}`, id_playnite: `j${i}`, horas_jugadas: 1 }))), act());
  const pedir = async (query: string, extra = {}) => {
    const r = await ejecutar(db, { action: "listGamesPage", args: { scope: "registro", status: "todos", query, sort: "reciente", limit: 12, offset: 0, ...extra } }, YO);
    return ((await r.json()) as { data: { total: number; games: { title: string }[] } }).data;
  };
  assert.equal((await pedir("pokemon opalo")).total, 1);
  assert.equal((await pedir("%")).total, 1);
  assert.equal((await pedir("")).total, 301);
  assert.equal((await pedir("", { offset: 300 })).games.length, 1);
});

test("editar valida los datos y explica el error", async () => {
  const { db } = crearD1();
  const id = await nuevo(db, { title: "X" });
  const r = await ejecutar(db, { action: "updateGame", args: { ...alta, id, title: "X", metacriticUrl: "https://otro.com/game/x/" } }, YO);
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as { error: string }).error, /ficha de Metacritic/);
  assert.equal((await ejecutar(db, { action: "setStatus", args: { id, status: "inventado" } }, YO)).status, 400);
  assert.equal((await ejecutar(db, { action: "toString", args: {} }, YO)).status, 404);
});
test("horas por periodo: 7, 30 y 365 días de Madrid contando hoy", async () => {
  const { db, sqlite } = crearD1();
  assert.equal((await calcularPortada(db, "2026-12-31")).periodos, null);
  sqlite.exec("INSERT INTO games (id, title, created_at, updated_at) VALUES (1, 'A', 0, 0), (2, 'B', 0, 0)");
  const meter = (juego: number, local: string, minutos: number) =>
    sqlite.prepare("INSERT INTO playnite_sessions (game_id, session_at, local_at, minutes, created_at) VALUES (?, ?, ?, ?, 0)").run(juego, local, local, minutos);
  meter(1, "2026-12-31T23:59:00", 1);
  meter(1, "2026-12-25T00:00:00", 2); // primer día de la semana
  meter(2, "2026-12-24T23:59:59", 4); // ya fuera
  meter(2, "2026-12-02T00:00:00", 8); // primer día del mes
  meter(2, "2026-12-01T10:00:00", 16);
  meter(2, "2026-01-01T00:00:00", 32); // primer día del año
  meter(2, "2025-12-31T10:00:00", 64);
  const { periodos: p } = await calcularPortada(db, "2026-12-31");
  assert.deepEqual([p!.semana.minutes, p!.mes.minutes, p!.anio.minutes], [3, 15, 63]);
  assert.deepEqual([p!.semana.games, p!.mes.games, p!.semana.sessions], [1, 2, 2]);
});
