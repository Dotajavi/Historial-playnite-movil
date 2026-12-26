import type { Entorno, Quien } from "../server/acceso.ts";
import { ejecutar } from "../server/acciones.ts";

export const onRequestPost: PagesFunction<Entorno, string, { quien: Quien }> = async ({ request, env, data }) => {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response("Se espera JSON", { status: 415 });
  const cuerpo = await request.json().catch(() => null);
  const res = await ejecutar(env.DB, cuerpo, data.quien);
  res.headers.set("cache-control", "no-store");
  return res;
};
