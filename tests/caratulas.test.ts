import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { ficheroBiblioteca } from "../server/playnite.ts";

test("manda la carátula puesta en Playnite; sin ese dato, la vertical más reciente", async () => {
  const base = mkdtempSync(join(tmpdir(), "caratulas-"));
  const id = "11111111-2222-3333-4444-555555555555";
  const dir = join(base, "Playnite/library/files", id);
  mkdirSync(dir, { recursive: true });
  const imagen = async (nombre: string, width: number, height: number, segundo: number) => {
    await sharp({ create: { width, height, channels: 3, background: "#38bdf8" } }).png().toFile(join(dir, nombre));
    utimesSync(join(dir, nombre), segundo, segundo);
  };
  await imagen("puesta-cuadrada.png", 500, 500, 1000);
  await imagen("vertical-vieja.png", 300, 400, 2000);
  await imagen("vertical-nueva.png", 300, 400, 3000);
  process.env.APPDATA = base;
  const { ponerCaratulas } = await import("../scripts/fichas.ts");
  let subida = "";
  const web = createServer((q, r) => { subida = new URL(q.url!, "http://x").searchParams.get("origen")!; q.resume(); r.end("{}"); });
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  const llamar = async <T,>() => ({ juegos: [{ id: 1, title: "A", origen: null, falta: 1, ids: id }] }) as T;
  const elegir = async (caratula: string | null) => {
    const { juegos } = ficheroBiblioteca.parse({ generado_el: "", juegos: [{ nombre: "A", id_playnite: id, caratula }] });
    await ponerCaratulas(`http://127.0.0.1:${(web.address() as AddressInfo).port}`, llamar, new Map(juegos.flatMap((j) => (j.caratula ? [[j.id_playnite, j.caratula] as const] : []))));
    return subida.split(/[\\/]/).at(-1);
  };
  try {
    assert.equal(await elegir(`${id}\\puesta-cuadrada.png`), "puesta-cuadrada.png");
    assert.equal(await elegir(null), "vertical-nueva.png");
    assert.equal(await elegir(`https://ejemplo.com/${"x".repeat(400)}.jpg`), "vertical-nueva.png");
    assert.equal(await elegir("..\\..\\secreto.png"), "vertical-nueva.png");
  } finally {
    web.closeAllConnections();
    web.close();
    rmSync(base, { recursive: true, force: true });
  }
});
