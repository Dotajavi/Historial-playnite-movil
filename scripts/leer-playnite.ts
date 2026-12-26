// Lee los datos de Playnite en este PC. Solo lectura.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ficheroActividad, ficheroBiblioteca, type Actividad, type Biblioteca } from "../server/playnite.ts";

const BIBLIOTECA = join(homedir(), ".registro-juegos", "biblioteca.json"); // la deja pc/al-cerrar.ps1
// Carpeta de datos del complemento GameActivity, que apunta cada partida.
const SESIONES = join(process.env.APPDATA ?? "", "Playnite/ExtensionsData/afbb1a0d-04a1-4d0c-9afa-c6e42ca855b4/GameActivity");
const DIAS = 90;

const json = (ruta: string): unknown => JSON.parse(readFileSync(ruta, "utf8").replace(/^\uFEFF/, ""));
const falta = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

export function leerBiblioteca(ruta = BIBLIOTECA): Biblioteca {
  try {
    return ficheroBiblioteca.parse({ generado_el: statSync(ruta).mtime.toISOString(), juegos: json(ruta) });
  } catch (e) {
    if (falta(e)) throw new Error("Playnite aún no ha dejado la lista de juegos: revisa los scripts de Playnite (INSTALAR.md) y ciérralo una vez.");
    throw new Error(`No se puede leer la lista de juegos: ${String(e).slice(0, 200)}`);
  }
}

interface Partida { DateSession: string; ElapsedSeconds?: number | null }
export function leerActividad(carpeta = SESIONES, ahora = Date.now()): Actividad {
  let ficheros: string[];
  try { ficheros = readdirSync(carpeta).filter((f) => f.endsWith(".json")).sort(); } catch (e) {
    if (falta(e)) throw new Error("No encuentro los datos de GameActivity: instala ese complemento en Playnite y juega una partida.");
    throw e;
  }
  const juegos = ficheros.map((f) => {
    // Un fichero a medio escribir da error y se reintenta: nunca se omite en silencio.
    const d = json(join(carpeta, f)) as { Name?: string; Id?: string; Items?: Partida[] };
    const sesiones = (d.Items ?? [])
      // GameActivity escribe la hora en UTC con 7 decimales.
      .map((i) => ({ cuando: Date.parse(`${i.DateSession.split(".")[0]!.replace(/Z$/, "")}Z`), segundos: i.ElapsedSeconds ?? 0 }))
      .filter((s) => s.segundos > 0 && s.cuando >= ahora - DIAS * 86_400_000)
      .sort((a, b) => b.cuando - a.cuando);
    return {
      nombre: d.Name || f.slice(0, -5), id_playnite: d.Id || f.slice(0, -5),
      sesiones_recientes: sesiones.map((s) => ({ fecha: new Date(s.cuando).toISOString(), minutos: Math.round(s.segundos / 6) / 10 })),
    };
  }).filter((j) => j.sesiones_recientes.length);
  return ficheroActividad.parse({ generado_el: new Date(ahora).toISOString(), juegos });
}

// GameActivity tarda en apuntar la partida: se espera a que su carpeta lleve 15
// segundos sin cambios, dos minutos como mucho.
export async function esperarReposo(carpeta = SESIONES, quieto = 15_000, maximo = 120_000, cada = 3_000): Promise<void> {
  const foto = () => {
    try { return readdirSync(carpeta).map((f) => { const s = statSync(join(carpeta, f)); return `${f}:${s.mtimeMs}:${s.size}`; }).join(); } catch { return ""; }
  };
  const inicio = Date.now();
  let vista = foto(), desde = inicio;
  while (Date.now() - desde < quieto && Date.now() - inicio < maximo) {
    await new Promise((r) => setTimeout(r, cada));
    const f = foto();
    if (f !== vista) { vista = f; desde = Date.now(); }
  }
}
