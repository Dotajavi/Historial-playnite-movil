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
async function reducir(file: File, ancho: number, alto: number): Promise<Blob> {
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
export async function subirImagen(tipo: "caratula" | "captura", juego: number, file: File, pie = ""): Promise<void> {
  const blob = tipo === "caratula" ? await reducir(file, 480, 720) : await reducir(file, 1920, 1920);
  const q = new URLSearchParams({ tipo, juego: String(juego), pie });
  await leer(await pedir(`/img?${q}`, { method: "POST", body: blob }));
}
