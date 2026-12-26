# Instalación

Se hace una vez, en el PC con Windows donde tienes Playnite. El instalador te va guiando.

## Antes de empezar

- **[Playnite](https://playnite.link)** con el complemento **GameActivity**, que es el que apunta cada partida. Juega al menos una con él puesto.
- **[Node.js](https://nodejs.org) 26** o posterior. Si Playnite estaba abierto al instalarlo, ciérralo del todo y vuelve a abrirlo.
- Una **cuenta gratuita de [Cloudflare](https://dash.cloudflare.com/sign-up)**, con el correo confirmado. No hace falta tarjeta: si algo te la pide, no es necesario.
- Solo para la vía de Google Drive: **[Google Drive para ordenadores](https://www.google.com/drive/download/)** con la sesión iniciada.

## Instalar

1. En la página del repositorio, pulsa **Code > Download ZIP** y descomprímelo en una carpeta fija y de ruta corta, por ejemplo `C:\registro-juegos`. No la muevas después: Playnite usa lo que hay dentro.
2. Abre **`INSTALAR.cmd`**. Si Windows muestra un aviso, pulsa «Más información» y «Ejecutar de todas formas».
3. Contesta a lo que pregunta. Si se corta, ábrelo otra vez y sigue donde estaba.

## Qué vía elegir

| | Directa | Con Google Drive |
|---|---|---|
| Cómo llega una partida | El PC la manda a la web al cerrar el juego | El PC la deja en Drive y Google la lleva a la web cada 5 minutos o al pulsar «Actualizar ahora» |
| Pasos a mano | Pocos | Más: hay que crear un programa en tu cuenta de Google; el instalador te lo da copiado |
| Copia en Drive | No | Sí, de la lista de juegos y las partidas. Lo que escribes en la web no está ahí |

Si dudas, la directa. Para cambiar más adelante, abre `INSTALAR.cmd` y elige la otra. Si dejas la de Drive, elimina también el activador del programa en [script.google.com](https://script.google.com).

## Comprobar

Juega un par de minutos, cierra el juego y espera un minuto. Abre la web, baja al final de la portada y pulsa **Actualizar ahora**: debe aparecer la partida. Si no, `%USERPROFILE%\.registro-juegos\importar.log` dice la causa.

En el móvil, **Añadir a pantalla de inicio** en el menú del navegador la deja como una aplicación.

## Si cambias de PC o lo formateas

Tus datos están en Cloudflare, no en el PC. Repite la instalación con la misma cuenta: encontrará tu web y conectará el PC nuevo sin cambiarla. Después quita la llave del PC antiguo con `npm run llave -- ver` y `npm run llave -- quitar <número>`.
