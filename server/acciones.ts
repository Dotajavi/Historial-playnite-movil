// API de la web. Cada acción valida su entrada con zod y trabaja sobre D1.
import { z } from "zod";
import { STATUSES, claveMeta, claveOrden, fechaMadrid, normalizar, type GameStatus } from "./comun.ts";
import { puedeAccion, puedeImagen, type Quien } from "./acceso.ts";
import { direcciones, mismoTitulo, pedirFicha, type Ficha } from "./metacritic.ts";
import type { Cambios, EstadoActual, FichaActual } from "./playnite.ts";

// Error con un texto pensado para enseñarlo tal cual en la interfaz.
export class Aviso extends Error {}

const estado = z.enum(STATUSES);
const fecha = z.iso.date().nullable();
const id = z.number().int().positive();
const urlImagen = (clave: string | null) => (clave ? `/img/${clave}` : null);
const r1 = (v: number) => Math.round(v * 10) / 10;

export interface Game {
  id: number; title: string; status: GameStatus; hours: number; personalScore: number | null;
  platform: string; genres: string; notes: string;
  startedAt: string | null; finishedAt: string | null; lastPlayedAt: string | null;
  metacriticScore: number | null; metacriticUrl: string | null;
  platforms: string; releaseYear: number | null; timesPlayed: number;
  favorite: number; installed: number; hidden: number; coverUrl: string | null;
}
export interface GameListItem {
  id: number; title: string; status: GameStatus; hours: number; personalScore: number | null;
  platform: string; metacriticScore: number | null; coverUrl: string | null; creditCount: number;
}
export interface CreditShot { id: number; url: string; caption: string }
export interface SesionJuego { gameId: number; title: string; status: GameStatus; coverUrl: string | null; minutes: number }
export const PERIODOS = { semana: 7, mes: 30, anio: 365 } as const;
export type Periodo = keyof typeof PERIODOS;
export interface Portada {
  // Lo jugado en los últimos 7, 30 y 365 días contando hoy. Solo sesiones con
  // fecha: las horas acumuladas no se pueden repartir.
  periodos: Record<Periodo, { startDate: string; endDate: string; minutes: number; games: number; sessions: number }> | null;
  lastSession: (SesionJuego & { sessionAt: string; localDate: string }) | null;
  lastDay: { date: string; minutes: number; sessions: number; games: (SesionJuego & { sessions: number })[] } | null;
  week: { date: string; minutes: number; games: number; sessions: number }[];
  weekSummary: { startDate: string; endDate: string; minutes: number; sessions: number; games: number; activeDays: number } | null;
  countedSessions: number; importedMinutes: number; firstSessionDate: string | null;
}
export interface HistorialEvento {
  id: string; gameTitle: string; kind: string; detail: string;
  playDate: string | null; playAt: string | null; minutes: number | null; createdAt: number;
}
type ConCaratula = { coverKey: string | null };
function conUrl<T extends ConCaratula>({ coverKey, ...resto }: T) {
  return { ...resto, coverUrl: urlImagen(coverKey) };
}

// Última sesión conocida de cada juego y su clave «última vez jugado»: la hora
// real si se conoce; si la ficha tiene un día posterior a mano, solo ese día.
const ULTIMAS = `(SELECT game_id, max(session_at) session_at, local_at, minutes FROM playnite_sessions GROUP BY game_id)`;
const CON_HORA = `(s.local_at IS NOT NULL AND (g.last_played_at IS NULL OR substr(s.local_at, 1, 10) >= g.last_played_at))`;
const CLAVE_JUGADO = `CASE WHEN ${CON_HORA} THEN s.local_at ELSE g.last_played_at || 'T00:00:00' END`;

