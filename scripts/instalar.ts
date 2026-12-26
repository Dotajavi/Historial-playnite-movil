// Instalador (lo abre INSTALAR.cmd). Pregunta la vía, prepara Playnite, crea la
// web en tu cuenta de Cloudflare, sube los juegos y conecta el PC. Si se corta, se
// vuelve a abrir y sigue donde estaba. Nunca publica sobre una web que ya tenga juegos.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { CARPETA, ENSAYO, ENTORNO, WRANGLER } from "./comun.ts";
import { carpetaDrive } from "./drive.ts";

const NOMBRE = "registro-juegos";
const DRIVE = "drive", DIRECTA = "directa";
const consola = createInterface({ input: process.stdin, output: process.stdout });
const decir = (t = "") => console.log(t);
const titulo = (t: string) => decir(`\n=== ${t} ===\n`);
async function preguntar(texto: string, vale: (r: string) => boolean = () => true, ayuda = "No es una respuesta válida."): Promise<string> {
  for (;;) {
    const r = (await consola.question(`${texto} `)).trim();
    if (vale(r)) return r;
    decir(ayuda);
  }
}
const siNo = async (texto: string) => /^s/i.test(await preguntar(`${texto} (s/n)`, (r) => /^(s|si|sí|n|no)$/i.test(r), "Escribe s o n."));
const intro = (texto: string) => preguntar(`${texto} Pulsa Intro cuando esté.`);

