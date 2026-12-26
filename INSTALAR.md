# Instalación

Se hace una vez, en el PC con Windows donde tienes Playnite.

## 1. Lo que necesitas

- **Playnite** con el complemento **GameActivity** (es el que apunta cada partida). Juega al menos una con él puesto.
- **[Node.js](https://nodejs.org) 26** o posterior y **[Git](https://git-scm.com)**. Si Playnite estaba abierto al instalar Node, ciérralo del todo y vuelve a abrirlo.
- Una **cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up)**, con el correo verificado. No hace falta tarjeta: si algo te la pide, no es necesario.

## 2. Descargar el proyecto

Tiene que estar en una carpeta de ruta corta. En PowerShell, con la dirección de este repositorio:

```powershell
git clone DIRECCIÓN-DEL-REPOSITORIO C:\registro-juegos
cd C:\registro-juegos
npm install
```

## 3. Conectar Playnite

En los ajustes de Playnite, apartado **Scripts**, pega esta línea en dos sitios: el script que se ejecuta **después de cerrar un juego** y el que se ejecuta **al cerrar la aplicación**.

```powershell
& 'C:\registro-juegos\pc\al-cerrar.ps1'
```

Guarda y **cierra Playnite del todo** una vez. Debe aparecer el fichero `biblioteca.json` en `%USERPROFILE%\.registro-juegos`. Es normal que `importar.log` diga que falta la dirección de la web: aún no la hay.

## 4. Verla en tu PC

```powershell
npm run web
```

Déjala abierta y, en **otra ventana** de PowerShell:

```powershell
cd C:\registro-juegos
npm run importar
```

Abre http://localhost:8788: ahí están tus juegos. La primera vez tarda unos minutos por las carátulas. Después cierra la primera ventana.

## 5. Crear la web en Cloudflare

```powershell
npx wrangler login
npx wrangler pages project create registro-juegos --production-branch main
npx wrangler d1 create registro-juegos
```

- La primera orden abre el navegador para que autorices.
- La segunda enseña la **dirección de tu web**, que acaba en `.pages.dev`. Ponla en [`ajustes.ts`](ajustes.ts) en lugar de `https://CAMBIAME.pages.dev`, sin barra al final.
- La tercera enseña un `database_id`. Ponlo en [`wrangler.toml`](wrangler.toml) en lugar de `CAMBIAME`. Si pregunta si quieres que lo añada por ti, di que no.

## 6. Publicar y subir tus juegos

```powershell
npm run publicar
npm run subir-datos
npm run llave -- pc
```

`subir-datos` se usa solo esta vez, con la web recién creada. Si se corta, repítelo. La última orden crea la llave con la que tu PC mandará las partidas y la guarda en `%USERPROFILE%\.registro-juegos\pc.llave`. No la compartas.

## 7. Entrar desde el móvil

```powershell
npm run llave -- dispositivo "Móvil"
start $env:USERPROFILE\.registro-juegos\acceso.html
```

Escanea el código con la cámara y pulsa **Entrar**. Vale una vez y caduca en una hora. En el menú del navegador, **Añadir a pantalla de inicio** la deja como una aplicación. Repite el paso para cada dispositivo, también para el navegador del PC.

## 8. Comprobar

Juega un par de minutos, cierra el juego y espera un minuto. Abre la web, baja al final de la portada y pulsa **Actualizar ahora**: debe aparecer la partida. Si no, mira `%USERPROFILE%\.registro-juegos\importar.log`, que dice la causa.

## Si formateas el PC

Tus datos están en Cloudflare, no en el PC. Repite los pasos 1, 2 y 3, `npx wrangler login`, vuelve a poner los dos valores del paso 5 (están en tu panel de Cloudflare) y crea otra llave con `npm run llave -- pc`. Quita la antigua con `npm run llave -- ver` y `npm run llave -- quitar <número>`. **No** repitas `subir-datos`.
