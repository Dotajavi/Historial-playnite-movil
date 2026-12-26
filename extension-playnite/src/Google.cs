using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Runtime.Serialization;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace RegistroJuegos
{
    [DataContract]
    public class ClienteGoogle
    {
        [DataMember(Name = "client_id")] public string Id;
        [DataMember(Name = "client_secret")] public string Secreto;
        [DataContract] class Descargado { [DataMember(Name = "installed")] public ClienteGoogle Instalado = null; }

        // Es el JSON que se descarga de Google Cloud, sin tocar.
        // En una aplicación de escritorio Google no considera secreto este valor.
        public static ClienteGoogle Cargar(string ruta)
        {
            if (!File.Exists(ruta)) return null;
            var c = Json.Leer<Descargado>(File.ReadAllBytes(ruta)).Instalado;
            return c == null || string.IsNullOrWhiteSpace(c.Id) ? null : c;
        }
    }

    public interface IAlmacenPermiso
    {
        string Leer();
        void Guardar(string permiso);
        void Borrar();
    }

    // Hay que volver a iniciar sesión: reintentar no sirve.
    public class SinSesionException : Exception { public SinSesionException(string m) : base(m) { } }
    public class DriveException : Exception
    {
        public readonly int Codigo;
        public DriveException(int codigo, string m) : base(m) { Codigo = codigo; }
    }

    public class Direcciones
    {
        public string Autorizar = "https://accounts.google.com/o/oauth2/v2/auth";
        public string Permiso = "https://oauth2.googleapis.com/token";
        public string Revocar = "https://oauth2.googleapis.com/revoke";
        public string Api = "https://www.googleapis.com";
    }

    public class SesionGoogle
    {
        // Solo los ficheros que crea esta aplicación: no puede ver el resto del Drive.
        public const string Alcance = "https://www.googleapis.com/auth/drive.file";

        [DataContract] class Respuesta
        {
            [DataMember(Name = "access_token")] public string Acceso = null;
            [DataMember(Name = "refresh_token")] public string Renovacion = null;
            [DataMember(Name = "expires_in")] public int Segundos = 0;
            [DataMember(Name = "scope")] public string Alcances = null;
            [DataMember(Name = "error")] public string Error = null;
        }

        readonly HttpClient http;
        readonly ClienteGoogle cliente;
        readonly IAlmacenPermiso almacen;
        readonly Direcciones dir;
        string acceso;
        DateTime caduca;

        public SesionGoogle(HttpClient http, ClienteGoogle cliente, IAlmacenPermiso almacen, Direcciones dir)
        {
            this.http = http; this.cliente = cliente; this.almacen = almacen; this.dir = dir;
        }

        public bool Iniciada { get { return almacen.Leer() != null; } }

        static string Aleatorio()
        {
            var b = new byte[32];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return Base64Url(b);
        }
        static string Base64Url(byte[] b) { return Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }

        // Abre el navegador y espera la vuelta en un puerto local que solo atiende a este PC.
        public async Task Iniciar(Action<string> abrirNavegador, string paginaBien, string paginaMal, CancellationToken fin)
        {
            var oyente = new TcpListener(IPAddress.Loopback, 0);
            oyente.Start();
            try
            {
                var vuelta = "http://127.0.0.1:" + ((IPEndPoint)oyente.LocalEndpoint).Port + "/";
                string verificador = Aleatorio(), estado = Aleatorio(), reto;
                using (var sha = SHA256.Create()) reto = Base64Url(sha.ComputeHash(Encoding.ASCII.GetBytes(verificador)));
                abrirNavegador(dir.Autorizar + "?" + Formulario(new Dictionary<string, string> {
                    { "client_id", cliente.Id }, { "redirect_uri", vuelta }, { "response_type", "code" }, { "scope", Alcance },
                    { "code_challenge", reto }, { "code_challenge_method", "S256" }, { "state", estado },
                    { "access_type", "offline" }, { "prompt", "consent" } }));

                string codigo = null;
                using (fin.Register(oyente.Stop))
                    while (codigo == null)
                    {
                        TcpClient c;
                        try { c = await oyente.AcceptTcpClientAsync().ConfigureAwait(false); }
                        catch (Exception) when (fin.IsCancellationRequested) { throw new OperationCanceledException(fin); }
                        using (c) codigo = await Atender(c, estado, paginaBien, paginaMal).ConfigureAwait(false);
                    }

                var r = await Pedir(new Dictionary<string, string> {
                    { "grant_type", "authorization_code" }, { "code", codigo }, { "redirect_uri", vuelta }, { "code_verifier", verificador } }, fin).ConfigureAwait(false);
                if (r.Renovacion == null) throw new SinSesionException("Google no ha dado un permiso duradero.");
                // La casilla de Drive se puede dejar sin marcar en la pantalla de Google.
                if (!(r.Alcances ?? "").Split(' ').Contains(Alcance)) throw new SinSesionException("Falta marcar el permiso de Google Drive.");
                almacen.Guardar(r.Renovacion);
                Usar(r);
            }
            finally { oyente.Stop(); }
        }

        // Devuelve el código, o null si la petición no era la vuelta de Google (el icono, por ejemplo).
        static async Task<string> Atender(TcpClient c, string estado, string bien, string mal)
        {
            c.ReceiveTimeout = c.SendTimeout = 5000;
            using (var s = c.GetStream())
            {
                var buf = new byte[8192]; int n = 0;
                try
                {
                    // Un navegador puede abrir una conexión y no enviar nada: no se espera para siempre.
                    while (n < buf.Length && !Encoding.ASCII.GetString(buf, 0, n).Contains("\r\n"))
                    {
                        var lectura = s.ReadAsync(buf, n, buf.Length - n);
                        if (await Task.WhenAny(lectura, Task.Delay(5000)).ConfigureAwait(false) != lectura) { _ = lectura.ContinueWith(t => t.Exception); return null; }
                        var k = await lectura.ConfigureAwait(false);
                        if (k == 0) return null;
                        n += k;
                    }
                }
                catch (IOException) { return null; }
                var partes = Encoding.ASCII.GetString(buf, 0, n).Split(new[] { "\r\n" }, StringSplitOptions.None)[0].Split(' ');
                var q = new Dictionary<string, string>();
                int i = partes.Length > 1 ? partes[1].IndexOf('?') : -1;
                if (i >= 0)
                    foreach (var par in partes[1].Substring(i + 1).Split('&'))
                    {
                        var kv = par.Split(new[] { '=' }, 2);
                        q[kv[0]] = kv.Length > 1 ? Uri.UnescapeDataString(kv[1].Replace('+', ' ')) : "";
                    }
                string st, codigo, error;
                bool esNuestra = q.TryGetValue("state", out st) && st == estado;
                q.TryGetValue("code", out codigo); q.TryGetValue("error", out error);
                bool ok = esNuestra && !string.IsNullOrEmpty(codigo);
                var html = Encoding.UTF8.GetBytes("<!doctype html><meta charset=utf-8><title>Registro de juegos</title><body style=\"font:18px sans-serif;margin:15vh auto;max-width:28em;padding:0 1em\"><p>" + (ok ? bien : mal));
                var cab = Encoding.ASCII.GetBytes("HTTP/1.1 " + (esNuestra ? "200 OK" : "404 Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\nContent-Length: " + html.Length + "\r\n\r\n");
                try
                {
                    await s.WriteAsync(cab, 0, cab.Length).ConfigureAwait(false);
                    await s.WriteAsync(html, 0, html.Length).ConfigureAwait(false);
                }
                catch (IOException) { }
                if (esNuestra && !string.IsNullOrEmpty(error)) throw new SinSesionException("No se ha dado el permiso (" + error + ").");
                return ok ? codigo : null;
            }
        }

        public static string Formulario(Dictionary<string, string> d)
        {
            return string.Join("&", d.Select(x => Uri.EscapeDataString(x.Key) + "=" + Uri.EscapeDataString(x.Value)));
        }

        async Task<Respuesta> Pedir(Dictionary<string, string> datos, CancellationToken fin)
        {
            datos["client_id"] = cliente.Id;
            if (!string.IsNullOrEmpty(cliente.Secreto)) datos["client_secret"] = cliente.Secreto;
            using (var cuerpo = new StringContent(Formulario(datos), Encoding.UTF8, "application/x-www-form-urlencoded"))
            using (var res = await http.PostAsync(dir.Permiso, cuerpo, fin).ConfigureAwait(false))
            {
                var texto = await res.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                Respuesta r = null;
                try { r = Json.Leer<Respuesta>(texto); } catch (Exception) { }
                if (res.IsSuccessStatusCode && r != null && r.Acceso != null) return r;
                if (r != null && r.Error == "invalid_grant") throw new SinSesionException("El permiso de Google ha caducado o se ha retirado.");
                throw new DriveException((int)res.StatusCode, "Google no ha dado acceso (" + (int)res.StatusCode + (r != null && r.Error != null ? ", " + r.Error : "") + ").");
            }
        }

        void Usar(Respuesta r) { acceso = r.Acceso; caduca = DateTime.UtcNow.AddSeconds(r.Segundos - 60); }
        public void OlvidarAcceso() { acceso = null; }

        public async Task<string> Acceso(CancellationToken fin)
        {
            if (acceso != null && DateTime.UtcNow < caduca) return acceso;
            var permiso = almacen.Leer();
            if (permiso == null) throw new SinSesionException("No se ha iniciado sesión.");
            try
            {
                Usar(await Pedir(new Dictionary<string, string> { { "grant_type", "refresh_token" }, { "refresh_token", permiso } }, fin).ConfigureAwait(false));
            }
            catch (SinSesionException) { almacen.Borrar(); throw; }
            return acceso;
        }

        // Quita el permiso también en Google. Los ficheros de Drive se quedan.
        public async Task Cerrar()
        {
            var permiso = almacen.Leer();
            almacen.Borrar();
            acceso = null;
            if (permiso == null) return;
            using (var cuerpo = new StringContent(Formulario(new Dictionary<string, string> { { "token", permiso } }), Encoding.UTF8, "application/x-www-form-urlencoded"))
            using (await http.PostAsync(dir.Revocar, cuerpo).ConfigureAwait(false)) { }
        }
    }

    [DataContract]
    public class FicheroDrive
    {
        [DataMember(Name = "id")] public string Id;
        [DataMember(Name = "name")] public string Nombre;
        [DataMember(Name = "appProperties")] public Propiedades Props;
        public string Huella { get { return Props == null ? null : Props.Huella; } }
        [DataContract] public class Propiedades { [DataMember(Name = "huella")] public string Huella; }
    }

    public class Drive
    {
        [DataContract] class Lista
        {
            [DataMember(Name = "nextPageToken")] public string Siguiente = null;
            [DataMember(Name = "files")] public List<FicheroDrive> Ficheros = null;
        }
        const string Carpeta = "application/vnd.google-apps.folder";
        readonly HttpClient http;
        readonly SesionGoogle sesion;
        readonly Direcciones dir;
        readonly Func<int, int> espera; // milisegundos antes del reintento n

        public Drive(HttpClient http, SesionGoogle sesion, Direcciones dir, Func<int, int> espera = null)
        {
            this.http = http; this.sesion = sesion; this.dir = dir;
            this.espera = espera ?? (n => (int)Math.Pow(2, n) * 1000);
        }

        async Task<byte[]> Llamar(string metodo, string ruta, Func<HttpContent> cuerpo, CancellationToken fin)
        {
            bool renovado = false;
            for (int n = 0; ; n++)
            {
                int codigo; string texto;
                try
                {
                    using (var p = new HttpRequestMessage(new HttpMethod(metodo), dir.Api + ruta))
                    {
                        p.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await sesion.Acceso(fin).ConfigureAwait(false));
                        if (cuerpo != null) p.Content = cuerpo();
                        using (var res = await http.SendAsync(p, fin).ConfigureAwait(false))
                        {
                            var datos = await res.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                            if (res.IsSuccessStatusCode) return datos;
                            codigo = (int)res.StatusCode; texto = Encoding.UTF8.GetString(datos);
                        }
                    }
                }
                catch (HttpRequestException) when (n < 4) { codigo = 0; texto = ""; }
                if (codigo == 401 && !renovado) { renovado = true; sesion.OlvidarAcceso(); continue; }
                bool pasajero = codigo == 0 || codigo == 429 || codigo >= 500 || codigo == 403 && texto.IndexOf("ateLimitExceeded", StringComparison.Ordinal) >= 0;
                if (!pasajero || n >= 4)
                    throw new DriveException(codigo, texto.Contains("storageQuotaExceeded") ? "Google Drive está lleno." : "Google Drive ha respondido " + codigo + ".");
                await Task.Delay(espera(n), fin).ConfigureAwait(false);
            }
        }

        public async Task<List<FicheroDrive>> Listar(string consulta, CancellationToken fin)
        {
            var r = new List<FicheroDrive>();
            string pagina = null;
            do
            {
                var q = new Dictionary<string, string> { { "q", consulta + " and trashed=false" }, { "pageSize", "1000" }, { "orderBy", "createdTime" },
                    { "fields", "nextPageToken,files(id,name,appProperties)" } };
                if (pagina != null) q["pageToken"] = pagina;
                var l = Json.Leer<Lista>(await Llamar("GET", "/drive/v3/files?" + SesionGoogle.Formulario(q), null, fin).ConfigureAwait(false));
                if (l.Ficheros != null) r.AddRange(l.Ficheros);
                pagina = l.Siguiente;
            } while (!string.IsNullOrEmpty(pagina));
            return r;
        }

        // Se busca por una marca y no por el nombre: el usuario puede renombrarla o moverla.
        public async Task<string> CarpetaCon(string marca, string nombre, string padre, CancellationToken fin)
        {
            var hay = await Listar("mimeType='" + Carpeta + "' and appProperties has { key='registro' and value='" + marca + "' }", fin).ConfigureAwait(false);
            if (hay.Count > 0) return hay[0].Id;
            var meta = "{\"name\":" + Json.Texto(nombre) + ",\"mimeType\":\"" + Carpeta + "\",\"appProperties\":{\"registro\":\"" + marca + "\"}"
                + (padre == null ? "" : ",\"parents\":[\"" + padre + "\"]") + "}";
            return Json.Leer<FicheroDrive>(await Llamar("POST", "/drive/v3/files?fields=id",
                () => new StringContent(meta, Encoding.UTF8, "application/json"), fin).ConfigureAwait(false)).Id;
        }

        // Si ya existe se escribe encima, para que conserve su identificador.
        public Task Subir(string id, string padre, string nombre, string tipo, byte[] datos, string huella, CancellationToken fin)
        {
            var meta = "{\"name\":" + Json.Texto(nombre) + (id == null ? ",\"parents\":[\"" + padre + "\"]" : "")
                + (huella == null ? "" : ",\"appProperties\":{\"huella\":\"" + huella + "\"}") + "}";
            return Llamar(id == null ? "POST" : "PATCH", "/upload/drive/v3/files" + (id == null ? "" : "/" + id) + "?uploadType=multipart&fields=id", () =>
            {
                var m = new MultipartContent("related");
                m.Add(new StringContent(meta, Encoding.UTF8, "application/json"));
                var b = new ByteArrayContent(datos);
                b.Headers.ContentType = new MediaTypeHeaderValue(tipo);
                m.Add(b);
                return m;
            }, fin);
        }
    }
}
