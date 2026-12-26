// Cálculo de la importación de Playnite. Función pura: recibe lo que hay en la
// base y los dos ficheros y devuelve solo los cambios. La ejecuta el script del
// PC, no Cloudflare (10 ms de CPU por petición no dan para 1.700 juegos).
import { z } from "zod";
import { claveMeta, claveOrden, fechaMadrid, type GameStatus } from "./comun.ts";

export const ficheroActividad = z.object({
  generado_el: z.string().max(64),
  juegos: z.array(z.object({
    nombre: z.string().trim().min(1).max(200),
    id_playnite: z.string().max(100).default(""),
    sesiones_recientes: z.array(z.object({
      fecha: z.iso.datetime({ offset: true }),
      minutos: z.number().min(0).max(60 * 24 * 7),
    })).default([]),
  })),
});
export const ficheroBiblioteca = z.object({
  generado_el: z.string().max(64),
  juegos: z.array(z.object({
    nombre: z.string().trim().max(200).nullable().transform((v) => v ?? ""),
    id_playnite: z.string().trim().max(100).default(""),
    fuente: z.string().trim().nullable().default(null),
    plataformas: z.array(z.string().trim()).default([]),
    instalado: z.boolean().default(false),
    oculto: z.boolean().default(false),
    favorito: z.boolean().default(false),
    estado: z.string().trim().nullable().default(null),
    horas_jugadas: z.number().min(0).max(100000).default(0),
    veces_jugado: z.number().int().min(0).default(0),
    ultima_vez: z.string().nullable().default(null),
    anadido: z.string().nullable().default(null),
    ano_lanzamiento: z.number().int().nullable().default(null),
    generos: z.array(z.string().trim()).default([]),
    // Carátula puesta en Playnite, «id\\fichero.jpg» (si el exportador la manda).
    caratula: z.string().nullable().default(null),
  })),
});
export type Actividad = z.infer<typeof ficheroActividad>;
export type Biblioteca = z.infer<typeof ficheroBiblioteca>;
type Entrada = Biblioteca["juegos"][number];

// Campos que mantiene Playnite. Nada de estado, nota, notas ni imágenes.
export interface CamposPlaynite {
  hours: number;
  lastPlayedAt: string | null;
  platform: string;
  platforms: string;
  genres: string;
  releaseYear: number | null;
  timesPlayed: number;
  favorite: number;
  installed: number;
  hidden: number;
  playniteAddedAt: string | null;
}
export interface FichaActual extends CamposPlaynite { id: number; title: string; status: GameStatus }
export interface EstadoActual {
  juegos: FichaActual[];
  ids: { playniteId: string; gameId: number }[];
  sesiones: { gameId: number; sessionAt: string }[];
  // Eliminados a mano y cuándo (ms): solo vuelven si se juegan después.
  eliminados: { playniteId: string; desde: number }[];
  // Primer id libre: las fichas nuevas se numeran al calcular los cambios.
  siguienteId: number;
}
export interface FichaNueva extends FichaActual { sortTitle: string; metaKey: string }
export interface Cambio extends CamposPlaynite { id: number; metaKey: string; salirDeBiblioteca: number }
export interface Cambios {
  nuevos: FichaNueva[];
  cambios: Cambio[];
  ids: { playniteId: string; gameId: number }[];
  sesiones: { gameId: number; playniteId: string; sessionAt: string; localAt: string; minutes: number }[];
  generadoEl: string;
  mensaje: string;
}

const ESTADOS: Record<string, GameStatus> = {
  "not played": "biblioteca", played: "jugado", completed: "completado", playing: "jugando", abandoned: "abandonado",
};
const RANGO: Record<GameStatus, number> = {
  biblioteca: 0, abandonado: 1, jugado: 2, demos: 2.5, pausado: 3, sin_fin: 4, jugando: 5, completado: 6, cien: 7,
};
const ROMANOS: Record<string, string> = {
  i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10",
  xi: "11", xii: "12", xiii: "13", xiv: "14", xv: "15", xvi: "16", xvii: "17", xviii: "18", xix: "19", xx: "20",
};
// Juegos que Playnite llama de una forma y tú de otra: nombre en Playnite ->
// nombre de la ficha en la web. Añade aquí los tuyos.
const ALIAS = new Map(([
  ["Grand Theft Auto VI", "Gta 6"],
] as const).map(([variante, ficha]) => [claveTitulo(variante), claveTitulo(ficha)]));

