import assert from "node:assert/strict";
import { test } from "node:test";
import { ejecutar } from "../server/acciones.ts";
import { crearD1 } from "./d1.ts";

test("el botón avisa a Google y explica si no responde", async () => {
  const { db, sqlite } = crearD1();
  const original = globalThis.fetch;
  const pulsar = async (tipo: "dueno" | "pc" = "dueno") => {
    const r = await ejecutar(db, { action: "actualizarAhora", args: {} }, { tipo, nombre: "" });
    return { codigo: r.status, ...(await r.json() as { data?: { estado: string }; error?: string }) };
  };
  try {
    assert.equal((await pulsar()).data?.estado, "sin_configurar");
    sqlite.exec("UPDATE playnite_state SET aviso_url = 'https://script.google.com/macros/s/x/exec'");
    globalThis.fetch = async () => Response.json({ estado: "igual" });
    assert.equal((await pulsar()).data?.estado, "igual");
    assert.equal((await pulsar("pc")).codigo, 403);
    for (const mala of [() => new Response("<html>"), () => new Response("", { status: 500 }), () => { throw new Error("red"); }]) {
      globalThis.fetch = async () => mala();
      assert.match((await pulsar()).error ?? "", /Google no ha respondido/);
    }
  } finally { globalThis.fetch = original; }
});