function enlaceMetacritic(valor: string | null): string | null {
  if (!valor) return null;
  const m = valor.match(/^https:\/\/(?:www\.)?metacritic\.com\/game\/([^/?#\s"<>]+)\/?$/);
  if (!m) throw new Aviso("El enlace tiene que ser una ficha de Metacritic: https://www.metacritic.com/game/…");
  return `https://www.metacritic.com/game/${m[1]}/`;
}

const datosJuego = {
  title: z.string().trim().min(1).max(200),
  status: estado,
  hours: z.number().min(0).max(100000),
  personalScore: z.number().min(0).max(10).nullable(),
  platform: z.string().trim().max(120),
  genres: z.string().trim().max(200),
  notes: z.string().max(4000),
  startedAt: fecha,
  finishedAt: fecha,
  lastPlayedAt: fecha,
  metacriticScore: z.number().int().min(0).max(100).nullable(),
  metacriticUrl: z.string().trim().max(500).nullable(),
};
type DatosJuego = z.infer<z.ZodObject<typeof datosJuego>>;
const COLUMNAS = ["title", "sort_title", "meta_key", "status", "hours", "personal_score", "platform", "genres", "notes", "started_at", "finished_at", "last_played_at", "metacritic_score", "metacritic_url"];
const valores = (d: DatosJuego) => [
  d.title, claveOrden(d.title), claveMeta(d.platform, d.genres), d.status, d.hours, d.personalScore, d.platform, d.genres,
  d.notes, d.startedAt, d.finishedAt, d.lastPlayedAt, d.metacriticScore, enlaceMetacritic(d.metacriticUrl),
];

const registrar = (db: D1Database, gameId: number | null, titulo: string, tipo: string, detalle: string) =>
  db.prepare("INSERT INTO activity (game_id, game_title, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(gameId, titulo, tipo, detalle, Date.now());

async function ficha(db: D1Database, gameId: number) {
  const g = await db.prepare("SELECT title, status, hours, last_played_at lastPlayedAt FROM games WHERE id = ?")
    .bind(gameId).first<{ title: string; status: GameStatus; hours: number; lastPlayedAt: string | null }>();
  if (!g) throw new Aviso("Ese juego ya no existe.");
  return g;
}

function sumarDias(d: string, dias: number): string {
  const f = new Date(`${d}T00:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}

export async function portada(db: D1Database, hoy: string): Promise<Portada> {
  const total = await db.prepare(
    "SELECT count(*) n, coalesce(sum(minutes), 0) minutos, min(local_at) primera, max(local_at) ultima FROM playnite_sessions",
  ).first<{ n: number; minutos: number; primera: string | null; ultima: string | null }>();
  if (!total?.ultima) {
    return { periodos: null, lastSession: null, lastDay: null, week: [], weekSummary: null, countedSessions: 0, importedMinutes: 0, firstSessionDate: null };
  }
  const hasta = total.ultima.slice(0, 10);
  const desde = sumarDias(hasta, -6);
  type Fila = Omit<SesionJuego, "coverUrl"> & ConCaratula & { sessionAt: string; localAt: string };
  const { results } = await db.prepare(
    `SELECT s.game_id gameId, s.session_at sessionAt, s.local_at localAt, s.minutes, g.title, g.status, g.cover_key coverKey
     FROM playnite_sessions s JOIN games g ON g.id = s.game_id
     WHERE s.local_at >= ? ORDER BY s.session_at DESC, s.id DESC`,
  ).bind(desde).all<Fila>();
  const ultima = results[0]!;
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = sumarDias(desde, i);
    const delDia = results.filter((s) => s.localAt.startsWith(date));
    return { date, minutes: r1(delDia.reduce((n, s) => n + s.minutes, 0)), games: new Set(delDia.map((s) => s.gameId)).size, sessions: delDia.length };
  });
  const juegos = new Map<number, SesionJuego & { sessions: number }>();
  for (const { sessionAt: _s, localAt, ...s } of results) {
    if (!localAt.startsWith(hasta)) continue;
    const g = juegos.get(s.gameId) ?? { ...conUrl(s), minutes: 0, sessions: 0 };
    g.minutes += s.minutes;
    g.sessions++;
    juegos.set(s.gameId, g);
  }
  const { localAt, ...resto } = ultima;
  const claves = Object.keys(PERIODOS) as Periodo[];
  const sumas = await db.batch<{ minutes: number; games: number; sessions: number }>(claves.map((p) =>
    db.prepare(
      "SELECT coalesce(sum(minutes), 0) minutes, count(DISTINCT game_id) games, count(*) sessions FROM playnite_sessions WHERE local_at >= ? AND local_at < ?",
    ).bind(sumarDias(hoy, 1 - PERIODOS[p]), sumarDias(hoy, 1))));
  return {
    periodos: Object.fromEntries(claves.map((p, i) => {
      const s = sumas[i]!.results[0]!;
      return [p, { ...s, minutes: r1(s.minutes), startDate: sumarDias(hoy, 1 - PERIODOS[p]), endDate: hoy }];
    })) as Portada["periodos"],
    lastSession: { ...conUrl(resto), minutes: r1(ultima.minutes), localDate: localAt.slice(0, 10) },
    lastDay: {
      date: hasta, minutes: week[6]!.minutes, sessions: week[6]!.sessions,
      games: [...juegos.values()].sort((a, b) => b.minutes - a.minutes).map((g) => ({ ...g, minutes: r1(g.minutes) })),
    },
    week,
    weekSummary: {
      startDate: desde, endDate: hasta,
      minutes: r1(results.reduce((n, s) => n + s.minutes, 0)), sessions: results.length,
      games: new Set(results.map((s) => s.gameId)).size, activeDays: week.filter((d) => d.sessions > 0).length,
    },
    countedSessions: total.n, importedMinutes: r1(total.minutos), firstSessionDate: total.primera!.slice(0, 10),
  };
}

function accion<E extends z.ZodType, S>(entrada: E, hacer: (db: D1Database, a: z.output<E>) => Promise<S>) {
  return { entrada, hacer };
}

const lista = <T,>() => z.custom<T[]>((v) => Array.isArray(v) && v.length <= 20000);

export const acciones = {
  getSummary: accion(z.object({}), async (db) => {
    const [porEstado, playnite, datosPortada] = await Promise.all([
      db.prepare("SELECT status, count(*) n, sum(hours) horas FROM games GROUP BY status").all<{ status: GameStatus; n: number; horas: number }>(),
      db.prepare("SELECT checked_at checkedAt, generated_at generatedAt, message, error, error_at errorAt FROM playnite_state WHERE id = 1")
        .first<{ checkedAt: number | null; generatedAt: string | null; message: string; error: string | null; errorAt: number | null }>(),
      portada(db, fechaMadrid(new Date()).slice(0, 10)),
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<GameStatus, number>;
    let registro = 0, registroHours = 0, bibliotecaHours = 0;
    for (const f of porEstado.results) {
      counts[f.status] = f.n;
      if (f.status === "biblioteca") bibliotecaHours = f.horas;
      else { registro += f.n; registroHours += f.horas; }
    }
    return {
      counts, registro, totalHours: r1(registroHours + bibliotecaHours), registroHours: r1(registroHours),
      bibliotecaHours: r1(bibliotecaHours), playnite, portada: datosPortada,
    };
  }),

  listGamesPage: accion(z.object({
    scope: z.enum(["registro", "biblioteca"]),
    status: z.union([estado, z.literal("todos")]),
    query: z.string().trim().max(200),
    sort: z.enum(["reciente", "horas", "nota", "titulo", "fuente"]),
    limit: z.number().int().min(1).max(100),
    offset: z.number().int().min(0).max(100000),
  }), async (db, a) => {
    const donde = [a.scope === "biblioteca" ? "g.status = 'biblioteca'" : "g.status <> 'biblioteca'"];
    const datos: unknown[] = [];
    if (a.status !== "todos") { donde.push("g.status = ?"); datos.push(a.status); }
    // instr y no LIKE: «%» y «_» se buscan como texto normal.
    if (a.query) { donde.push("instr(g.sort_title || ' ' || g.meta_key, ?) > 0"); datos.push(normalizar(a.query)); }
    const orden = {
      reciente: `${CLAVE_JUGADO} DESC NULLS LAST, g.sort_title, g.id`,
      horas: "g.hours DESC, g.sort_title, g.id",
      nota: "g.personal_score DESC NULLS LAST, g.sort_title, g.id",
      titulo: "g.sort_title, g.id",
      fuente: "lower(g.platform), g.sort_title, g.id",
    }[a.sort];
    const filtro = donde.join(" AND ");
    const [total, pagina] = await db.batch([
      db.prepare(`SELECT count(*) n FROM games g WHERE ${filtro}`).bind(...datos),
      db.prepare(
        `SELECT g.id, g.title, g.status, g.hours, g.personal_score personalScore, g.platform, g.metacritic_score metacriticScore,
           g.cover_key coverKey, (SELECT count(*) FROM credit_shots c WHERE c.game_id = g.id) creditCount
         FROM games g ${a.sort === "reciente" ? `LEFT JOIN ${ULTIMAS} s ON s.game_id = g.id` : ""}
         WHERE ${filtro} ORDER BY ${orden} LIMIT ? OFFSET ?`,
      ).bind(...datos, a.limit, a.offset),
    ]);
    return {
      total: (total!.results[0] as { n: number }).n,
      games: (pagina!.results as (Omit<GameListItem, "coverUrl"> & ConCaratula)[]).map((g): GameListItem => conUrl(g)),
    };
  }),

  getGame: accion(z.object({ id }), async (db, a) => {
    const g = await db.prepare(
      `SELECT id, title, status, hours, personal_score personalScore, platform, genres, notes, started_at startedAt,
         finished_at finishedAt, last_played_at lastPlayedAt, metacritic_score metacriticScore, metacritic_url metacriticUrl,
         platforms, release_year releaseYear, times_played timesPlayed, favorite, installed, hidden, cover_key coverKey
       FROM games WHERE id = ?`,
    ).bind(a.id).first<Omit<Game, "coverUrl"> & ConCaratula>();
    return { game: g ? (conUrl(g) as Game) : null };
  }),

  addGame: accion(z.object(datosJuego), async (db, a) => {
    const ahora = Date.now();
    const g = await db.prepare(
      `INSERT INTO games (${COLUMNAS.join(", ")}, created_at, updated_at) VALUES (${COLUMNAS.map(() => "?").join(", ")}, ?, ?) RETURNING id`,
    ).bind(...valores(a), ahora, ahora).first<{ id: number }>();
    await registrar(db, g!.id, a.title, "added", "").run();
    return { id: g!.id };
  }),

  updateGame: accion(z.object({ id, ...datosJuego }), async (db, a) => {
    const antes = await ficha(db, a.id);
    const pasos = [
      db.prepare(`UPDATE games SET ${COLUMNAS.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
        .bind(...valores(a), Date.now(), a.id),
    ];
    if (antes.status !== a.status) pasos.push(registrar(db, a.id, a.title, "status", a.status));
    if (antes.hours !== a.hours) pasos.push(registrar(db, a.id, a.title, "hours", String(a.hours).replace(".", ",")));
    await db.batch(pasos);
    return { ok: true };
  }),

  updatePlaytime: accion(z.object({ id, hours: z.number().min(0).max(100000), lastPlayedAt: fecha }), async (db, a) => {
    const antes = await ficha(db, a.id);
    const hours = Math.round(a.hours * 100) / 100;
    if (antes.hours !== hours || antes.lastPlayedAt !== a.lastPlayedAt) {
      await db.batch([
        db.prepare("UPDATE games SET hours = ?, last_played_at = ?, updated_at = ? WHERE id = ?").bind(hours, a.lastPlayedAt, Date.now(), a.id),
        registrar(db, a.id, antes.title, "playtime", `${String(hours).replace(".", ",")} h · última sesión ${a.lastPlayedAt ?? "sin fecha"}`),
      ]);
    }
    return { hours, lastPlayedAt: a.lastPlayedAt };
  }),

  // Cambiar el estado es una edición: no toca la última sesión.
  setStatus: accion(z.object({ id, status: estado }), async (db, a) => {
    const antes = await ficha(db, a.id);
    if (antes.status !== a.status) {
      await db.batch([
        db.prepare("UPDATE games SET status = ?, updated_at = ? WHERE id = ?").bind(a.status, Date.now(), a.id),
        registrar(db, a.id, antes.title, "status", a.status),
      ]);
    }
    return { ok: true };
  }),

  deleteGame: accion(z.object({ id }), async (db, a) => {
    const antes = await ficha(db, a.id);
    await db.batch([
      // Se recuerda cuándo, para que solo vuelva si se juega después.
      db.prepare("INSERT OR REPLACE INTO playnite_ignored SELECT playnite_id, ?, ? FROM playnite_game_ids WHERE game_id = ?").bind(antes.title, Date.now(), a.id),
      db.prepare("DELETE FROM images WHERE key IN (SELECT image_key FROM credit_shots WHERE game_id = ?1 UNION SELECT cover_key FROM games WHERE id = ?1)").bind(a.id),
      db.prepare("DELETE FROM credit_shots WHERE game_id = ?").bind(a.id),
      db.prepare("DELETE FROM playnite_sessions WHERE game_id = ?").bind(a.id),
      db.prepare("DELETE FROM playnite_game_ids WHERE game_id = ?").bind(a.id),
      db.prepare("DELETE FROM games WHERE id = ?").bind(a.id),
      registrar(db, null, antes.title, "deleted", ""),
    ]);
    return { ok: true };
  }),

  listCredits: accion(z.object({ gameId: id }), async (db, a) => {
    const { results } = await db.prepare("SELECT id, image_key clave, caption FROM credit_shots WHERE game_id = ? ORDER BY id DESC")
      .bind(a.gameId).all<{ id: number; clave: string; caption: string }>();
    return { shots: results.map((s): CreditShot => ({ id: s.id, url: urlImagen(s.clave)!, caption: s.caption })) };
  }),

  deleteCredit: accion(z.object({ id }), async (db, a) => {
    await db.batch([
      db.prepare("DELETE FROM images WHERE key = (SELECT image_key FROM credit_shots WHERE id = ?)").bind(a.id),
      db.prepare("DELETE FROM credit_shots WHERE id = ?").bind(a.id),
    ]);
    return { ok: true };
  }),

  listHistory: accion(z.object({}), async (db) => {
    const [jugados, sesiones, apuntes, ediciones] = await db.batch([
      db.prepare(
        `SELECT g.id, g.title, g.status, g.hours, g.cover_key coverKey, substr(${CLAVE_JUGADO}, 1, 10) playDate,
           CASE WHEN ${CON_HORA} THEN s.session_at END lastSessionAt, CASE WHEN ${CON_HORA} THEN s.minutes END lastSessionMinutes
         FROM games g LEFT JOIN ${ULTIMAS} s ON s.game_id = g.id
         WHERE g.status <> 'biblioteca' AND ${CLAVE_JUGADO} IS NOT NULL
         ORDER BY ${CLAVE_JUGADO} DESC, g.sort_title, g.id LIMIT 20`,
      ),
      db.prepare(
        `SELECT 's' || s.id id, g.title gameTitle, 'session' kind, '' detail, substr(s.local_at, 1, 10) playDate, s.session_at playAt,
           s.minutes, s.created_at createdAt, s.local_at clave
         FROM playnite_sessions s JOIN games g ON g.id = s.game_id ORDER BY s.session_at DESC LIMIT 80`,
      ),
      db.prepare(
        `SELECT 'a' || a.id id, a.game_title gameTitle, a.kind, a.detail, g.last_played_at playDate, NULL playAt,
           NULL minutes, a.created_at createdAt, coalesce(g.last_played_at, '') clave
         FROM activity a LEFT JOIN games g ON g.id = a.game_id WHERE a.kind = 'playtime' ORDER BY a.id DESC LIMIT 80`,
      ),
      db.prepare(
        `SELECT 'a' || id id, game_title gameTitle, kind, substr(detail, 1, 300) detail, NULL playDate, NULL playAt, NULL minutes, created_at createdAt
         FROM activity WHERE kind NOT IN ('playtime', 'session') ORDER BY id DESC LIMIT 80`,
      ),
    ]);
    type Jugado = { id: number; title: string; status: GameStatus; hours: number; playDate: string; lastSessionAt: string | null; lastSessionMinutes: number | null };
    const actividad = [...sesiones!.results, ...apuntes!.results] as (HistorialEvento & { clave: string })[];
    actividad.sort((a, b) => (a.clave < b.clave ? 1 : a.clave > b.clave ? -1 : 0));
    return {
      recentPlayed: (jugados!.results as (Jugado & ConCaratula)[]).map((g) => conUrl(g) as Jugado & { coverUrl: string | null }),
      actividad: actividad.slice(0, 80).map(({ clave: _c, ...e }): HistorialEvento => e),
      ediciones: ediciones!.results as unknown as HistorialEvento[],
    };
  }),

  // --- Script del PC ---
  playniteEstado: accion(z.object({}), async (db): Promise<EstadoActual> => {
    const [juegos, ids, sesiones, eliminados, maximo] = await db.batch([
      db.prepare(
        `SELECT id, title, status, hours, platform, platforms, genres, release_year releaseYear, times_played timesPlayed, favorite,
           installed, hidden, playnite_added_at playniteAddedAt, last_played_at lastPlayedAt FROM games`,
      ),
      db.prepare("SELECT playnite_id playniteId, game_id gameId FROM playnite_game_ids"),
      db.prepare("SELECT game_id gameId, session_at sessionAt FROM playnite_sessions"),
      db.prepare("SELECT playnite_id playniteId, created_at desde FROM playnite_ignored"),
      // También cuenta el historial: un id borrado no se reutiliza.
      db.prepare("SELECT max(coalesce((SELECT max(id) FROM games), 0), coalesce((SELECT max(game_id) FROM activity), 0)) n"),
    ]);
    return {
      juegos: juegos!.results as unknown as FichaActual[],
      ids: ids!.results as EstadoActual["ids"],
      sesiones: sesiones!.results as EstadoActual["sesiones"],
      eliminados: eliminados!.results as EstadoActual["eliminados"],
      siguienteId: (maximo!.results[0] as { n: number }).n + 1,
    };
  }),

  // Todo en un batch (o entra entero o no entra nada). Cada lista viaja como un
  // único parámetro JSON: así no se llega al límite de 100 parámetros de D1.
  playniteAplicar: accion(z.object({
    nuevos: lista<Cambios["nuevos"][number]>(),
    cambios: lista<Cambios["cambios"][number]>(),
    ids: lista<Cambios["ids"][number]>(),
    sesiones: lista<Cambios["sesiones"][number]>(),
    generadoEl: z.string().max(64),
    mensaje: z.string().max(20000),
  }), async (db, a) => {
    const ahora = Date.now();
    const c = (campo: string) => `value ->> '${campo}'`;
    const pasos: D1PreparedStatement[] = [];
    if (a.nuevos.length) pasos.push(db.prepare(
      `INSERT INTO games (id, title, sort_title, meta_key, status, hours, platform, platforms, genres, last_played_at, release_year,
         times_played, favorite, installed, hidden, playnite_added_at, created_at, updated_at)
       SELECT ${["id", "title", "sortTitle", "metaKey", "status", "hours", "platform", "platforms", "genres", "lastPlayedAt", "releaseYear",
        "timesPlayed", "favorite", "installed", "hidden", "playniteAddedAt"].map(c).join(", ")}, ?2, ?2 FROM json_each(?1)`,
    ).bind(JSON.stringify(a.nuevos), ahora));
    if (a.cambios.length) pasos.push(db.prepare(
      `UPDATE games SET hours = max(games.hours, j.hours), last_played_at = j.last_played_at, platform = j.platform, platforms = j.platforms,
         genres = j.genres, meta_key = j.meta_key, release_year = j.release_year, times_played = j.times_played, favorite = j.favorite,
         installed = j.installed, hidden = j.hidden, playnite_added_at = j.added,
         status = CASE WHEN j.salir AND games.status = 'biblioteca' THEN 'jugado' ELSE games.status END, updated_at = ?2
       FROM (SELECT ${c("id")} id, ${c("hours")} hours, ${c("lastPlayedAt")} last_played_at, ${c("platform")} platform, ${c("platforms")} platforms,
         ${c("genres")} genres, ${c("metaKey")} meta_key, ${c("releaseYear")} release_year, ${c("timesPlayed")} times_played, ${c("favorite")} favorite,
         ${c("installed")} installed, ${c("hidden")} hidden, ${c("playniteAddedAt")} added, ${c("salirDeBiblioteca")} salir FROM json_each(?1)) j
       WHERE games.id = j.id`,
    ).bind(JSON.stringify(a.cambios), ahora));
    if (a.ids.length) pasos.push(db.prepare(
      `INSERT OR IGNORE INTO playnite_game_ids (playnite_id, game_id, created_at) SELECT ${c("playniteId")}, ${c("gameId")}, ?2 FROM json_each(?1)`,
    ).bind(JSON.stringify(a.ids), ahora));
    if (a.sesiones.length) pasos.push(db.prepare(
      `INSERT OR IGNORE INTO playnite_sessions (game_id, playnite_id, session_at, local_at, minutes, created_at)
       SELECT ${["gameId", "playniteId", "sessionAt", "localAt", "minutes"].map(c).join(", ")}, ?2 FROM json_each(?1)`,
    ).bind(JSON.stringify(a.sesiones), ahora));
    if (a.nuevos.length) pasos.push(registrar(db, null, "Biblioteca de Playnite", "import", a.mensaje));
    pasos.push(db.prepare("UPDATE playnite_state SET checked_at = ?, generated_at = ?, message = ?, error = NULL, error_at = NULL WHERE id = 1")
      .bind(ahora, a.generadoEl, a.mensaje));
    await db.batch(pasos);
    return { ok: true };
  }),

  caratulasPendientes: accion(z.object({}), async (db) => {
    const { results } = await db.prepare(
      // Sin carátula, o con una de Playnite que puede haber cambiado allí.
      `SELECT g.id, g.title, g.cover_source origen, g.cover_key IS NULL falta, group_concat(p.playnite_id) ids
       FROM games g JOIN playnite_game_ids p ON p.game_id = g.id
       WHERE g.cover_key IS NULL OR g.cover_key LIKE 'playnite-%' GROUP BY g.id`,
    ).all<{ id: number; title: string; origen: string | null; falta: number; ids: string }>();
    return { juegos: results };
  }),

  // Busca la ficha de un juego en Metacritic, por su título o por el enlace que
  // se pegue. Solo la enseña: no guarda nada.
  metacriticBuscar: accion(z.object({ id, url: z.string().trim().max(500).nullable() }), async (db, a): Promise<{ ficha: Ficha | null }> => {
    const g = await db.prepare("SELECT title, release_year anio, metacritic_url url FROM games WHERE id = ?").bind(a.id).first<{ title: string; anio: number | null; url: string | null }>();
    if (!g) throw new Aviso("Ese juego ya no existe.");
    const elegida = enlaceMetacritic(a.url || g.url);
    try {
      for (const url of elegida ? [elegida] : direcciones(g.title, g.anio)) {
        const ficha = await pedirFicha(url);
        if (ficha && (elegida || mismoTitulo(ficha.titulo, g.title))) return { ficha };
      }
    } catch (e) {
      console.error(e);
      throw new Aviso("Metacritic no responde ahora. Prueba dentro de un rato");
    }
    return { ficha: null };
  }),
  // Guarda la ficha elegida. Enlace y nota se cambian; año, plataformas y géneros
  // solo rellenan huecos. El título solo se corrige si es el mismo («final
  // fantasy x») y el juego no viene de Playnite.
  metacriticAplicar: accion(z.object({
    id, url: z.string().trim().max(500), titulo: z.string().trim().min(1).max(200), nota: z.number().int().min(0).max(100).nullable(),
    anio: z.number().int().min(1950).max(2100).nullable(), generos: z.array(z.string().max(80)).max(20), plataformas: z.array(z.string().max(80)).max(40),
  }), async (db, a) => {
    const g = await db.prepare("SELECT title, platform, genres, EXISTS (SELECT 1 FROM playnite_game_ids WHERE game_id = games.id) playnite FROM games WHERE id = ?")
      .bind(a.id).first<{ title: string; platform: string; genres: string; playnite: number }>();
    if (!g) throw new Aviso("Ese juego ya no existe.");
    const titulo = !g.playnite && mismoTitulo(a.titulo, g.title) ? a.titulo : g.title;
    const generos = g.genres || a.generos.join(", ").slice(0, 200);
    await db.prepare(
      `UPDATE games SET title = ?, sort_title = ?, meta_key = ?, genres = ?, metacritic_url = ?, metacritic_score = coalesce(?, metacritic_score),
         release_year = coalesce(release_year, ?), platforms = CASE WHEN platforms = '' THEN ? ELSE platforms END, metacritic_checked_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(titulo, claveOrden(titulo), claveMeta(g.platform, generos), generos, enlaceMetacritic(a.url), a.nota, a.anio, a.plataformas.join(", ").slice(0, 200), Date.now(), Date.now(), a.id).run();
    return { titulo };
  }),

  // La biblioteca sin jugar no se consulta. Lo no encontrado, o sin nota
  // todavía, se vuelve a mirar pasados 30 días.
  metacriticPendientes: accion(z.object({ limite: z.number().int().min(1).max(2000) }), async (db, a) => {
    const { results } = await db.prepare(
      `SELECT id, title, release_year releaseYear, metacritic_url url FROM games
       WHERE status <> 'biblioteca' AND (metacritic_url IS NULL OR metacritic_score IS NULL)
         AND (metacritic_checked_at IS NULL OR metacritic_checked_at < ?)
       ORDER BY metacritic_checked_at IS NOT NULL, last_played_at DESC, id LIMIT ?`,
    ).bind(Date.now() - 30 * 24 * 60 * 60 * 1000, a.limite).all<{ id: number; title: string; releaseYear: number | null; url: string | null }>();
    return { juegos: results };
  }),
  // Solo rellena huecos: un enlace o una nota puestos a mano no se tocan.
  metacriticGuardar: accion(z.object({ id, url: z.string().max(500).nullable(), nota: z.number().int().min(0).max(100).nullable() }), async (db, a) => {
    await db.prepare(
      `UPDATE games SET metacritic_url = coalesce(metacritic_url, ?), metacritic_score = coalesce(metacritic_score, ?),
         metacritic_checked_at = ? WHERE id = ?`,
    ).bind(enlaceMetacritic(a.url), a.nota, Date.now(), a.id).run();
    return { ok: true };
  }),

  // Vía de Google Drive. El botón: pide al programa de Google que mire Drive ya. Las cuentas las hace
  // él; aquí solo se espera su respuesta.
  actualizarAhora: accion(z.object({}), async (db): Promise<{ estado: "nuevo" | "igual" | "fallo" | "sin_configurar" }> => {
    const url = (await db.prepare("SELECT aviso_url url FROM playnite_state WHERE id = 1").first<{ url: string | null }>())?.url;
    if (!url) return { estado: "sin_configurar" };
    let cuerpo: { estado?: string } | null = null;
    try {
      const res = await fetch(url, { method: "POST", body: "{}", signal: AbortSignal.timeout(90_000) });
      cuerpo = res.ok ? await res.json() : null;
    } catch { /* sin respuesta o no es JSON: se dice abajo */ }
    if (cuerpo?.estado !== "nuevo" && cuerpo?.estado !== "igual" && cuerpo?.estado !== "fallo") throw new Aviso("Google no ha respondido bien; se volverá a mirar solo en unos minutos");
    return { estado: cuerpo.estado };
  }),

  // Un fallo del script se ve en la web con su causa.
  playniteFallo: accion(z.object({ causa: z.string().min(1).max(500) }), async (db, a) => {
    await db.prepare("UPDATE playnite_state SET error = ?, error_at = ? WHERE id = 1").bind(a.causa, Date.now()).run();
    return { ok: true };
  }),
};
export type Acciones = typeof acciones;

export async function ejecutar(db: D1Database, cuerpo: unknown, quien: Quien): Promise<Response> {
  const { action, args } = (cuerpo ?? {}) as { action?: string; args?: unknown };
  const a = action && Object.hasOwn(acciones, action) ? acciones[action as keyof Acciones] : null;
  if (!a) return Response.json({ error: "Acción desconocida." }, { status: 404 });
  if (!puedeAccion(quien, action!)) return Response.json({ error: `Esta llave no tiene permiso para «${action}».` }, { status: 403 });
  const entrada = a.entrada.safeParse(args);
  if (!entrada.success) {
    const p = entrada.error.issues[0];
    return Response.json({ error: `Dato no válido en «${p?.path.join(".") ?? ""}»: ${p?.message ?? ""}` }, { status: 400 });
  }
  try {
    const data = await (a.hacer as (db: D1Database, a: unknown) => Promise<unknown>)(db, entrada.data);
    return Response.json({ data });
  } catch (e) {
    if (e instanceof Aviso) return Response.json({ error: e.message }, { status: 400 });
    console.error(action, e);
    return Response.json({ error: "Error del servidor al guardar o leer los datos." }, { status: 500 });
  }
}

// --- Imágenes: se guardan en D1 (máximo 2 MB por fila) ---
const MAX_IMAGEN = 1_800_000;
function tipoImagen(b: Uint8Array): string | null {
  const txt = (i: number, f: number) => String.fromCharCode(...b.subarray(i, f));
  if (txt(1, 4) === "PNG") return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (txt(0, 4) === "RIFF" && txt(8, 12) === "WEBP") return "image/webp";
  return null;
}
export async function subirImagen(db: D1Database, url: URL, bytes: ArrayBuffer, quien: Quien): Promise<Response> {
  const juego = Number(url.searchParams.get("juego"));
  const tipo = url.searchParams.get("tipo");
  const contentType = tipoImagen(new Uint8Array(bytes));
  const error = (texto: string) => Response.json({ error: texto }, { status: 400 });
  if (tipo !== "caratula" && tipo !== "captura" && tipo !== "playnite") return error("Tipo de imagen desconocido.");
  if (!puedeImagen(quien, tipo)) return Response.json({ error: "Esta llave no puede subir ese tipo de imagen." }, { status: 403 });
  if (!contentType) return error("El archivo no es una imagen válida.");
  if (bytes.byteLength > MAX_IMAGEN) return error("La imagen es demasiado grande.");
  const g = await db.prepare("SELECT title FROM games WHERE id = ?").bind(juego).first<{ title: string }>();
  if (!g) return error("Ese juego ya no existe.");
  const clave = `${tipo}-${juego}-${crypto.randomUUID()}`;
  const guardar = db.prepare("INSERT INTO images (key, content_type, bytes, created_at) VALUES (?, ?, ?, ?)").bind(clave, contentType, bytes, Date.now());
  if (tipo === "playnite") {
    // Las de Playnite rellenan huecos o renuevan otra de Playnite: nunca
    // sustituyen una puesta a mano en la web.
    const origen = (url.searchParams.get("origen") ?? "").slice(0, 300);
    await db.batch([
      guardar,
      db.prepare("DELETE FROM images WHERE key = (SELECT cover_key FROM games WHERE id = ? AND cover_key LIKE 'playnite-%')").bind(juego),
      db.prepare("UPDATE games SET cover_key = ?, cover_source = ? WHERE id = ? AND (cover_key IS NULL OR cover_key LIKE 'playnite-%')").bind(clave, origen, juego),
      db.prepare("DELETE FROM images WHERE key = ?1 AND NOT EXISTS (SELECT 1 FROM games WHERE cover_key = ?1)").bind(clave),
    ]);
  } else if (tipo === "caratula") {
    await db.batch([
      db.prepare("DELETE FROM images WHERE key = (SELECT cover_key FROM games WHERE id = ?)").bind(juego),
      guardar,
      db.prepare("UPDATE games SET cover_key = ?, cover_source = NULL, updated_at = ? WHERE id = ?").bind(clave, Date.now(), juego),
      registrar(db, juego, g.title, "cover", "carátula propia"),
    ]);
  } else {
    const pie = (url.searchParams.get("pie") ?? "").slice(0, 200);
    await db.batch([
      guardar,
      db.prepare("INSERT INTO credit_shots (game_id, image_key, caption, created_at) VALUES (?, ?, ?, ?)").bind(juego, clave, pie, Date.now()),
      registrar(db, juego, g.title, "credits", pie),
    ]);
  }
  return Response.json({ data: { url: urlImagen(clave) } });
}
export async function leerImagen(db: D1Database, clave: string): Promise<Response> {
  const img = await db.prepare("SELECT content_type tipo, bytes FROM images WHERE key = ?").bind(clave).first<{ tipo: string; bytes: number[] | ArrayBuffer }>();
  if (!img) return new Response("No existe", { status: 404 });
  // Cada imagen nueva tiene otra clave, así que el móvil puede guardarla para siempre.
  return new Response(new Uint8Array(img.bytes), {
    headers: { "content-type": img.tipo, "cache-control": "private, max-age=31536000, immutable" },
  });
}
