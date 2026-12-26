@echo off
chcp 65001 >nul
title Registro de juegos
cd /d "%~dp0"
if not exist package.json (
  echo Primero descomprime el ZIP en una carpeta y abre INSTALAR desde ella.
  goto fin
)
where node >nul 2>nul
if errorlevel 1 goto sinnode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 26 ? 0 : 1)"
if errorlevel 1 goto sinnode
echo Preparando el instalador. La primera vez tarda un par de minutos...
call npm ci --no-audit --no-fund --loglevel=error
if errorlevel 1 (
  echo No se ha podido preparar. Comprueba la conexión y vuelve a abrir INSTALAR.
  goto fin
)
node scripts\instalar.ts
goto fin
:sinnode
echo Falta Node.js 26 o posterior. Se abre su web: instálalo y vuelve a abrir INSTALAR.
echo Si Playnite está abierto, ciérralo del todo después de instalar Node.js.
start "" https://nodejs.org/es/download
:fin
echo.
pause
