/// <reference types="google-apps-script" />
// Solo para la vía de Google Drive. Programa de Google Apps Script, en tu cuenta:
// cada 5 minutos, o al pulsar «Actualizar ahora» en la web, mira si han cambiado los
// ficheros que el PC deja en Drive y, solo entonces, envía los cambios a la web. Se compila con «npm run google» en google/dist/Codigo.js.
// Aquí no hay fetch, URL ni crypto: solo los servicios de Google, y sin esperas.
import { WEB } from "../ajustes.ts";
import type { Acciones } from "../server/acciones.ts";
import { fechaMadrid } from "../server/comun.ts";
import { direcciones, leerFicha } from "../server/metacritic.ts";
import { calcularCambios, ficheroActividad, ficheroBiblioteca } from "../server/playnite.ts";
import { ACTIVIDAD, BIBLIOTECA, CARATULAS, CARPETA, nombreEnDrive } from "./ficheros.ts";

const MINUTO = 60_000;
type Respuesta<K extends keyof Acciones> = Awaited<ReturnType<Acciones[K]["hacer"]>>;
const props = () => PropertiesService.getScriptProperties();

function llamar<T>(action: string, args: unknown): T {
  const res = UrlFetchApp.fetch(`${WEB}/actions`, {
    method: "post", contentType: "application/json", payload: JSON.stringify({ action, args }),
    headers: { Authorization: `Bearer ${props().getProperty("LLAVE")}` }, muteHttpExceptions: true, followRedirects: false,
  });
  let cuerpo: { data?: T; error?: string } | null = null;
  try { cuerpo = JSON.parse(res.getContentText()); } catch { /* se informa abajo con el código */ }
  if (res.getResponseCode() !== 200 || cuerpo?.data === undefined) throw new Error(cuerpo?.error ?? `La web respondió ${res.getResponseCode()}`);
  return cuerpo.data;
}
function fichero(carpeta: GoogleAppsScript.Drive.Folder, nombre: string) {
  const f = carpeta.getFilesByName(nombre);
  return f.hasNext() ? f.next() : null;
}
function leer<T>(f: GoogleAppsScript.Drive.File | null, nombre: string, formato: { parse(v: unknown): T }): T {
  if (!f) throw new Error(`No encuentro ${nombre} en Drive.`);
  try {
    return formato.parse(JSON.parse(f.getBlob().getDataAsString("UTF-8").replace(/^\uFEFF/, "")));
  } catch (e) {
    throw new Error(`No se puede leer ${nombre}: ${causa(e).slice(0, 200)}`);
  }
}
const causa = (e: unknown) => (e instanceof Error ? e.message : String(e));

// El PC deja en Drive, ya reducidas, las carátulas nuevas o cambiadas:
// «id\fichero.jpg» de Playnite se llama allí «id__fichero.jpg.jpg».
function ponerCaratulas(carpeta: GoogleAppsScript.Drive.Folder, puestas: Map<string, string>): string {
  const carpetas = carpeta.getFoldersByName("caratulas");
  if (!carpetas.hasNext()) return "Carátulas al día.";
  const enDrive = new Map<string, GoogleAppsScript.Drive.File>();
  for (const f = carpetas.next().getFiles(); f.hasNext();) { const x = f.next(); enDrive.set(x.getName(), x); }
  if (!enDrive.size) return "Carátulas al día.";
  let n = 0;
  for (const j of llamar<Respuesta<"caratulasPendientes">>("caratulasPendientes", {}).juegos) {
    const origen = j.ids.split(",").sort().map((id) => puestas.get(id)).find((p) => p);
    if (!origen || (!j.falta && origen === j.origen)) continue;
    const f = enDrive.get(nombreEnDrive(origen));
    if (!f) continue;
    const res = UrlFetchApp.fetch(`${WEB}/img?tipo=playnite&juego=${j.id}&origen=${encodeURIComponent(origen)}`, {
      method: "post", contentType: "image/jpeg", payload: f.getBlob().getBytes(),
      headers: { Authorization: `Bearer ${props().getProperty("LLAVE")}` }, muteHttpExceptions: true, followRedirects: false,
    });
    if (res.getResponseCode() !== 200) throw new Error(`la web rechazó la carátula de «${j.title}» (${res.getResponseCode()})`);
    n++;
  }
  return n ? `Carátulas nuevas: ${n}.` : "Carátulas al día.";
}
// A una petición por segundo y pocas por vez: cada ejecución dura poco.
function buscarMetacritic(limite: number): string {
  const { juegos } = llamar<Respuesta<"metacriticPendientes">>("metacriticPendientes", { limite });
  let encontrados = 0;
  for (const j of juegos) {
    let hallado: ReturnType<typeof leerFicha> = null;
    for (const url of j.url ? [j.url] : direcciones(j.title, j.releaseYear)) {
      Utilities.sleep(1000);
      const res = UrlFetchApp.fetch(url, { headers: { "User-Agent": "registro-juegos-personal/1.0" }, muteHttpExceptions: true, followRedirects: false });
      const codigo = res.getResponseCode();
      if (codigo === 404 || codigo === 301) continue;
      // Si Metacritic dice que no, se para; no se intenta esquivar.
      if (codigo !== 200) throw new Error(`Metacritic respondió ${codigo}; se seguirá en la próxima actualización`);
      hallado = leerFicha(res.getContentText(), j.title, j.releaseYear);
      if (hallado) break;
    }
    llamar("metacriticGuardar", { id: j.id, url: hallado?.url ?? null, nota: hallado?.nota ?? null });
    if (hallado) encontrados++;
  }
  return juegos.length ? `Metacritic: ${encontrados} de ${juegos.length}.` : "Metacritic al día.";
}

