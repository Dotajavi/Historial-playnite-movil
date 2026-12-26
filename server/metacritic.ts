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

export function leerFicha(html: string, titulo: string, anio: number | null): { url: string; nota: number | null } | null {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let d;
    try { d = JSON.parse(json!); } catch { continue; }
    if (d?.["@type"] !== "VideoGame" || typeof d.name !== "string" || typeof d.url !== "string") continue;
    if (!clave(titulo) || clave(d.name) !== clave(titulo)) return null;
    // «Doom» de 1993 y de 2016 se llaman igual: el año los separa. Se admite
    // hasta 3 años después porque Playnite suele dar el del acceso anticipado.
    const suAnio = Number(String(d.datePublished ?? "").slice(0, 4));
    if (anio && suAnio && (suAnio < anio - 1 || suAnio > anio + 3)) return null;
    if (!/^https:\/\/www\.metacritic\.com\/game\/[^/?#\s"<>]+\/$/.test(d.url)) return null;
    const nota = Number(d.aggregateRating?.ratingValue);
    return { url: d.url, nota: Number.isInteger(nota) && nota > 0 && nota <= 100 ? nota : null };
  }
  return null;
}
