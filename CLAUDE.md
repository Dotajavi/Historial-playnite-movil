# Registro de juegos de Playnite

Repositorio: Dotajavi/Historial-playnite-movil (antes registro-juegos).

## Objetivo

Que cualquiera pueda usarlo sin configurar nada: instala la extensión de Playnite, inicia sesión con Google y abre la app. Los datos van de Playnite a Google Drive y de ahí a la app. A la larga, sin Cloudflare.

La app aún no se lanza: se puede crear lo que haga falta para prepararla, pero no publicarla todavía.

## Cómo está

- `main`: la web actual (React y Cloudflare), sin los agentes de Javi.
- Rama `extension-playnite`, carpeta `extension-playnite`: extensión 0.1.0. Lee primero su [README](extension-playnite/README.md). Usa el permiso `drive.file` y el mismo formato de ficheros que ya lee la web. Pasa 41 pruebas con un Google simulado.
- Sin probar: Playnite real, cuenta de Google real y reducción de carátulas en Windows.

## Siguientes pasos

1. Guiar a Javi para crear el proyecto de Google Cloud y el `google.json`.
2. Probar la extensión en su Playnite.
3. Hacer que la web lea la carpeta nueva de Drive, «Registro de juegos». Ahora lee «playnite-actividad».
4. Pasar la búsqueda de notas de Metacritic a la extensión.
5. Hacer la app de Android con las mismas funciones que la web. Usará el mismo proyecto de Google Cloud. Por decidir: varios móviles y agentes.

## Cuidado

- No ejecutes `npm run publicar` desde este repositorio: cambiaría la web de Javi por la que no tiene agentes. Esa versión solo está en su PC.
- No quites los scripts actuales de Playnite: la web aún depende de ellos.
- `google.json` no se sube a GitHub ni se pega en el chat.