// Dice si había algo nuevo en Drive. «ahora» es el botón de la web: espera a la
// vuelta que esté en marcha y no respeta la pausa que sigue a un fallo.
function revisarDrive(ahora: boolean): "nuevo" | "igual" | "fallo" {
  const cerrojo = LockService.getScriptLock();
  if (!cerrojo.tryLock(ahora ? 40_000 : 0)) return "igual";
  try {
    const p = props();
    const g = p.getProperties();
    // Tras un fallo se espera cada vez más: 5, 15 y después 60 minutos.
    if (!ahora && Number(g.ESPERAR ?? 0) > Date.now()) return "igual";
    if (!g.CARPETA || !g.LLAVE) throw new Error("Falta ejecutar «instalar».");
    const carpeta = DriveApp.getFolderById(g.CARPETA);
    const [fb, fa, fc] = [BIBLIOTECA, ACTIVIDAD, CARATULAS].map((n) => fichero(carpeta, n));
    const firma = [fb, fa, fc].map((f) => (f ? `${f.getId()}@${f.getLastUpdated().getTime()}` : "-")).join("|");
    if (firma === g.FIRMA) return "igual";

    let importado = false;
    try {
      const biblioteca = leer(fb!, BIBLIOTECA, ficheroBiblioteca);
      const actividad = leer(fa!, ACTIVIDAD, ficheroActividad);
      const cambios = calcularCambios(llamar("playniteEstado", {}), biblioteca, actividad);
      llamar("playniteAplicar", cambios);
      importado = true;
      console.log(cambios.mensaje);
      console.log(ponerCaratulas(carpeta, new Map(biblioteca.juegos.flatMap((j) => (j.caratula ? [[j.id_playnite, j.caratula] as [string, string]] : [])))));
      p.setProperties({ FIRMA: firma, FALLOS: "0", ESPERAR: "0" });
      console.log(buscarMetacritic(5));
      return "nuevo";
    } catch (e) {
      const texto = `${importado ? "Playnite importado, pero faltan carátulas o notas: " : "No se ha importado nada. "}${causa(e)}`;
      console.error(texto);
      if (p.getProperty("FIRMA") !== firma) {
        const fallos = Number(g.FALLOS ?? 0) + 1;
        p.setProperties({ FALLOS: String(fallos), ESPERAR: String(Date.now() + ([0, 15][fallos - 1] ?? 60) * MINUTO) });
      }
      try { llamar("playniteFallo", { causa: texto.slice(0, 500) }); } catch { console.error("Tampoco se pudo avisar a la web."); }
      return "fallo";
    }
  } finally {
    cerrojo.releaseLock();
  }
}

export const revisar = (): void => { revisarDrive(false); };
// El botón. Esta dirección es pública pero solo sirve para mirar Drive ya: no
// recibe datos ni cuenta nada de lo que ha encontrado.
export function doPost(): GoogleAppsScript.Content.TextOutput {
  let estado: string;
  try { estado = revisarDrive(true); } catch (e) { console.error(causa(e)); estado = "fallo"; }
  return ContentService.createTextOutput(JSON.stringify({ estado })).setMimeType(ContentService.MimeType.JSON);
}

// Se ejecuta una vez a mano. Crea la llave aquí mismo y solo enseña su huella,
// que no sirve para entrar: hay que registrarla con «npm run llave -- google».
export function instalar(): void {
  const hora = fechaMadrid(new Date("2026-07-01T12:00:00Z"));
  if (!hora.includes("14:00")) throw new Error(`La hora de Madrid sale mal en este entorno: ${hora}`);
  const carpetas = DriveApp.getFoldersByName(CARPETA);
  const buenas: string[] = [];
  while (carpetas.hasNext()) { const c = carpetas.next(); if (!c.isTrashed() && fichero(c, BIBLIOTECA)) buenas.push(c.getId()); }
  if (buenas.length !== 1) throw new Error(`Esperaba una carpeta «${CARPETA}» con ${BIBLIOTECA} y hay ${buenas.length}.`);
  const p = props();
  const sha = (t: string) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t);
  if (!p.getProperty("LLAVE")) {
    p.setProperty("LLAVE", Utilities.base64EncodeWebSafe(sha([1, 2, 3, 4].map(() => Utilities.getUuid()).join("|"))).replace(/=+$/, ""));
  }
  p.setProperties({ CARPETA: buenas[0]!, FIRMA: "", FALLOS: "0", ESPERAR: "0" });
  for (const t of ScriptApp.getProjectTriggers()) if (t.getHandlerFunction() === "revisar") ScriptApp.deleteTrigger(t);
  ScriptApp.newTrigger("revisar").timeBased().everyMinutes(5).create();
  const huella = sha(p.getProperty("LLAVE")!).map((b) => (b & 255).toString(16).padStart(2, "0")).join("");
  console.log(`Instalado. Huella de la llave (no es secreta): ${huella}`);
}
