// Vía de Google Drive: deja en tu carpeta de Drive lo que ha cambiado en Playnite.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { ACTIVIDAD, BIBLIOTECA, CARATULAS, CARPETA, nombreEnDrive } from "../google/ficheros.ts";
import type { Actividad, Biblioteca } from "../server/playnite.ts";
import { ENSAYO } from "./comun.ts";

// La letra de Drive puede cambiar: se busca la unidad que tiene «Mi unidad».
export function carpetaDrive(): string {
  const raices = ENSAYO ? [join(ENSAYO, "drive")]
    : [..."DEFGHIJKLMNOPQRSTUVWXYZABC"].flatMap((l) => ["Mi unidad", "My Drive"].map((n) => `${l}:/${n}`));
  const raiz = raices.find((r) => existsSync(r));
  if (!raiz) throw new Error("No encuentro Google Drive en este PC: abre Google Drive para ordenadores e inicia sesión.");
  mkdirSync(join(raiz, CARPETA), { recursive: true });
  return join(raiz, CARPETA);
}
const leer = (ruta: string): { juegos?: unknown[] } | string[] | null => {
  try { return JSON.parse(readFileSync(ruta, "utf8")); } catch { return null; }
};
// Se escribe sobre el mismo fichero, y solo si cambia: así Google sabe si hay algo nuevo.
function guardar(ruta: string, datos: Biblioteca | Actividad): boolean {
  const antes = leer(ruta) as { juegos?: unknown[] } | null;
  if (JSON.stringify(antes?.juegos) === JSON.stringify(datos.juegos)) return false;
  writeFileSync(ruta, JSON.stringify(datos));
  return true;
}
export async function dejarEnDrive(destino: string, biblioteca: Biblioteca, actividad: Actividad, imagenes: string): Promise<string> {
  if (!biblioteca.juegos.length) throw new Error("La lista de juegos de Playnite está vacía: no se cambia nada en Drive.");
  const hecho: string[] = [];
  if (guardar(join(destino, ACTIVIDAD), actividad)) hecho.push("partidas");
  if (guardar(join(destino, BIBLIOTECA), biblioteca)) hecho.push("juegos");

  const puestas = [...new Set(biblioteca.juegos.flatMap((j) => (/^[0-9a-f-]{36}\\[^\\/:]+$/i.test(j.caratula ?? "") ? [j.caratula!] : [])))].sort();
  const registro = join(destino, CARATULAS);
  const vistas = existsSync(registro) ? leer(registro) : null;
  if (!Array.isArray(vistas)) {
    // Primera vez: la web ya tiene todas las de hoy (las sube el instalador).
    writeFileSync(registro, JSON.stringify(puestas));
  } else {
    const conocidas = new Set(vistas);
    const copiadas: string[] = [];
    for (const c of puestas) {
      if (conocidas.has(c) || !existsSync(join(imagenes, c))) continue;
      const jpg = await sharp(join(imagenes, c)).resize(480, 720, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#000" }).jpeg({ quality: 84 }).toBuffer().catch(() => null);
      if (!jpg) continue; // no es una imagen que se pueda leer
      mkdirSync(join(destino, "caratulas"), { recursive: true });
      writeFileSync(join(destino, "caratulas", nombreEnDrive(c)), jpg);
      copiadas.push(c);
    }
    if (copiadas.length) {
      // Al final: al cambiar, avisa de que las imágenes ya están.
      writeFileSync(registro, JSON.stringify([...conocidas, ...copiadas].sort()));
      hecho.push(`${copiadas.length} carátulas`);
    }
  }
  return hecho.length ? `Dejado en Drive: ${hecho.join(", ")}.` : "Drive ya estaba al día.";
}
