#!/bin/sh
# Compila y crea dist/RegistroDeJuegos.pext. Funciona en Linux y en Windows (Git Bash) con .NET SDK 8.
set -e
cd "$(dirname "$0")"
rm -rf dist
dotnet build src -c Release -o dist/ext --nologo -v q
if [ -f google.json ]; then cp google.json dist/ext/; else echo "AVISO: sin google.json no se podrá iniciar sesión." >&2; fi
rm -f dist/ext/*.pdb dist/ext/*.deps.json
python3 - <<'P'
import os, zipfile
with zipfile.ZipFile("dist/RegistroDeJuegos.pext", "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir("dist/ext")): z.write("dist/ext/" + f, f)
    print("dist/RegistroDeJuegos.pext:", ", ".join(z.namelist()))
P
