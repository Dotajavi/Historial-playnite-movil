namespace RegistroJuegos
{
    // Español si Playnite está en español; si no, inglés.
    public class Textos
    {
        public string Nombre = "Registro de juegos", SincronizarAhora = "Sincronizar ahora", Ajustes = "Ajustes",
            Entrar = "Iniciar sesión con Google", Salir = "Cerrar sesión", Cancelar = "Cancelar",
            Explicacion = "Guarda tu biblioteca, tus partidas y tus carátulas en una carpeta de tu Google Drive. Se actualiza sola al cerrar un juego. Solo puede ver los ficheros que crea ella misma, no el resto de tu Drive.",
            SinConfigurar = "A esta copia le falta el fichero google.json. Descarga la extensión desde su página de GitHub.",
            SinSesion = "No has iniciado sesión.", Conectado = "Sesión iniciada.",
            Caducada = "Registro de juegos: hay que volver a iniciar sesión con Google.",
            AvisoSesion = "Registro de juegos: inicia sesión con Google para empezar.",
            EnNavegador = "Termina de iniciar sesión en el navegador…",
            Subiendo = "Subiendo datos…", SubiendoCaratulas = "Subiendo carátulas: {0} de {1}. Puedes seguir usando Playnite.",
            Subido = "Datos subidos a las {0}.", AlDia = "Todo al día. Última comprobación: {0}.", SinLeer = "Carátulas que no se han podido leer: {0}.",
            Fallo = "No se han podido subir los datos. {0} Se volverá a intentar solo.", SinConexion = "Comprueba la conexión.",
            FalloSesion = "No se ha podido iniciar sesión. {0}",
            PaginaBien = "Listo. Ya puedes cerrar esta pestaña y volver a Playnite.", PaginaMal = "No se ha dado el permiso. Vuelve a Playnite para intentarlo otra vez.";

        public static Textos Para(string idioma)
        {
            if (idioma != null && idioma.StartsWith("es")) return new Textos();
            return new Textos
            {
                SincronizarAhora = "Sync now", Ajustes = "Settings", Entrar = "Sign in with Google", Salir = "Sign out", Cancelar = "Cancel",
                Explicacion = "Saves your library, play sessions and covers to a folder in your Google Drive. It updates by itself when you close a game. It can only see the files it creates, not the rest of your Drive.",
                SinConfigurar = "This copy is missing the google.json file. Download the extension from its GitHub page.",
                SinSesion = "You are not signed in.", Conectado = "Signed in.",
                Caducada = "Registro de juegos: you need to sign in with Google again.", AvisoSesion = "Registro de juegos: sign in with Google to get started.",
                EnNavegador = "Finish signing in in your browser…", Subiendo = "Uploading data…",
                SubiendoCaratulas = "Uploading covers: {0} of {1}. You can keep using Playnite.",
                Subido = "Data uploaded at {0}.", AlDia = "Up to date. Last checked: {0}.", SinLeer = "Covers that could not be read: {0}.",
                Fallo = "The data could not be uploaded. {0} It will retry by itself.", SinConexion = "Check your connection.",
                FalloSesion = "Could not sign in. {0}",
                PaginaBien = "Done. You can close this tab and go back to Playnite.", PaginaMal = "Permission was not granted. Go back to Playnite to try again.",
            };
        }
    }
}
