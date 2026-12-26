// Ficha de Metacritic de un juego. Su robots.txt excluye el buscador (/search)
// pero no las fichas (/game/…): se prueba la dirección que tocaría por el título
// y solo se acepta si el nombre y el año de la ficha coinciden.
import { claveCanonica } from "./playnite.ts";

const A_ROMANO = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi"];

export const limpiarTitulo = (t: string) => t.replace(/[™®©]/g, "").replace(/\s*[([][^\])]*[\])]/g, "").trim() || t;
const clave = (t: string) => claveCanonica(limpiarTitulo(t)).split(" ").filter((p) => p !== "and").join(" ");

export function direcciones(titulo: string, anio: number | null): string[] {
  const guiones = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const limpio = limpiarTitulo(titulo);
  const base = [guiones(limpio.replace(/&/g, " ")), guiones(limpio.replace(/&/g, " and "))];
  const variantes = base.flatMap((s) => {
    const partes = s.split("-");
    const romano = partes.map((p) => A_ROMANO[Number(p)] || p).join("-");
    const arabigo = partes.map((p, i) => (i > 0 && p !== "i" && A_ROMANO.indexOf(p) > 0 ? String(A_ROMANO.indexOf(p)) : p)).join("-");
    return [s, romano, arabigo];
  });
  if (anio) variantes.push(`${base[0]}-${anio}`);
  return [...new Set(variantes)].filter(Boolean).map((s) => `https://www.metacritic.com/game/${s}/`);
}

export interface Ficha {
  url: string; titulo: string; anio: number | null; nota: number | null;
  generos: string[]; plataformas: string[];
  caratula: string | null; // «6/3/6-1-590572-13.jpg»: se pide a través de /caratula
}
const lista = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x.trim() !== "");

export function datosFicha(html: string): Ficha | null {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let d;
    try { d = JSON.parse(json!); } catch { continue; }
    if (d?.["@type"] !== "VideoGame" || typeof d.name !== "string" || typeof d.url !== "string") continue;
    if (!/^https:\/\/www\.metacritic\.com\/game\/[^/?#\s"<>]+\/$/.test(d.url)) return null;
    const nota = Number(d.aggregateRating?.ratingValue);
    // La primera imagen es la apaisada; la última, la carátula. Si solo hay una
    // puede ser cualquiera: el móvil descarta las apaisadas.
    const imagen = String([d.screenshot].flat().at(-1)?.contentUrl ?? d.image ?? "");
    return {
      url: d.url, titulo: d.name, anio: Number(String(d.datePublished ?? "").slice(0, 4)) || null,
      nota: Number.isInteger(nota) && nota > 0 && nota <= 100 ? nota : null,
      generos: lista(d.genre), plataformas: lista(d.gamePlatform),
      caratula: imagen.match(/\/catalog\/provider\/(\d+\/\d+\/[\w-]+\.(?:jpe?g|png|webp))/)?.[1] ?? null,
    };
  }
  return null;
}

export const mismoTitulo = (a: string, b: string) => clave(a) !== "" && clave(a) === clave(b);
export function leerFicha(html: string, titulo: string, anio: number | null): { url: string; nota: number | null } | null {
  const f = datosFicha(html);
  if (!f || !mismoTitulo(f.titulo, titulo)) return null;
  // «Doom» de 1993 y de 2016 se llaman igual: el año los separa. Se admite
  // hasta 3 años después porque Playnite suele dar el del acceso anticipado.
  if (anio && f.anio && (f.anio < anio - 1 || f.anio > anio + 3)) return null;
  return { url: f.url, nota: f.nota };
}

const AGENTE = { "user-agent": "registro-juegos-personal/1.0" };
// Pide una ficha y lee solo hasta sus datos, que van al principio: la página
// entera pesa medio mega. null = esa dirección no existe.
export async function pedirFicha(url: string): Promise<Ficha | null> {
  const res = await fetch(url, { headers: AGENTE, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (res.status === 404 || res.status === 301 || res.status === 302) return null;
  // Si Metacritic dice que no, no se intenta esquivar.
  if (!res.ok || !res.body) throw new Error(`Metacritic respondió ${res.status}`);
  const lector = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let html = "";
  for (;;) {
    const { done, value } = await lector.read();
    if (value) html += value;
    const i = html.indexOf('"@type":"VideoGame"');
    if (done || html.length > 2e6 || (i >= 0 && html.indexOf("</script>", i) >= 0)) break;
  }
  void lector.cancel().catch(() => {});
  return datosFicha(html);
}
export async function pedirCaratula(ruta: string | null): Promise<Response> {
  if (!ruta || !/^\d+\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$/.test(ruta)) return new Response("Imagen no válida", { status: 400 });
  const res = await fetch(`https://www.metacritic.com/a/img/catalog/provider/${ruta}`, { headers: AGENTE, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  const tipo = res.headers.get("content-type") ?? "";
  if (!res.ok || !/^image\/(jpeg|png|webp)/.test(tipo)) return new Response("Metacritic no da esa imagen", { status: 502 });
  return new Response(res.body, { headers: { "content-type": tipo, "cache-control": "private, max-age=86400" } });
}
