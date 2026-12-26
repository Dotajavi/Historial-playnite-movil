# Extensión de Playnite

Sube la biblioteca, las partidas y las carátulas a una carpeta «Registro de juegos» del Google Drive del usuario. Sustituye a los scripts que había que pegar a mano en Playnite.

**Para usarla:** abrir `RegistroDeJuegos.pext`, reiniciar Playnite e iniciar sesión con Google cuando lo pida.

- Sincroniza al abrir Playnite, al cerrar un juego y cuando cambia la biblioteca. También desde el menú: Extensiones > Registro de juegos > Sincronizar ahora.
- Anota las partidas ella misma. Si está instalado GameActivity, aprovecha además su historial.
- Usa el permiso `drive.file`: solo ve los ficheros que crea ella.
- El permiso de Google se guarda cifrado por Windows en el PC.

## Preparar Google (una vez, el desarrollador)

En https://console.cloud.google.com:

1. Crear un proyecto, «Registro de juegos», y activar **Google Drive API**.
2. En **Google Auth Platform**, configurar la app con público **Externo** y añadir el alcance `.../auth/drive.file`.
3. En **Público**, pulsar **Publicar aplicación**. Si se queda en «Prueba», Google caduca la sesión a los 7 días.
4. En **Clientes**, crear uno de tipo **App de escritorio** y descargar su JSON.
5. Guardarlo en esta carpeta con el nombre `google.json`. No se sube al repositorio (`.gitignore`), pero sí va dentro del `.pext`: Google no trata como secreta la clave de una app de escritorio.

La app del móvil y la web deben usar **este mismo proyecto** de Google para ver los ficheros.

## Compilar y probar

Hace falta .NET SDK 8 y Python 3.

    ./empaquetar.sh
    dotnet run --project pruebas -f net8.0

## Ficheros en Drive

Tienen el mismo formato que dejaba `exportar.py`: `playnite-juegos.json`, `playnite-actividad.json`, `caratulas.json` y la carpeta `caratulas` (JPEG de 480x720 como mucho).

## Límites conocidos

- Con dos PC en la misma cuenta, cada uno pisa los datos del otro.
- Las carátulas antiguas no se borran de Drive.
- No busca notas de Metacritic.