function claveTitulo(t: string): string {
  return t.trim().toLowerCase().replace(/\s+/g, " ");
}
export function claveCanonica(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['\u2019]s(?![a-z0-9])/g, "s").split(/[^a-z0-9]+/).filter(Boolean)
    .map((p) => ROMANOS[p] ?? p).join(" ");
}
function dia(v: string | null): string | null {
  // 1970-01-01 es el «sin fecha» de algunas tiendas, no una sesión.
  return v && /^\d{4}-\d{2}-\d{2}/.test(v) && v >= "1980" ? v.slice(0, 10) : null;
}
const mayor = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);
const menor = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : a ?? b);
function unir(actual: string, nuevos: (string | null)[], max: number): string {
  const partes = actual.split(",").map((p) => p.trim()).filter(Boolean);
  const vistos = new Set(partes.map((p) => p.toLowerCase()));
  for (const n of nuevos) {
    if (n && !vistos.has(n.toLowerCase())) { vistos.add(n.toLowerCase()); partes.push(n); }
  }
  return partes.join(", ").slice(0, max);
}
function anadir<K, V>(mapa: Map<K, V[]>, clave: K, ...valores: V[]) {
  const lista = mapa.get(clave);
  if (lista) lista.push(...valores); else mapa.set(clave, valores);
}
const n = (v: number) => v.toLocaleString("es-ES");

// Un juego puede tener una entrada por tienda: horas y veces se suman.
function fusionar(entradas: Entrada[]) {
  const porHoras = [...entradas].sort((a, b) => b.horas_jugadas - a.horas_jugadas);
  const hours = Math.round(entradas.reduce((s, e) => s + e.horas_jugadas, 0) * 10000) / 10000;
  let status: GameStatus = "biblioteca";
  for (const e of entradas) {
    const s = ESTADOS[(e.estado ?? "").toLowerCase()] ?? "biblioteca";
    if (RANGO[s] > RANGO[status]) status = s;
  }
  if (status === "biblioteca" && hours > 0) status = "jugado";
  return {
    title: porHoras[0]!.nombre,
    status,
    hours,
    timesPlayed: entradas.reduce((s, e) => s + e.veces_jugado, 0),
    lastPlayedAt: entradas.reduce<string | null>((f, e) => mayor(f, dia(e.ultima_vez)), null),
    playniteAddedAt: entradas.reduce<string | null>((f, e) => menor(f, dia(e.anadido)), null),
    fuentes: entradas.map((e) => e.fuente),
    plataformas: entradas.flatMap((e) => e.plataformas),
    generos: entradas.flatMap((e) => e.generos),
    releaseYear: porHoras.find((e) => e.ano_lanzamiento !== null)?.ano_lanzamiento ?? null,
    favorite: entradas.some((e) => e.favorito) ? 1 : 0,
    installed: entradas.some((e) => e.instalado) ? 1 : 0,
    hidden: entradas.every((e) => e.oculto) ? 1 : 0,
  };
}

