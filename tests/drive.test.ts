import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { dejarEnDrive } from "../scripts/drive.ts";
import { ficheroActividad, ficheroBiblioteca } from "../server/playnite.ts";

test("deja en Drive solo lo que cambia, con las carátulas nuevas reducidas", async () => {
  const dir = mkdtempSync(join(tmpdir(), "registro-drive-"));
  try {
    const [drive, imagenes] = [join(dir, "drive"), join(dir, "imagenes")];
    const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
    mkdirSync(drive);
    for (const n of [1, 2]) {
      mkdirSync(join(imagenes, id(n)), { recursive: true });
      await sharp({ create: { width: 900, height: 1200, channels: 3, background: "red" } }).png().toFile(join(imagenes, id(n), "c.png"));
    }
    const bib = (...ns: number[]) => ficheroBiblioteca.parse({ generado_el: new Date().toISOString(), juegos: ns.map((n) => ({ nombre: `J${n}`, id_playnite: id(n), caratula: `${id(n)}\\c.png` })) });
    const act = ficheroActividad.parse({ generado_el: "x", juegos: [] });
    assert.match(await dejarEnDrive(drive, bib(1), act, imagenes), /partidas, juegos/);
    assert.ok(!existsSync(join(drive, "caratulas")), "la primera vez la web ya las tiene");
    const antes = statSync(join(drive, "playnite-juegos.json")).mtimeMs;
    assert.equal(await dejarEnDrive(drive, bib(1), act, imagenes), "Drive ya estaba al día.");
    assert.equal(statSync(join(drive, "playnite-juegos.json")).mtimeMs, antes);
    assert.match(await dejarEnDrive(drive, bib(1, 2), act, imagenes), /juegos, 1 carátulas/);
    assert.deepEqual(readdirSync(join(drive, "caratulas")), [`${id(2)}__c.png.jpg`]);
    const m = await sharp(readFileSync(join(drive, "caratulas", `${id(2)}__c.png.jpg`))).metadata();
    assert.deepEqual([m.format, m.width, m.height], ["jpeg", 480, 640]);
    await assert.rejects(dejarEnDrive(drive, bib(), act, imagenes), /vacía/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
