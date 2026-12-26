// Quién llama y qué puede hacer. Cada dispositivo y cada programa tiene su
// propia llave: 32 bytes al azar, imposibles de adivinar. Un dispositivo la
// recibe en una cookie al abrir un enlace de un solo uso; los programas la mandan en «Authorization: Bearer …».
export interface Quien { tipo: "dueno" | "pc"; nombre: string }
export interface Entorno { DB: D1Database; LOCAL?: string }

const PERMISOS: Record<Exclude<Quien["tipo"], "dueno">, { acciones: Set<string>; imagenes: Set<string> }> = {
  pc: {
    acciones: new Set(["playniteEstado", "playniteAplicar", "playniteFallo", "caratulasPendientes", "metacriticPendientes", "metacriticGuardar"]),
    imagenes: new Set(["playnite"]),
  },
};
export const puedeAccion = (q: Quien, accion: string) => q.tipo === "dueno" || PERMISOS[q.tipo].acciones.has(accion);
export const puedeImagen = (q: Quien, tipo: string) => q.tipo === "dueno" || PERMISOS[q.tipo].imagenes.has(tipo);

const COOKIE = "__Host-registro";
const FORMA = /^[A-Za-z0-9_-]{43}$/;
export function nuevaLlave(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function huella(llave: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(llave)));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
// 400 días es el máximo que admiten los navegadores; se renueva al abrir la web.
export const galleta = (llave: string) => `${COOKIE}=${llave}; Path=/; Max-Age=${400 * 24 * 60 * 60}; HttpOnly; Secure; SameSite=Lax`;
export const llaveDeCookie = (r: Request) => r.headers.get("cookie")?.match(/(?:^|;\s*)__Host-registro=([^;]*)/)?.[1] ?? null;

// Cada pantalla pide varias imágenes: una llave buena se recuerda un minuto,
// que es lo máximo que tarda en notarse una anulación.
const vistas = new Map<string, { quien: Quien; hasta: number }>();
export const olvidarVistas = () => vistas.clear();
async function buscar(db: D1Database, llave: string): Promise<Quien | null> {
  if (!FORMA.test(llave)) return null;
  const h = await huella(llave);
  const vista = vistas.get(h);
  if (vista && vista.hasta > Date.now()) return vista.quien;
  const quien = await db.prepare("SELECT tipo, nombre FROM llaves WHERE huella = ? AND anulada IS NULL AND tipo <> 'invitacion' AND (caduca IS NULL OR caduca > ?)")
    .bind(h, Date.now()).first<Quien>();
  if (quien) vistas.set(h, { quien, hasta: Date.now() + 60_000 }); else vistas.delete(h);
  return quien;
}

// null = no se deja pasar.
export async function identificar(request: Request, env: Entorno): Promise<Quien | null> {
  const { hostname } = new URL(request.url);
  // LOCAL solo existe en la configuración de este PC, no en la publicada.
  if (env.LOCAL === "1" && (hostname === "localhost" || hostname === "127.0.0.1")) return { tipo: "dueno", nombre: "" };
  const cabecera = request.headers.get("authorization");
  if (cabecera !== null) {
    const q = await buscar(env.DB, cabecera.match(/^Bearer (\S+)$/i)?.[1] ?? "");
    return q && q.tipo !== "dueno" ? q : null;
  }
  const q = await buscar(env.DB, llaveDeCookie(request) ?? "");
  return q?.tipo === "dueno" ? { tipo: "dueno", nombre: "" } : null;
}

// Cambia una invitación por la llave de un dispositivo. El UPDATE la gasta y la
// comprueba a la vez: dos intentos simultáneos no pueden usarla los dos.
export async function canjear(db: D1Database, invitacion: unknown): Promise<string | null> {
  if (typeof invitacion !== "string" || !FORMA.test(invitacion)) return null;
  const ahora = Date.now();
  const fila = await db.prepare(
    "UPDATE llaves SET usada = ?1 WHERE huella = ?2 AND tipo = 'invitacion' AND usada IS NULL AND anulada IS NULL AND caduca > ?1 RETURNING nombre",
  ).bind(ahora, await huella(invitacion)).first<{ nombre: string }>();
  if (!fila) return null;
  const llave = nuevaLlave();
  await db.prepare("INSERT INTO llaves (huella, tipo, nombre, creada) VALUES (?, 'dueno', ?, ?)").bind(await huella(llave), fila.nombre, ahora).run();
  return llave;
}
