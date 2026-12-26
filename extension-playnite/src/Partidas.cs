using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Text;

namespace RegistroJuegos
{
    // Las partidas que anota la extensión, una por línea. Así un corte a media
    // escritura solo puede estropear la última.
    public class DiarioPartidas
    {
        readonly string ruta;
        readonly object cerrojo = new object();
        public DiarioPartidas(string ruta) { this.ruta = ruta; }

        public void Anotar(Partida p)
        {
            lock (cerrojo) File.AppendAllText(ruta, Encoding.UTF8.GetString(Json.Escribir(p)) + "\n");
        }

        public List<Partida> Leer()
        {
            var r = new List<Partida>();
            lock (cerrojo)
            {
                if (!File.Exists(ruta)) return r;
                foreach (var linea in File.ReadAllLines(ruta))
                {
                    if (linea.Trim().Length == 0) continue;
                    try
                    {
                        var p = Json.Leer<Partida>(linea);
                        if (p.Inicio > DateTime.MinValue && p.Segundos > 0) r.Add(p);
                    }
                    catch (Exception) { /* línea a medias */ }
                }
            }
            return r;
        }
    }

    // Si el usuario ya tenía el complemento GameActivity, se aprovecha su historial.
    public static class GameActivity
    {
        [DataContract] class Ficha
        {
            [DataMember(Name = "Id")] public string Id = null;
            [DataMember(Name = "Name")] public string Nombre = null;
            [DataMember(Name = "Items")] public List<Item> Items = null;
        }
        [DataContract] class Item
        {
            [DataMember(Name = "DateSession")] public string Fecha = null;
            [DataMember(Name = "ElapsedSeconds")] public long? Segundos = null;
        }

        // Un fichero a medio escribir lanza error y se reintenta: nunca se omite un juego en silencio.
        public static List<Partida> Leer(string carpeta)
        {
            var r = new List<Partida>();
            if (!Directory.Exists(carpeta)) return r;
            foreach (var f in Directory.GetFiles(carpeta, "*.json").OrderBy(x => x, StringComparer.Ordinal))
            {
                var d = Json.Leer<Ficha>(File.ReadAllBytes(f));
                var id = string.IsNullOrEmpty(d.Id) ? Path.GetFileNameWithoutExtension(f) : d.Id;
                foreach (var i in d.Items ?? new List<Item>())
                    if (i.Fecha != null && (i.Segundos ?? 0) > 0)
                        r.Add(new Partida { Id = id, Nombre = d.Nombre, Inicio = Fechas.LeerUtc(i.Fecha), Segundos = i.Segundos.Value });
            }
            return r;
        }
    }

    public static class Resumen
    {
        const int DiasRecientes = 90;

        // La misma partida puede estar en los dos sitios con unos segundos de diferencia.
        // Manda la propia, para que su fecha no cambie de una subida a otra.
        public static List<Partida> Juntar(IEnumerable<Partida> propias, IEnumerable<Partida> ajenas)
        {
            var r = propias.ToList();
            var porJuego = r.ToLookup(p => p.Id, StringComparer.OrdinalIgnoreCase);
            r.AddRange(ajenas.Where(a => !porJuego[a.Id].Any(p => Coinciden(p, a))));
            return r;
        }
        static bool Coinciden(Partida a, Partida b)
        {
            var comun = (Menor(a.Fin, b.Fin) - Mayor(a.Inicio, b.Inicio)).TotalSeconds;
            return comun > 0 && comun >= Math.Min(a.Segundos, b.Segundos) / 2.0
                || Math.Abs((a.Inicio - b.Inicio).TotalSeconds) <= 30;
        }
        static DateTime Menor(DateTime a, DateTime b) { return a < b ? a : b; }
        static DateTime Mayor(DateTime a, DateTime b) { return a > b ? a : b; }

        public static List<Actividad> Hacer(IEnumerable<Partida> partidas, DateTime ahoraUtc, TimeZoneInfo zona)
        {
            var limite = ahoraUtc.AddDays(-DiasRecientes);
            return partidas.GroupBy(p => p.Id, StringComparer.OrdinalIgnoreCase)
                .Select(g => g.OrderByDescending(p => p.Inicio).ToList())
                .OrderByDescending(s => s[0].Inicio).ThenBy(s => s[0].Id, StringComparer.Ordinal)
                .Select(s => new Actividad
                {
                    Nombre = s[0].Nombre ?? s[0].Id,
                    Id = s[0].Id,
                    Horas = Math.Round(s.Sum(p => p.Segundos) / 3600.0, 2),
                    Sesiones = s.Count,
                    Ultima = Fechas.Local(s[0].Inicio, zona),
                    Recientes = s.Where(p => p.Inicio >= limite)
                        .Select(p => new SesionReciente { Fecha = Fechas.Local(p.Inicio, zona), Minutos = Math.Round(p.Segundos / 60.0, 1) }).ToList(),
                }).ToList();
        }
    }
}
