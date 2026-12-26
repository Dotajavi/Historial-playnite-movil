import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { leerActividad, leerBiblioteca } from "../scripts/leer-playnite.ts";

test("lee las partidas de GameActivity y explica lo que falta", () => {
  const dir = mkdtempSync(join(tmpdir(), "registro-prueba-"));
  try {
    const ahora = Date.parse("2026-07-10T12:00:00Z");
    const poner = (f: string, t: unknown) => writeFileSync(join(dir, f), `\uFEFF${typeof t === "string" ? t : JSON.stringify(t)}`);
    poner("a.json", { Name: "Uno", Id: "id-1", Items: [
      { DateSession: "2026-07-09T20:00:00.1234567Z", ElapsedSeconds: 150 }, { DateSession: "2026-07-10T08:00:00Z", ElapsedSeconds: 60 },
      { DateSession: "2026-07-10T09:00:00Z", ElapsedSeconds: 0 }, { DateSession: "2026-01-01T00:00:00Z", ElapsedSeconds: 600 }] });
    poner("b.json", { Name: "Sin partidas", Items: [] });
    assert.deepEqual(leerActividad(dir, ahora).juegos, [{ nombre: "Uno", id_playnite: "id-1", sesiones_recientes: [
      { fecha: "2026-07-10T08:00:00.000Z", minutos: 1 }, { fecha: "2026-07-09T20:00:00.000Z", minutos: 2.5 }] }]);
    poner("c.json", '{"Name":"A med');
    assert.throws(() => leerActividad(dir, ahora), "a medio escribir");
    assert.throws(() => leerActividad(join(dir, "no")), /GameActivity/);
    assert.throws(() => leerBiblioteca(join(dir, "no.json")), /scripts de Playnite/);
    assert.throws(() => leerBiblioteca(join(dir, "c.json")), /No se puede leer/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