export function calcularCambios(estado: EstadoActual, biblioteca: Biblioteca, actividad: Actividad): Cambios {
  const fichas = new Map(estado.juegos.map((g) => [g.id, { ...g }]));
  const originales = new Map(estado.juegos.map((g) => [g.id, g]));
  const idAFicha = new Map(estado.ids.map((i) => [i.playniteId, i.gameId]));
  const eliminados = new Map(estado.eliminados.map((e) => [e.playniteId, e.desde]));
  const despues = (playniteId: string, fecha: string | null) => !eliminados.has(playniteId) || (fecha !== null && Date.parse(fecha) > eliminados.get(playniteId)!);
  const vueltos = new Set(actividad.juegos.filter((j) => j.sesiones_recientes.some((s) => despues(j.id_playnite, s.fecha))).map((j) => j.id_playnite));
  // «Última vez» no trae zona horaria: solo cuenta si es de otro día posterior.
  for (const e of biblioteca.juegos) {
    const desde = eliminados.get(e.id_playnite);
    if (desde !== undefined && (dia(e.ultima_vez) ?? "") > fechaMadrid(new Date(desde)).slice(0, 10)) vueltos.add(e.id_playnite);
  }
  const omitir = (playniteId: string) => eliminados.has(playniteId) && !vueltos.has(playniteId) && !idAFicha.has(playniteId);
  const porTitulo = new Map<string, number[]>();
  const porCanonico = new Map<string, number[]>();
  const indexar = (g: { id: number; title: string }) => {
    anadir(porTitulo, claveTitulo(g.title), g.id);
    const canonica = claveCanonica(g.title);
    if (canonica) anadir(porCanonico, canonica, g.id);
  };
  for (const g of estado.juegos) indexar(g);

  // Título exacto, después alias aprobado y por último título normalizado.
  // Si hay varias fichas candidatas no se elige ninguna.
  const casarTitulo = (titulo: string): number | "dudoso" | null => {
    const clave = claveTitulo(titulo);
    const alias = ALIAS.get(clave);
    for (const ids of [porTitulo.get(clave), alias ? porTitulo.get(alias) : undefined, porCanonico.get(claveCanonica(titulo))]) {
      if (ids) return ids.length === 1 ? ids[0]! : "dudoso";
    }
    return null;
  };

  // --- Biblioteca ---
  const grupos = new Map<string, Entrada[]>();
  let omitidos = 0;
  const sinCasar: string[] = [];
  for (const e of biblioteca.juegos) {
    if (omitir(e.id_playnite)) { omitidos++; continue; }
    if (!e.nombre) { sinCasar.push("(sin nombre)"); continue; }
    anadir(grupos, claveTitulo(e.nombre), e);
  }
  const existentes = new Map<number, Entrada[]>();
  const nuevosGrupos = new Map<string, Entrada[]>();
  for (const [clave, entradas] of grupos) {
    const conocidas = new Set(entradas.flatMap((e) => idAFicha.get(e.id_playnite) ?? []));
    const destino = conocidas.size === 1 ? [...conocidas][0]! : conocidas.size > 1 ? "dudoso" : casarTitulo(entradas[0]!.nombre);
    if (destino === "dudoso") sinCasar.push(entradas[0]!.nombre);
    else if (destino !== null && fichas.has(destino)) anadir(existentes, destino, ...entradas);
    else anadir(nuevosGrupos, ALIAS.get(clave) ?? clave, ...entradas);
  }

  const ids: Cambios["ids"] = [];
  const enlazar = (gameId: number, entradas: Entrada[]) => {
    for (const { id_playnite: playniteId } of entradas) {
      if (playniteId && !idAFicha.has(playniteId)) { idAFicha.set(playniteId, gameId); ids.push({ playniteId, gameId }); }
    }
  };
  for (const [id, entradas] of existentes) {
    const g = fichas.get(id)!;
    const f = fusionar(entradas);
    Object.assign(g, {
      hours: Math.max(g.hours, f.hours),
      lastPlayedAt: mayor(g.lastPlayedAt, f.lastPlayedAt),
      platform: unir(g.platform, f.fuentes, 120),
      platforms: unir(g.platforms, f.plataformas, 200),
      genres: g.genres || unir("", f.generos, 200),
      releaseYear: f.releaseYear ?? g.releaseYear,
      timesPlayed: Math.max(g.timesPlayed, f.timesPlayed),
      favorite: f.favorite, installed: f.installed, hidden: f.hidden,
      playniteAddedAt: menor(g.playniteAddedAt, f.playniteAddedAt),
    } satisfies CamposPlaynite);
    enlazar(id, entradas);
  }
  let siguienteId = estado.siguienteId;
  const nuevosIds: number[] = [];
  for (const entradas of nuevosGrupos.values()) {
    const { fuentes, plataformas, generos, ...f } = fusionar(entradas);
    const g: FichaActual = {
      ...f, id: siguienteId++,
      platform: unir("", fuentes, 120), platforms: unir("", plataformas, 200), genres: unir("", generos, 200),
    };
    fichas.set(g.id, g);
    nuevosIds.push(g.id);
    indexar(g);
    enlazar(g.id, entradas);
  }

  // --- Sesiones: alimentan portada e historial, nunca suman horas. El total ya
  // viene de la biblioteca, que las incluye.
  const contadas = new Set(estado.sesiones.map((s) => `${s.gameId}|${s.sessionAt}`));
  const sesiones: Cambios["sesiones"] = [];
  const sesionesSinFicha: string[] = [];
  for (const j of actividad.juegos) {
    let id = idAFicha.get(j.id_playnite);
    if (id === undefined) {
      if (omitir(j.id_playnite)) continue;
      const porNombre = casarTitulo(j.nombre);
      if (typeof porNombre === "number") id = porNombre;
    }
    const g = id === undefined ? undefined : fichas.get(id);
    if (!g) { if (j.sesiones_recientes.length) sesionesSinFicha.push(j.nombre); continue; }
    for (const s of j.sesiones_recientes) {
      // Si el juego se eliminó, sus partidas de antes no vuelven.
      if (!despues(j.id_playnite, s.fecha)) continue;
      const instante = new Date(s.fecha);
      const sessionAt = instante.toISOString();
      const clave = `${g.id}|${sessionAt}`;
      if (contadas.has(clave)) continue;
      contadas.add(clave);
      const localAt = fechaMadrid(instante);
      sesiones.push({ gameId: g.id, playniteId: j.id_playnite, sessionAt, localAt, minutes: s.minutos });
      g.lastPlayedAt = mayor(g.lastPlayedAt, localAt.slice(0, 10));
      if (g.status === "biblioteca") g.status = "jugado";
    }
  }

  const campos = ["hours", "lastPlayedAt", "platform", "platforms", "genres", "releaseYear", "timesPlayed", "favorite", "installed", "hidden", "playniteAddedAt", "status"] as const;
  const cambios: Cambio[] = [];
  for (const [id, antes] of originales) {
    const { title: _t, status, ...g } = fichas.get(id)!;
    if (campos.every((c) => antes[c] === fichas.get(id)![c])) continue;
    cambios.push({ ...g, metaKey: claveMeta(g.platform, g.genres), salirDeBiblioteca: status !== antes.status ? 1 : 0 });
  }
  const nuevos = nuevosIds.map((id) => {
    const g = fichas.get(id)!;
    return { ...g, sortTitle: claveOrden(g.title), metaKey: claveMeta(g.platform, g.genres) };
  });

  const minutos = Math.round(sesiones.reduce((s, x) => s + x.minutes, 0) * 10) / 10;
  const partes = [
    `${n(biblioteca.juegos.length)} entradas leídas`,
    `${n(nuevos.length)} juegos nuevos`,
    `${n(cambios.length)} actualizados`,
    sesiones.length === 1 ? `1 sesión nueva (${n(minutos)} min)` : `${n(sesiones.length)} sesiones nuevas (${n(minutos)} min)`,
  ];
  if (omitidos) partes.push(`${n(omitidos)} omitidas por estar eliminadas a mano`);
  let mensaje = `${partes.join(", ")}.`;
  if (sinCasar.length) mensaje += ` Sin casar por haber varias fichas posibles: ${sinCasar.join(", ")}.`;
  if (sesionesSinFicha.length) mensaje += ` Sesiones sin ficha: ${sesionesSinFicha.join(", ")}.`;
  return { nuevos, cambios, ids, sesiones, generadoEl: mayor(biblioteca.generado_el, actividad.generado_el)!, mensaje };
}