function abrir(que: string) {
  if (!ENSAYO) spawnSync("powershell.exe", ["-NoProfile", "-Command", "Start-Process -FilePath $env:QUE"], { env: { ...process.env, QUE: que } });
}
function copiar(texto: string) {
  if (ENSAYO) return;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", "[Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"], { input: texto });
  if (r.status !== 0) throw new Error("No se ha podido copiar al portapapeles.");
}
// Cloudflare. Con la salida capturada no hace preguntas; si falla, se enseña la causa.
function cf(...args: string[]): string {
  const r = spawnSync(process.execPath, [WRANGLER, ...args], { encoding: "utf8", env: ENTORNO, maxBuffer: 1e8 });
  if (r.status !== 0) throw new Error(`Cloudflare no ha podido hacer «${args.slice(0, 3).join(" ")}»:\n${`${r.stdout}\n${r.stderr}`.trim().slice(-1500)}`);
  return r.stdout;
}
const json = <T,>(salida: string): T => JSON.parse(salida.slice(salida.search(/^[[{]/m)));
// Una orden del proyecto, viendo lo que va diciendo. Devuelve si ha ido bien.
const orden = (fichero: string, args: string[] = [], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [fichero, ...args], { stdio: ["ignore", "inherit", "inherit"], env: { ...ENTORNO, ...env } }).status === 0;
function exigir(bien: boolean, causa: string) { if (!bien) throw new Error(causa); }

function ajuste(nombre: "WEB" | "VIA"): string {
  return readFileSync("ajustes.ts", "utf8").match(new RegExp(`export const ${nombre}: .*= "([^"]*)";`))![1]!;
}
function ajustar(nombre: "WEB" | "VIA", valor: string) {
  const t = readFileSync("ajustes.ts", "utf8");
  writeFileSync("ajustes.ts", t.replace(new RegExp(`(export const ${nombre}: .*= )"[^"]*";`), (_, a: string) => `${a}"${valor}";`));
}

async function elegirVia(): Promise<string> {
  titulo("1 de 6. Cómo llegan tus partidas a la web");
  decir(`  1. Directa (la más sencilla). Al cerrar un juego, este PC manda la partida a la web.
  2. Con Google Drive. El PC deja los datos en tu Drive y un programa de tu cuenta de
     Google los lleva a la web cada 5 minutos, o al pulsar «Actualizar ahora». Tiene más
     pasos a mano. A cambio, Drive guarda una copia de la lista de juegos y las partidas.\n`);
  const via = (await preguntar("¿Cuál quieres, 1 o 2?", (r) => r === "1" || r === "2", "Escribe 1 o 2.")) === "2" ? DRIVE : DIRECTA;
  ajustar("VIA", via);
  return via;
}

async function prepararPlaynite() {
  titulo("2 de 6. Playnite");
  const playnite = join(process.env.APPDATA ?? "", "Playnite");
  while (!existsSync(join(playnite, "library"))) await intro("No encuentro Playnite instalado en este usuario. Instálalo (playnite.link) y ábrelo una vez.");
  while (!existsSync(join(playnite, "ExtensionsData/afbb1a0d-04a1-4d0c-9afa-c6e42ca855b4/GameActivity"))) {
    await intro("Falta el complemento GameActivity, que apunta cada partida. En Playnite: menú > Complementos > Explorar, instala «GameActivity», reinicia Playnite y juega un par de minutos a algo.");
  }
  const lista = join(CARPETA, "biblioteca.json");
  if (!existsSync(lista)) {
    const guion = resolve("pc/al-cerrar.ps1");
    // Windows puede bloquear los ficheros que vienen de un ZIP descargado.
    spawnSync("powershell.exe", ["-NoProfile", "-Command", "Unblock-File -LiteralPath $env:GUION"], { env: { ...process.env, GUION: guion } });
    const linea = `& '${guion.replaceAll("'", "''")}'`;
    copiar(linea);
    decir(`En Playnite, abre Ajustes > Scripts y pega esta línea, que ya está copiada, en DOS sitios:
  - el script que se ejecuta después de cerrar un juego
  - el script que se ejecuta al cerrar la aplicación\n\n  ${linea}\n
Guarda y cierra Playnite del todo (también junto al reloj). No muevas después esta carpeta.\n`);
    for (;;) {
      await intro("");
      if (existsSync(lista)) break;
      const fallo = join(CARPETA, "al-cerrar-error.log");
      decir(`Playnite todavía no ha dejado la lista de juegos. Revisa los dos scripts y vuelve a abrirlo y cerrarlo.${existsSync(fallo) ? ` La causa está en ${fallo}` : ""}`);
    }
  }
  decir("Playnite está listo.");
}

async function entrarEnCloudflare() {
  titulo("3 de 6. Cloudflare");
  type Sesion = { loggedIn?: boolean; accounts?: { id: string; name: string }[] };
  const sesion = (): Sesion => { try { return json<Sesion>(cf("whoami", "--json")); } catch { return {}; } };
  let s = sesion();
  while (!s.loggedIn) {
    decir("Hace falta una cuenta gratuita de Cloudflare con el correo confirmado: dash.cloudflare.com/sign-up\nNo pide tarjeta. Si algo te la pide, no es necesario: no la pongas.\n");
    await intro("Se abrirá el navegador para que des permiso.");
    spawnSync(process.execPath, [WRANGLER, "login"], { stdio: "inherit", env: ENTORNO });
    s = sesion();
  }
  const cuentas = s.accounts ?? [];
  if (cuentas.length > 1 && !process.env.CLOUDFLARE_ACCOUNT_ID) {
    cuentas.forEach((c, i) => decir(`  ${i + 1}. ${c.name}`));
    const n = await preguntar("¿En qué cuenta la pongo?", (r) => Number(r) >= 1 && Number(r) <= cuentas.length && /^\d+$/.test(r));
    process.env.CLOUDFLARE_ACCOUNT_ID = ENTORNO.CLOUDFLARE_ACCOUNT_ID = cuentas[Number(n) - 1]!.id;
  }
  decir("Cloudflare está conectado.");
}

const dominio = () => json<{ "Project Name": string; "Project Domains": string }[]>(cf("pages", "project", "list", "--json"))
  .find((p) => p["Project Name"] === NOMBRE)?.["Project Domains"].split(",").map((d) => d.trim()).find((d) => d.endsWith(".pages.dev"));
const base = () => json<{ uuid: string; name: string }[]>(cf("d1", "list", "--json")).find((b) => b.name === NOMBRE)?.uuid;
function apuntarBase(id: string) {
  const t = readFileSync("wrangler.toml", "utf8");
  writeFileSync("wrangler.toml", t.replace(/(\[\[env\.production\.d1_databases\]\][^[]*?database_id = )"[^"]*"/, (_, a: string) => `${a}"${id}"`));
}
function juegosPublicados(): number {
  try {
    return json<{ results: { n: number }[] }[]>(cf("d1", "execute", NOMBRE, "--remote", "--env", "production", "--json", "--command", "SELECT count(*) n FROM games"))[0]!.results[0]!.n;
  } catch (e) {
    if (/no such table/i.test(String(e))) return 0; // recién creada
    throw e;
  }
}
// Devuelve si la web ya estaba montada, con sus juegos.
async function crearWeb(): Promise<boolean> {
  titulo("4 de 6. Tu web");
  let web = dominio(), id = base();
  const mia = web !== undefined && ajuste("WEB") === `https://${web}`;
  if (id) apuntarBase(id);
  const llena = id !== undefined && juegosPublicados() > 0;
  if (web && !mia && !await siNo(llena
    ? `En tu cuenta ya hay un registro de juegos con datos (https://${web}). ¿Conecto este PC a esa web, sin cambiarla?`
    : `En tu cuenta ya hay un proyecto «${NOMBRE}» sin juegos. ¿Es de una instalación que se quedó a medias?`)) {
    throw new Error("No se ha tocado nada. Usa otra cuenta de Cloudflare o quita antes lo que haya allí.");
  }
  if (llena && !web) throw new Error(`En tu cuenta hay una base «${NOMBRE}» con juegos, pero no su web. No se toca nada.`);
  if (!web) { cf("pages", "project", "create", NOMBRE, "--production-branch", "main"); web = dominio(); }
  if (!id) { cf("d1", "create", NOMBRE); id = base(); }
  if (!web || !id) throw new Error("Cloudflare no enseña la web o la base recién creadas. Espera un minuto y vuelve a abrir INSTALAR.");
  apuntarBase(id);
  ajustar("WEB", `https://${web}`);
  decir(`Tu web: https://${web}`);
  if (llena) decir("Ya tiene tus juegos: no se cambia.");
  return llena;
}

const puertoLibre = () => new Promise<number>((si, no) => {
  const s = createServer().once("error", no).listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => si(port)); });
});
async function subirJuegos() {
  decir("\nPreparo tus juegos y sus carátulas en este PC. Puede tardar unos minutos.");
  exigir(orden("node_modules/vite/bin/vite.js", ["build", "--logLevel", "error"]), "No se ha podido compilar la web.");
  cf("d1", "migrations", "apply", NOMBRE, "--local");
  const puerto = await puertoLibre();
  const web = `http://127.0.0.1:${puerto}`;
  const servidor = spawn(process.execPath, [WRANGLER, "pages", "dev", "--ip", "127.0.0.1", "--port", String(puerto)], { stdio: "ignore", env: ENTORNO });
  try {
    const limite = Date.now() + 90_000;
    while (!await fetch(web).then((r) => r.ok, () => false)) {
      if (servidor.exitCode !== null || Date.now() > limite) throw new Error("La web de prueba de este PC no arranca. Vuelve a abrir INSTALAR.");
      await new Promise((r) => setTimeout(r, 500));
    }
    // Si algo se queda a medias (una carátula, Metacritic), se intenta otra vez.
    if (!orden("scripts/importar.ts", [], { REGISTRO_URL: web })) orden("scripts/importar.ts", [], { REGISTRO_URL: web });
  } finally {
    if (servidor.pid && servidor.exitCode === null) spawnSync("taskkill", ["/pid", String(servidor.pid), "/T", "/F"], { stdio: "ignore" });
  }
  decir("\nPublico la web y subo los juegos.");
  cf("d1", "migrations", "apply", NOMBRE, "--remote", "--env", "production");
  cf("pages", "deploy", "--branch", "main", "--commit-dirty=true");
  exigir(orden("scripts/subir-datos.ts"), "No se han podido subir los juegos. Vuelve a abrir INSTALAR para repetirlo.");
}

async function conectarDirecta() {
  if (!existsSync(join(CARPETA, "pc.llave"))) exigir(orden("scripts/llave.ts", ["pc"]), "No se ha podido crear la llave de este PC.");
  for (let i = 1; i <= 6; i++) {
    if (orden("scripts/importar.ts", ["--publicada"])) { decir("El PC ya manda las partidas a la web."); return; }
    decir("La web recién creada puede tardar un poco en responder. Lo intento otra vez…");
    await new Promise((r) => setTimeout(r, 15_000));
  }
  decir("El PC todavía no llega a la web. Se intentará solo cada vez que cierres un juego.");
}

async function conectarDrive(yaHabia: boolean) {
  for (;;) {
    try { decir(`Carpeta de Drive: ${carpetaDrive()}`); break; } catch (e) { decir((e as Error).message); await intro(""); }
  }
  exigir(orden("scripts/importar.ts", ["--publicada"]), "No se han podido dejar los datos en Drive.");
  if (yaHabia && await siNo("¿Tienes ya funcionando el programa de Google de la instalación anterior?")) { decir("Entonces no hay que hacer nada más en Google."); return; }

  exigir(orden("scripts/google.ts"), "No se ha podido preparar el programa de Google.");
  decir(`\nAhora, el programa de Google. Todo es en tu cuenta, la misma de Drive.\n
A. En la página que se abre, pulsa «Nuevo proyecto». Borra lo que haya en Código.gs y
   pega con Ctrl+V: el programa ya está copiado.`);
  copiar(readFileSync("google/dist/Codigo.js", "utf8"));
  abrir("https://script.google.com/home");
  await intro("\n");
  copiar(readFileSync("google/appsscript.json", "utf8"));
  decir(`\nB. En «Configuración del proyecto» (la rueda), marca «Mostrar el archivo de manifiesto
   appsscript.json en el editor». Vuelve al editor, abre appsscript.json, borra lo que
   haya y pega con Ctrl+V: también está copiado. Guarda con Ctrl+S.`);
  await intro("\n");
  decir(`\nC. Abre Código.gs, elige «instalar» arriba, junto a Depuración, y pulsa «Ejecutar».
   Google te pedirá permiso: solo lee tu Drive y habla con tu web. Como el programa es
   tuyo y no está revisado por Google, avisa: Configuración avanzada > Ir a…
   Si dice que no encuentra la carpeta, espera a que Drive termine de subir y repítelo.
   Al acabar enseña una huella de 64 letras y números.`);
  const huella = await preguntar("Pega aquí la huella:", (r) => /[0-9a-f]{64}/.test(r), "La huella son 64 letras y números seguidos.");
  exigir(orden("scripts/llave.ts", ["google", huella.match(/[0-9a-f]{64}/)![0]]), "No se ha podido registrar la llave de Google.");
  decir(`\nD. Pulsa «Implementar» > «Nueva implementación», elige «Aplicación web» en la rueda y
   ponla así: ejecutar como «Yo», acceso «Cualquier usuario». Pulsa «Implementar» y copia
   la dirección de la aplicación web, que acaba en /exec. Esa dirección solo sirve para
   pedir que se mire Drive: no enseña ni recibe datos.`);
  const url = await preguntar("Pega aquí la dirección:", (r) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(r), "Tiene que empezar por https://script.google.com/macros/s/ y acabar en /exec.");
  exigir(orden("scripts/llave.ts", ["boton", url]), "No se ha podido guardar la dirección.");
  if (ENSAYO) return;
  decir("Compruebo que Google llega a la web…");
  const estado = await fetch(url, { method: "POST", body: "{}", signal: AbortSignal.timeout(120_000) }).then((r) => r.json() as Promise<{ estado?: string }>).then((r) => r.estado, () => undefined);
  decir(estado === "nuevo" || estado === "igual" ? "Google ya lleva las partidas a la web."
    : "Google todavía no llega a la web. En script.google.com, «Ejecuciones» dice la causa; lo volverá a intentar solo cada 5 minutos.");
}

try {
  decir("REGISTRO DE JUEGOS: instalación\nPuedes cerrar esta ventana cuando quieras: al abrir INSTALAR otra vez sigue donde estaba.");
  const via = await elegirVia();
  await prepararPlaynite();
  await entrarEnCloudflare();
  const yaHabia = await crearWeb();
  if (!yaHabia) await subirJuegos();
  titulo("5 de 6. Conectar este PC");
  if (via === DRIVE) await conectarDrive(yaHabia); else await conectarDirecta();
  titulo("6 de 6. Tu móvil");
  if (await siNo("¿Creo un código QR para entrar desde el móvil?")) {
    exigir(orden("scripts/llave.ts", ["dispositivo", "Móvil"]), "No se ha podido crear el código.");
    abrir(join(CARPETA, "acceso.html"));
    decir("Escanéalo con la cámara y pulsa Entrar. Vale una vez y caduca en una hora.");
  }
  decir(`\nTerminado. Tu web: ${ajuste("WEB")}\nPara dar acceso a otro dispositivo, este PC incluido, abre INSTALAR otra vez.`);
} catch (e) {
  decir(`\nNo se ha podido terminar. ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
} finally { consola.close(); }
