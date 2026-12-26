// Lo que comparten el servidor, la interfaz y el script del PC.
export const STATUSES = ["jugando", "pausado", "jugado", "demos", "completado", "cien", "abandonado", "sin_fin", "biblioteca"] as const;
export type GameStatus = (typeof STATUSES)[number];

// Sin acentos ni mayúsculas: «pokemon» encuentra «Pokémon».
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe")
    .replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d");
}
// Para ordenar, la puntuación inicial no manda: «[REDACTED]» va con la R.
export function claveOrden(titulo: string): string {
  return normalizar(titulo).replace(/^[^\p{L}\p{N}]+/u, "") || normalizar(titulo);
}
export function claveMeta(plataforma: string, generos: string): string {
  return normalizar(`${plataforma} ${generos}`);
}

const madrid = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
// Instante -> «YYYY-MM-DDTHH:mm:ss» en hora de Madrid.
export function fechaMadrid(instante: Date): string {
  const p: Record<string, string> = {};
  for (const parte of madrid.formatToParts(instante)) p[parte.type] = parte.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}
