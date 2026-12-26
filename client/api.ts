import type { Acciones } from "../server/acciones.ts";

type Entrada<K extends keyof Acciones> = Parameters<Acciones[K]["hacer"]>[1];
export type Respuesta<K extends keyof Acciones> = Awaited<ReturnType<Acciones[K]["hacer"]>>;

async function leer<T>(res: Response): Promise<T> {
  const cuerpo = (await res.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!res.ok || !cuerpo || cuerpo.data === undefined) throw new Error(cuerpo?.error ?? `la web respondió ${res.status}`);
  return cuerpo.data;
}
async function pedir(url: string, opciones: RequestInit): Promise<Response> {
  try {
    return await fetch(url, opciones);
  } catch {
    throw new Error("no hay conexión con la web");
  }
}

export const api = new Proxy({} as { [K in keyof Acciones]: (args: Entrada<K>) => Promise<Respuesta<K>> }, {
  get: (_, action: string) => async (args: unknown) =>
    leer(await pedir("/actions", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }),
    })),
});

// Reduce la imagen en el propio móvil antes de subirla: una foto de varios MB
// se queda en decenas de KB y las listas cargan al momento.
async function reducir(file: Blob, ancho: number, alto: number): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("ese archivo no es una imagen que se pueda abrir"); });
  const escala = Math.min(1, ancho / img.width, alto / img.height);
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(img.width * escala));
  lienzo.height = Math.max(1, Math.round(img.height * escala));
  lienzo.getContext("2d")!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/webp", 0.82));
  if (!blob) throw new Error("no se pudo preparar la imagen");
  return blob;
}
export const urlCaratula = (ruta: string) => `/caratula?${new URLSearchParams({ ruta })}`;
// Carátulas de Wikipedia, para elegir. Las pide el propio móvil: Wikipedia lo
// permite desde cualquier web y así no pasan por el servidor.
export interface Opcion { url: string; titulo: string }
export async function buscarCaratulas(titulo: string): Promise<Opcion[]> {
  const q = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", origin: "*", generator: "search", gsrsearch: `${titulo} video game`, gsrlimit: "20",
    prop: "pageimages", piprop: "thumbnail", pithumbsize: "500", pilimit: "20", pilicense: "any",
  });
  const res = await pedir(`https://en.wikipedia.org/w/api.php?${q}`, {});
  if (!res.ok) throw new Error(res.status === 429 ? "Wikipedia pide esperar un minuto antes de buscar otra vez" : `Wikipedia respondió ${res.status}`);
  type Pagina = { title: string; index: number; thumbnail?: { source: string; width: number; height: number } };
  const { query } = (await res.json()) as { query?: { pages: Pagina[] } };
  return (query?.pages ?? []).sort((a, b) => a.index - b.index)
    // Verticales o casi cuadradas: las apaisadas son logotipos o fotos.
    .flatMap((p) => (p.thumbnail && p.thumbnail.height >= p.thumbnail.width * 0.9 ? [{ url: p.thumbnail.source.split("?")[0]!, titulo: p.title }] : []));
}
export async function usarCaratula(juego: number, url: string): Promise<void> {
  const res = await pedir(url, {});
  if (!res.ok) throw new Error("no se pudo descargar esa imagen");
  await subirImagen("caratula", juego, await res.blob());
}
export async function caratulaMetacritic(juego: number, ruta: string): Promise<void> {
  const res = await pedir(urlCaratula(ruta), {});
  if (!res.ok) throw new Error("Metacritic no ha dado la carátula");
  await subirImagen("caratula", juego, await res.blob());
}
export async function subirImagen(tipo: "caratula" | "captura", juego: number, file: Blob, pie = ""): Promise<void> {
  const blob = tipo === "caratula" ? await reducir(file, 480, 720) : await reducir(file, 1920, 1920);
  const q = new URLSearchParams({ tipo, juego: String(juego), pie });
  await leer(await pedir(`/img?${q}`, { method: "POST", body: blob }));
}
