import { leerImagen } from "../../server/acciones.ts";

export const onRequestGet: PagesFunction<{ DB: D1Database }, "clave"> = ({ params, env }) => leerImagen(env.DB, String(params.clave));
