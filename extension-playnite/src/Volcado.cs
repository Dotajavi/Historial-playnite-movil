using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace RegistroJuegos
{
    public class Resultado
    {
        public bool Cambios;
        public int Caratulas, CaratulasFallidas;
    }

    // Lleva los datos a Drive. No guarda nada en el PC sobre lo ya subido: lo mira
    // en Drive, así sigue bien aunque se reinstale o se borre algo allí.
    public class Volcado
    {
        public const string Biblioteca = "playnite-juegos.json", Actividades = "playnite-actividad.json", Vistas = "caratulas.json", Caratulas = "caratulas";
        const string TipoJson = "application/json";
        readonly Drive drive;
        readonly string nombreCarpeta;
        public Volcado(Drive drive, string nombreCarpeta) { this.drive = drive; this.nombreCarpeta = nombreCarpeta; }

        // «id\fichero.jpg» de Playnite se llama en Drive «id__fichero.jpg.jpg».
        public static string NombreEnDrive(string caratula) { return Regex.Replace(caratula, @"[\\/]", "__") + ".jpg"; }
        static bool EsLocal(string c) { return c != null && Regex.IsMatch(c, @"^[0-9a-fA-F-]{36}\\[^\\/:]+$"); }

        // reducir: devuelve el JPEG de una carátula, o null si no se puede leer.
        // null en lugar de la función: solo los datos, sin carátulas.
        public async Task<Resultado> Hacer(List<Juego> juegos, List<Actividad> actividad, DateTime ahoraUtc, TimeZoneInfo zona,
            Func<string, byte[]> reducir, Action<int, int> avance, CancellationToken fin)
        {
            var r = new Resultado();
            juegos = juegos.OrderBy(j => j.Nombre ?? "", StringComparer.OrdinalIgnoreCase).ThenBy(j => j.Id, StringComparer.Ordinal).ToList();
            var raiz = await drive.CarpetaCon("raiz", nombreCarpeta, null, fin).ConfigureAwait(false);
            var hay = await drive.Listar("'" + raiz + "' in parents", fin).ConfigureAwait(false);
            var generado = Fechas.Local(ahoraUtc, zona);
            r.Cambios |= await Guardar(raiz, hay, Actividades, actividad, generado, fin).ConfigureAwait(false);
            r.Cambios |= await Guardar(raiz, hay, Biblioteca, juegos, generado, fin).ConfigureAwait(false);
            if (reducir == null) return r;

            var puestas = juegos.Select(j => j.Caratula).Where(EsLocal).Distinct().OrderBy(c => c, StringComparer.Ordinal).ToList();
            var carpeta = await drive.CarpetaCon("caratulas", Caratulas, raiz, fin).ConfigureAwait(false);
            var subidas = new HashSet<string>((await drive.Listar("'" + carpeta + "' in parents", fin).ConfigureAwait(false)).Select(f => f.Nombre));
            var faltan = puestas.Where(c => !subidas.Contains(NombreEnDrive(c))).ToList();
            for (int i = 0; i < faltan.Count; i++)
            {
                fin.ThrowIfCancellationRequested();
                if (avance != null) avance(i, faltan.Count);
                var jpg = reducir(faltan[i]);
                if (jpg == null) { r.CaratulasFallidas++; continue; }
                await drive.Subir(null, carpeta, NombreEnDrive(faltan[i]), "image/jpeg", jpg, null, fin).ConfigureAwait(false);
                subidas.Add(NombreEnDrive(faltan[i]));
                r.Caratulas++;
            }
            // Al final: que cambie avisa de que las imágenes ya están.
            var vistas = Json.Escribir(puestas.Where(c => subidas.Contains(NombreEnDrive(c))).ToList());
            await SubirSiCambia(raiz, hay, Vistas, vistas, Json.Huella(vistas), fin).ConfigureAwait(false);
            r.Cambios |= r.Caratulas > 0;
            return r;
        }

        async Task<bool> Guardar<T>(string raiz, List<FicheroDrive> hay, string nombre, List<T> juegos, string generado, CancellationToken fin)
        {
            // Una lista vacía suele ser Playnite a medio cargar: no se pisa lo que había.
            if (juegos.Count == 0 && hay.Any(f => f.Nombre == nombre)) return false;
            return await SubirSiCambia(raiz, hay, nombre, Json.Escribir(new Fichero<T> { Generado = generado, Juegos = juegos }),
                Json.Huella(Json.Escribir(juegos)), fin).ConfigureAwait(false);
        }

        async Task<bool> SubirSiCambia(string raiz, List<FicheroDrive> hay, string nombre, byte[] datos, string huella, CancellationToken fin)
        {
            var f = hay.FirstOrDefault(x => x.Nombre == nombre);
            if (f != null && f.Huella == huella) return false;
            await drive.Subir(f == null ? null : f.Id, raiz, nombre, TipoJson, datos, huella, fin).ConfigureAwait(false);
            return true;
        }
    }
}
