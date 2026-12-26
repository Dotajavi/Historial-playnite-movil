import { galleta, identificar, llaveDeCookie, type Entorno, type Quien } from "../server/acceso.ts";

// Lo único que se ve sin llave: la página para usar un enlace de acceso y lo
// que pide el móvil para instalar la web (nombre e icono).
const PUBLICO = new Set(["/entrar", "/manifest.webmanifest", "/icono.svg"]);

function cerrar(r: Response): Response {
  const res = new Response(r.body, r);
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("x-frame-options", "DENY");
  res.headers.set("referrer-policy", "same-origin");
  res.headers.set("x-robots-tag", "noindex");
  return res;
}
export const onRequest: PagesFunction<Entorno, string, { quien: Quien }> = async ({ request, env, data, next }) => {
  const url = new URL(request.url);
  // Otra página abierta en el navegador no puede escribir en esta.
  const origen = request.headers.get("origin");
  if (request.method !== "GET" && request.method !== "HEAD" && origen !== null && origen !== url.origin) {
    return cerrar(new Response("Origen no permitido", { status: 403 }));
  }
  if (PUBLICO.has(url.pathname)) return cerrar(await next());
  const quien = await identificar(request, env);
  if (!quien) {
    const error = "Web privada: este dispositivo no tiene acceso.";
    return cerrar(url.pathname === "/actions" || url.pathname === "/img"
      ? Response.json({ error }, { status: 403, headers: { "cache-control": "no-store" } })
      : new Response(error, { status: 403, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } }));
  }
  data.quien = quien;
  const res = cerrar(await next());
  const llave = llaveDeCookie(request);
  if (url.pathname === "/" && llave && quien.tipo === "dueno" && env.LOCAL !== "1") res.headers.append("set-cookie", galleta(llave));
  return res;
};
