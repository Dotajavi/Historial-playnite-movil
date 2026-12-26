// Da y quita accesos. Nunca escribe una llave en pantalla: el enlace para un
// dispositivo sale como código QR y las demás van a un fichero de este usuario.
//   npm run llave -- dispositivo "Móvil"   enlace de un solo uso, vale una hora
//   npm run llave -- pc                    llave para la importación de este PC
//   npm run llave -- ver
//   npm run llave -- quitar 3              anula la llave número 3
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import QR from "qrcode";
import { WEB } from "../ajustes.ts";
import { huella, nuevaLlave } from "../server/acceso.ts";

const CARPETA = join(homedir(), ".registro-juegos");
function sql(consulta: string): Record<string, unknown>[] {
  const donde = process.env.REGISTRO_LOCAL ? ["--local", "--persist-to", process.env.REGISTRO_LOCAL] : ["--remote", "--env", "production"];
  const salida = execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "registro-juegos", ...donde, "--json", "--command", consulta],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" } });
  return JSON.parse(salida.slice(salida.indexOf("[")))[0].results;
}
function guardar(fichero: string, texto: string): string {
  mkdirSync(CARPETA, { recursive: true });
  const ruta = join(CARPETA, fichero);
  writeFileSync(ruta, texto, { mode: 0o600 });
  return ruta;
}
async function crear(tipo: string, nombre: string, caduca: number | null): Promise<string> {
  if (!/^[\p{L}\p{N} ._-]{1,40}$/u.test(nombre)) throw new Error("El nombre solo puede llevar letras, números, espacios, puntos y guiones.");
  const llave = nuevaLlave();
  sql(`INSERT INTO llaves (huella, tipo, nombre, creada, caduca) VALUES ('${await huella(llave)}', '${tipo}', '${nombre}', ${Date.now()}, ${caduca ?? "NULL"})`);
  return llave;
}

const [orden, dato = ""] = process.argv.slice(2);
if (orden === "dispositivo") {
  const web = process.env.REGISTRO_URL ?? WEB;
  if (web.includes("CAMBIAME")) throw new Error("Falta poner la dirección de tu web en ajustes.ts.");
  const llave = await crear("invitacion", dato, Date.now() + 60 * 60 * 1000);
  const svg = await QR.toString(`${web}/entrar#${llave}`, { type: "svg", margin: 2 });
  const ruta = guardar("acceso.html", `<!doctype html><meta charset="utf-8"><title>Acceso: ${dato}</title>
<body style="font-family:system-ui;text-align:center;background:#fff;color:#111"><h1>Acceso para «${dato}»</h1>
<p>Escanéalo con la cámara. Sirve una sola vez y caduca en una hora.</p><div style="width:min(80vw,24rem);margin:auto">${svg}</div>`);
  console.log(`Código QR en ${ruta}`);
} else if (orden === "pc") {
  const fichero = "pc.llave";
  if (existsSync(join(CARPETA, fichero))) throw new Error(`Ya hay una llave en ${join(CARPETA, fichero)}. Anúlala y borra el fichero antes de crear otra.`);
  console.log(`Llave guardada en ${guardar(fichero, await crear("pc", "PC", null))}`);
} else if (orden === "ver") {
  console.table(sql("SELECT id, tipo, nombre, datetime(creada / 1000, 'unixepoch') creada, CASE WHEN anulada IS NOT NULL THEN 'anulada' WHEN usada IS NOT NULL THEN 'usada' WHEN caduca < unixepoch() * 1000 THEN 'caducada' ELSE 'activa' END estado FROM llaves ORDER BY id"));
} else if (orden === "quitar" && /^\d+$/.test(dato)) {
  const [fila] = sql(`UPDATE llaves SET anulada = ${Date.now()} WHERE id = ${dato} AND anulada IS NULL RETURNING tipo, nombre`);
  console.log(fila ? `Anulada: ${fila.tipo} «${fila.nombre}». Deja de valer en un minuto como mucho.` : "No hay ninguna llave activa con ese número.");
} else {
  console.error("Órdenes: dispositivo <nombre>, pc, ver, quitar <número>");
  process.exitCode = 1;
}
