using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text;

namespace RegistroJuegos
{
    // Los nombres y el orden de los campos son los que ya lee la web: no se cambian.
    [DataContract]
    public class Juego
    {
        [DataMember(Name = "nombre", Order = 1)] public string Nombre;
        [DataMember(Name = "id_playnite", Order = 2)] public string Id;
        [DataMember(Name = "fuente", Order = 3)] public string Fuente;
        [DataMember(Name = "plataformas", Order = 4)] public List<string> Plataformas = new List<string>();
        [DataMember(Name = "instalado", Order = 5)] public bool Instalado;
        [DataMember(Name = "oculto", Order = 6)] public bool Oculto;
        [DataMember(Name = "favorito", Order = 7)] public bool Favorito;
        [DataMember(Name = "estado", Order = 8)] public string Estado;
        [DataMember(Name = "horas_jugadas", Order = 9)] public double Horas;
        [DataMember(Name = "veces_jugado", Order = 10)] public int Veces;
        [DataMember(Name = "ultima_vez", Order = 11)] public string UltimaVez;
        [DataMember(Name = "anadido", Order = 12)] public string Anadido;
        [DataMember(Name = "ano_lanzamiento", Order = 13)] public int? Ano;
        [DataMember(Name = "generos", Order = 14)] public List<string> Generos = new List<string>();
        [DataMember(Name = "caratula", Order = 15)] public string Caratula;
    }

    [DataContract]
    public class SesionReciente
    {
        [DataMember(Name = "fecha", Order = 1)] public string Fecha;
        [DataMember(Name = "minutos", Order = 2)] public double Minutos;
    }

    [DataContract]
    public class Actividad
    {
        [DataMember(Name = "nombre", Order = 1)] public string Nombre;
        [DataMember(Name = "id_playnite", Order = 2)] public string Id;
        [DataMember(Name = "horas_totales", Order = 3)] public double Horas;
        [DataMember(Name = "sesiones", Order = 4)] public int Sesiones;
        [DataMember(Name = "ultima_sesion", Order = 5)] public string Ultima;
        [DataMember(Name = "sesiones_recientes", Order = 6)] public List<SesionReciente> Recientes = new List<SesionReciente>();
    }

    [DataContract]
    public class Fichero<T>
    {
        [DataMember(Name = "generado_el", Order = 1)] public string Generado;
        [DataMember(Name = "juegos", Order = 2)] public List<T> Juegos;
    }

    // Una partida: la anota esta extensión o viene del complemento GameActivity.
    [DataContract]
    public class Partida
    {
        [DataMember(Name = "id", Order = 1)] public string Id;
        [DataMember(Name = "nombre", Order = 2)] public string Nombre;
        [DataMember(Name = "inicio", Order = 3)] public string InicioTexto;
        [DataMember(Name = "segundos", Order = 4)] public long Segundos;

        public DateTime Inicio
        {
            get { return Fechas.LeerUtc(InicioTexto); }
            set { InicioTexto = value.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture); }
        }
        public DateTime Fin { get { return Inicio.AddSeconds(Segundos); } }
    }

    public static class Fechas
    {
        // GameActivity escribe siete decimales y Z. Siempre es UTC.
        public static DateTime LeerUtc(string t)
        {
            return DateTime.ParseExact(t.Split('.')[0].TrimEnd('Z'), "yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);
        }
        public static string Local(DateTime utc, TimeZoneInfo zona)
        {
            return TimeZoneInfo.ConvertTime(new DateTimeOffset(utc), zona).ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture);
        }
        public static string Simple(DateTime? d)
        {
            return d == null ? null : d.Value.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture);
        }
    }

    public static class Json
    {
        public static byte[] Escribir<T>(T valor)
        {
            using (var m = new MemoryStream())
            {
                new DataContractJsonSerializer(typeof(T)).WriteObject(m, valor);
                return m.ToArray();
            }
        }
        public static T Leer<T>(byte[] datos)
        {
            // Algunos ficheros llevan BOM y el lector de .NET no lo admite.
            int salto = datos.Length >= 3 && datos[0] == 0xEF && datos[1] == 0xBB && datos[2] == 0xBF ? 3 : 0;
            using (var m = new MemoryStream(datos, salto, datos.Length - salto))
                return (T)new DataContractJsonSerializer(typeof(T)).ReadObject(m);
        }
        public static T Leer<T>(string texto) { return Leer<T>(Encoding.UTF8.GetBytes(texto)); }
        public static string Texto(string s) { return Encoding.UTF8.GetString(Escribir(s)); }
        public static string Huella(byte[] datos)
        {
            using (var sha = SHA256.Create()) return string.Concat(sha.ComputeHash(datos).Select(b => b.ToString("x2")));
        }
    }
}
