// Compila el programa de la vía de Google Drive en google/dist/Codigo.js.
import { build } from "esbuild";

await build({
  entryPoints: ["google/importar.ts"], outfile: "google/dist/Codigo.js", bundle: true, minify: true, charset: "utf8", target: "es2020", format: "iife", globalName: "Registro",
  // Apps Script solo ve las funciones sueltas.
  footer: { js: "function revisar(){Registro.revisar()} function doPost(){return Registro.doPost()} function instalar(){Registro.instalar()}" },
});
