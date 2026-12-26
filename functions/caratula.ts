import type { Entorno, Quien } from "../server/acceso.ts";
import { pedirCaratula } from "../server/metacritic.ts";

// Carátula de una ficha de Metacritic, para verla y reducirla en el móvil.
export const onRequestGet: PagesFunction<Entorno, string, { quien: Quien }> = async ({ request, data }) => {
  if (data.quien.tipo !== "dueno") return new Response("Sin permiso", { status: 403 });
  return pedirCaratula(new URL(request.url).searchParams.get("ruta"));
};
