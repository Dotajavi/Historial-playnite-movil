// Después de importar: carátulas desde Playnite y enlace y nota de Metacritic.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import sharp from "sharp";
import { WEB as PUBLICADA } from "../ajustes.ts";
import type { Acciones } from "../server/acciones.ts";
import { direcciones, leerFicha } from "../server/metacritic.ts";

// Sin nada, la web de este PC; con --publicada o --al-cerrar, la de ajustes.ts.
// La llave (npm run llave -- pc) solo viaja a la publicada.
const publicada = process.argv.includes("--publicada") || process.argv.includes("--al-cerrar");
export const WEB = process.env.REGISTRO_URL ?? (publicada ? PUBLICADA : "http://127.0.0.1:8788");
export function llavePC(): Record<string, string> {
  const ruta = join(homedir(), ".registro-juegos", "pc.llave");
  return WEB.startsWith("https://") && existsSync(ruta) ? { authorization: `Bearer ${readFileSync(ruta, "utf8").trim()}` } : {};
}

type Llamar = <T>(action: string, args: unknown) => Promise<T>;
type Respuesta<K extends keyof Acciones> = Awaited<ReturnType<Acciones[K]["hacer"]>>;
const IMAGENES = join(process.env.APPDATA ?? "", "Playnite/library/files");

// En la carpeta de cada juego hay icono, fondo y carátula: esta es la vertical.
// Si el exportador dice cuál está puesta en Playnite, manda esa.
async function buscarCaratula(ids: string[], puestas: Map<string, string>): Promise<string | null> {
  for (const id of ids) {
    const puesta = puestas.get(id);
    if (puesta && /^[0-9a-f-]{36}[\\/][^\\/]+$/i.test(puesta) && existsSync(join(IMAGENES, puesta))) return join(IMAGENES, puesta);
  }
  for (const id of ids) {
    const dir = join(IMAGENES, id);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !existsSync(dir)) continue;
    const ficheros = readdirSync(dir).map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    for (const f of ficheros) {
      const m = await sharp(f).metadata().catch(() => null);
      if (m?.width && m.height && m.width >= 150 && m.width / m.height > 0.55 && m.width / m.height < 0.85) return f;
    }
  }
  return null;
}

export async function ponerCaratulas(web: string, llamar: Llamar, enPlaynite: Map<string, string>): Promise<string> {
  const { juegos } = await llamar<Respuesta<"caratulasPendientes">>("caratulasPendientes", {});
  if (!juegos.length) return "Carátulas al día.";
  if (!existsSync(IMAGENES)) throw new Error("no encuentro las imágenes de Playnite en este PC");
  let puestas = 0, iguales = 0;
  const sin: string[] = [];
  const cola = [...juegos];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let j = cola.shift(); j; j = cola.shift()) {
      const fichero = await buscarCaratula(j.ids.split(",").sort(), enPlaynite);
      if (!fichero) { sin.push(j.title); continue; }
      const origen = relative(IMAGENES, fichero);
      if (!j.falta && origen === j.origen) { iguales++; continue; }
      const webp = await sharp(fichero).resize(480, 720, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
      const res = await fetch(`${web}/img?tipo=playnite&juego=${j.id}&origen=${encodeURIComponent(origen)}`, { method: "POST", headers: llavePC(), body: new Uint8Array(webp) });
      if (!res.ok) throw new Error(`la web rechazó la carátula de «${j.title}» (${res.status})`);
      puestas++;
    }
  }));
  return `Carátulas de Playnite: ${puestas} nuevas o cambiadas, ${iguales} sin cambios, ${sin.length} juegos no tienen ninguna en Playnite.`;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function buscarMetacritic(limite: number, llamar: Llamar): Promise<string> {
  const { juegos } = await llamar<Respuesta<"metacriticPendientes">>("metacriticPendientes", { limite });
  let encontrados = 0;
  for (const j of juegos) {
    let hallado: ReturnType<typeof leerFicha> = null;
    for (const url of j.url ? [j.url] : direcciones(j.title, j.releaseYear)) {
      await esperar(1000); // sin prisa: una petición por segundo
      const res = await fetch(url, { headers: { "user-agent": "registro-juegos-personal/1.0" }, signal: AbortSignal.timeout(20000) });
      // Una dirección que ya no existe da 404 o una redirección sin destino.
      if (res.status === 404 || res.status === 301) continue;
      // Si Metacritic dice que no, se para; no se intenta esquivar.
      if (!res.ok) throw new Error(`Metacritic respondió ${res.status}; se seguirá en la próxima actualización`);
      hallado = leerFicha(await res.text(), j.title, j.releaseYear);
      if (hallado) break;
    }
    await llamar("metacriticGuardar", { id: j.id, url: hallado?.url ?? null, nota: hallado?.nota ?? null });
    if (hallado) encontrados++;
  }
  return juegos.length ? `Metacritic: ${encontrados} fichas encontradas de ${juegos.length} buscadas.` : "Metacritic al día.";
}
