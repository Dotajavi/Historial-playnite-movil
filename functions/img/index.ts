import type { Entorno, Quien } from "../../server/acceso.ts";
import { subirImagen } from "../../server/acciones.ts";

export const onRequestPost: PagesFunction<Entorno, string, { quien: Quien }> = async ({ request, env, data }) =>
  subirImagen(env.DB, new URL(request.url), await request.arrayBuffer(), data.quien);
