// Lee Playnite en este PC, calcula los cambios y los envía a la web. Después
// completa carátulas y Metacritic.
//   npm run importar                    a la web de este PC (npm run web)
//   npm run importar -- --publicada     a la publicada
// Por la vía de Google Drive, en vez de enviarlo a la publicada lo deja en Drive.
//   … --todo                            busca en Metacritic todos los juegos de una vez
// Playnite lo lanza con --al-cerrar: espera a GameActivity, reintenta y apunta el
// resultado en %USERPROFILE%\.registro-juegos\importar.log
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { VIA } from "../ajustes.ts";
import { calcularCambios, type EstadoActual } from "../server/playnite.ts";
import { CARPETA } from "./comun.ts";
import { carpetaDrive, dejarEnDrive } from "./drive.ts";
import { IMAGENES, WEB, buscarMetacritic, llavePC, ponerCaratulas, publicada } from "./fichas.ts";
import { esperarReposo, leerActividad, leerBiblioteca } from "./leer-playnite.ts";

const porDrive = publicada && VIA === "drive";
const alCerrar = process.argv.includes("--al-cerrar");
const REGISTRO = join(CARPETA, "importar.log");
function decir(texto: string) {
  if (!alCerrar) { console.log(texto); return; }
  mkdirSync(CARPETA, { recursive: true });
  if (existsSync(REGISTRO) && statSync(REGISTRO).size > 200_000) renameSync(REGISTRO, `${REGISTRO}.1`);
  appendFileSync(REGISTRO, `${new Date().toLocaleString("es-ES")} ${texto}\n`);
}
async function llamar<T>(action: string, args: unknown): Promise<T> {
  const res = await fetch(`${WEB}/actions`, {
    method: "POST", headers: { "content-type": "application/json", ...llavePC() }, body: JSON.stringify({ action, args }), signal: AbortSignal.timeout(60_000),
  });
  const cuerpo = (await res.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!res.ok || !cuerpo || cuerpo.data === undefined) throw new Error(cuerpo?.error ?? `La web respondió ${res.status}`);
  return cuerpo.data;
}
// Devuelve la causa del fallo, o null si todo ha ido bien.
async function importar(): Promise<string | null> {
  let importado = false;
  try {
    const biblioteca = leerBiblioteca(), actividad = leerActividad();
    if (porDrive) { decir(await dejarEnDrive(carpetaDrive(), biblioteca, actividad, IMAGENES)); return null; }
    const cambios = calcularCambios(await llamar<EstadoActual>("playniteEstado", {}), biblioteca, actividad);
    await llamar("playniteAplicar", cambios);
    importado = true;
    decir(cambios.mensaje);
    decir(await ponerCaratulas(WEB, llamar, new Map(biblioteca.juegos.flatMap((j) => (j.caratula ? [[j.id_playnite, j.caratula]] : [])))));
    decir(await buscarMetacritic(process.argv.includes("--todo") ? 2000 : 25, llamar));
    return null;
  } catch (e) {
    const causa = e instanceof Error ? e.message : String(e);
    return importado ? `Playnite importado, pero faltan carátulas o notas: ${causa}` : `No se ha importado nada. ${causa}`;
  }
}

if (WEB.includes("CAMBIAME")) { decir("Falta terminar la instalación (INSTALAR.cmd)."); process.exit(1); }
if (alCerrar) await esperarReposo();
let fallo: string | null = null;
for (let intento = 1; intento <= (alCerrar ? 5 : 1); intento++) {
  if (intento > 1) await new Promise((r) => setTimeout(r, 60_000));
  fallo = await importar();
  if (!fallo) break;
  decir(fallo);
}
if (fallo) {
  if (!porDrive) await llamar("playniteFallo", { causa: fallo.slice(0, 500) }).catch(() => decir("Tampoco se pudo avisar a la web."));
  process.exitCode = 1;
}
