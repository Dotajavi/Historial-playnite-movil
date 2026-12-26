import { homedir } from "node:os";
import { join } from "node:path";

// Llaves, lista de juegos y registro de envíos: fuera del proyecto.
export const CARPETA = join(homedir(), ".registro-juegos");
// Solo para probar el instalador: una carpeta con un Cloudflare de mentira
// (wrangler.mjs) y otra que hace de Drive. No abre ventanas ni usa cuentas.
export const ENSAYO = process.env.REGISTRO_ENSAYO;
export const WRANGLER = ENSAYO ? join(ENSAYO, "wrangler.mjs") : "node_modules/wrangler/bin/wrangler.js";
export const ENTORNO: NodeJS.ProcessEnv = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" };
