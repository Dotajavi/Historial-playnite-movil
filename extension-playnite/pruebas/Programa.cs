using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using RegistroJuegos;

class Memoria : IAlmacenPermiso
{
    public string P;
    public string Leer() { return P; }
    public void Guardar(string p) { P = p; }
    public void Borrar() { P = null; }
}

// Un Google de mentira con lo justo: permisos, lista paginada, creación y cambio de ficheros.
class Google : HttpMessageHandler
{
    public class F { public string Id, Nombre, Padre, Tipo, Huella, Marca; public byte[] Datos; public int Versiones = 1; }
    public List<F> Ficheros = new List<F>();
    public Dictionary<string, string> UltimoPermiso;
    public Func<string, string, HttpResponseMessage> Romper; // método, ruta
    public string Alcance = SesionGoogle.Alcance;
    public bool Retirado; public int Pagina = 2, Renovaciones;
    int n;
    static HttpResponseMessage R(int c, string j) { return new HttpResponseMessage((HttpStatusCode)c) { Content = new StringContent(j, Encoding.UTF8, "application/json") }; }
    public static HttpResponseMessage Error(int c, string j = "{}") { return R(c, j); }
    static Dictionary<string, string> Form(string s) { return s.Split('&').Select(x => x.Split('=')).ToDictionary(x => x[0], x => Uri.UnescapeDataString(x[1])); }
    static string Campo(string j, string c) { var m = Regex.Match(j, "\"" + c + "\":\"((?:[^\"\\\\]|\\\\.)*)\""); return m.Success ? Json.Leer<string>("\"" + m.Groups[1].Value + "\"") : null; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage p, CancellationToken fin)
    {
        var u = p.RequestUri; var metodo = p.Method.Method;
        var cuerpo = p.Content == null ? new byte[0] : await p.Content.ReadAsByteArrayAsync();
        if (Romper != null) { var r = Romper(metodo, u.AbsolutePath); if (r != null) return r; }
        if (u.AbsolutePath == "/token")
        {
            UltimoPermiso = Form(Encoding.UTF8.GetString(cuerpo));
            if (Retirado) return R(400, "{\"error\":\"invalid_grant\"}");
            Renovaciones++;
            return R(200, "{\"access_token\":\"a" + Renovaciones + "\",\"expires_in\":3600,\"scope\":\"" + Alcance + "\"" + (UltimoPermiso["grant_type"] == "authorization_code" ? ",\"refresh_token\":\"renueva\"" : "") + "}");
        }
        if (u.AbsolutePath == "/revoke") return R(200, "{}");
        if (p.Headers.Authorization == null || p.Headers.Authorization.Parameter != "a" + Renovaciones) return R(401, "{}");
        if (metodo == "GET")
        {
            var q = Form(u.Query.TrimStart('?')); var c = q["q"];
            var m = Regex.Match(c, "value='(\\w+)'"); var pa = Regex.Match(c, "^'(\\w+)' in parents");
            var l = Ficheros.Where(f => m.Success ? f.Marca == m.Groups[1].Value : f.Padre == pa.Groups[1].Value).ToList();
            int desde = q.ContainsKey("pageToken") ? int.Parse(q["pageToken"]) : 0;
            return R(200, "{" + (desde + Pagina < l.Count ? "\"nextPageToken\":\"" + (desde + Pagina) + "\"," : "") + "\"files\":[" + string.Join(",", l.Skip(desde).Take(Pagina).Select(f =>
                "{\"id\":\"" + f.Id + "\",\"name\":" + Json.Texto(f.Nombre) + (f.Huella == null ? "" : ",\"appProperties\":{\"huella\":\"" + f.Huella + "\"}") + "}")) + "]}");
        }
        string meta = Encoding.UTF8.GetString(cuerpo); byte[] datos = null; string tipo = null;
        if (u.AbsolutePath.StartsWith("/upload/"))
        {
            if (p.Content.Headers.ContentType.MediaType != "multipart/related") return R(400, "{}");
            var borde = "--" + p.Content.Headers.ContentType.Parameters.First(x => x.Name == "boundary").Value.Trim('"');
            var l1 = Encoding.GetEncoding(28591); var partes = l1.GetString(cuerpo).Split(new[] { borde }, StringSplitOptions.None);
            Func<string, string> tras = s => s.Substring(s.IndexOf("\r\n\r\n") + 4, s.LastIndexOf("\r\n") - s.IndexOf("\r\n\r\n") - 4);
            meta = Encoding.UTF8.GetString(l1.GetBytes(tras(partes[1]))); datos = l1.GetBytes(tras(partes[2]));
            tipo = Regex.Match(partes[2], "Content-Type: (\\S+)").Groups[1].Value;
        }
        F fi;
        if (metodo == "POST") { fi = new F { Id = "f" + ++n, Padre = Regex.Match(meta, "\"parents\":\\[\"(\\w+)\"").Groups[1].Value }; Ficheros.Add(fi); }
        else { fi = Ficheros.First(f => f.Id == u.AbsolutePath.Split('/').Last()); fi.Versiones++; }
        fi.Nombre = Campo(meta, "name"); fi.Huella = Campo(meta, "huella"); fi.Marca = Campo(meta, "registro"); fi.Datos = datos; fi.Tipo = tipo;
        return R(200, "{\"id\":\"" + fi.Id + "\"}");
    }
    public F De(string nombre) { return Ficheros.Single(f => f.Nombre == nombre); }
}

static class Programa
{
    static int bien, mal;
    static void Es<T>(T real, T esperado, string que)
    {
        if (Equals(real, esperado)) bien++; else { mal++; Console.WriteLine("MAL  " + que + "\n     esperado: " + esperado + "\n     real:     " + real); }
    }
    static async Task Falla<T>(Func<Task> f, string que) where T : Exception
    {
        try { await f(); Es("nada", typeof(T).Name, que); } catch (Exception e) { Es(e.GetType().Name, typeof(T).Name, que); }
    }
    static readonly TimeZoneInfo Madrid = TimeZoneInfo.FindSystemTimeZoneById("Europe/Madrid");
    static readonly DateTime Ahora = new DateTime(2026, 12, 26, 16, 0, 0, DateTimeKind.Utc);
    const string A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";

    static Partida P(string id, string inicio, int s) { return new Partida { Id = id, Nombre = "J", Inicio = Fechas.LeerUtc(inicio), Segundos = s }; }
    static List<Juego> Juegos() { return new List<Juego> {
        new Juego { Nombre = "Zelda ñ \"x\" / 日本", Id = A, Caratula = A + "\\c.png", Horas = 1.5, Plataformas = { "PC" } },
        new Juego { Nombre = "Astro", Id = B, Caratula = B + "\\d.jpg", Ano = 2020 },
        new Juego { Nombre = "Web", Id = "33333333-3333-3333-3333-333333333333", Caratula = "https://x/y.jpg" } }; }
    static readonly byte[] Foto = Enumerable.Range(0, 256).Select(i => (byte)i).Concat(new byte[] { 13, 10, 13, 10 }).ToArray();

    static Volcado Nuevo(Google g, Memoria m, out SesionGoogle s)
    {
        var dir = new Direcciones { Permiso = "https://g/token", Revocar = "https://g/revoke", Api = "https://g" };
        var http = new HttpClient(g);
        s = new SesionGoogle(http, new ClienteGoogle { Id = "cli", Secreto = "sec" }, m, dir);
        return new Volcado(new Drive(http, s, dir, n => 1), "Registro de juegos");
    }

    static void Partidas()
    {
        var ruta = Path.GetTempFileName();
        var d = new DiarioPartidas(ruta);
        d.Anotar(P(A, "2026-12-26T10:00:00Z", 600)); File.AppendAllText(ruta, "{\"id\":\"a medi\n"); d.Anotar(P(A, "2026-12-26T12:00:00Z", 60));
        Es(d.Leer().Count, 2, "una línea a medias no estropea el diario");
        File.Delete(ruta);

        File.WriteAllText(ruta, "{\"installed\":{\"client_id\":\"x.apps\",\"project_id\":\"p\",\"client_secret\":\"y\",\"redirect_uris\":[\"http://localhost\"]}}");
        Es(ClienteGoogle.Cargar(ruta).Id + ClienteGoogle.Cargar(ruta).Secreto, "x.appsy", "lee el google.json descargado");
        File.WriteAllText(ruta, "{\"web\":{}}"); Es(ClienteGoogle.Cargar(ruta), null, "y rechaza el de otro tipo");
        File.Delete(ruta); Es(ClienteGoogle.Cargar(ruta), null, "o que falte");

        var carpeta = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString()); Directory.CreateDirectory(carpeta);
        File.WriteAllText(Path.Combine(carpeta, A + ".json"), "{\"Id\":\"" + A + "\",\"Name\":\"J\",\"Otro\":{\"x\":[1]},\"Items\":[{\"DateSession\":\"2026-07-01T10:00:00.1234567Z\",\"ElapsedSeconds\":90,\"SourceID\":\"q\"},{\"DateSession\":\"2026-07-01T10:00:00Z\",\"ElapsedSeconds\":0}]}", new UTF8Encoding(true));
        var ga = GameActivity.Leer(carpeta);
        Es(ga.Count, 1, "GameActivity: lee con BOM y descarta sesiones de 0 segundos");
        Es(ga[0].InicioTexto, "2026-07-01T10:00:00Z", "GameActivity: fecha");
        File.WriteAllText(Path.Combine(carpeta, B + ".json"), "{\"Id\":\"");
        try { GameActivity.Leer(carpeta); Es(false, true, "un fichero a medias debe dar error"); } catch (Exception) { bien++; }
        Directory.Delete(carpeta, true);
        Es(GameActivity.Leer(carpeta).Count, 0, "sin GameActivity no pasa nada");

        var juntas = Resumen.Juntar(new[] { P(A, "2026-12-26T10:00:00Z", 600) },
            new[] { P(A.ToUpper(), "2026-12-26T10:00:04Z", 590), P(A, "2026-12-26T10:10:01Z", 300), P(B, "2026-12-26T10:00:00Z", 600) });
        Es(juntas.Count, 3, "la misma partida no se cuenta dos veces; la siguiente y la de otro juego, sí");

        var r = Resumen.Hacer(new[] { P(A, "2026-07-01T10:00:00Z", 3600), P(A, "2026-12-25T23:30:00Z", 90), P(B, "2026-12-26T01:00:00Z", 60) }, Ahora, Madrid);
        Es(string.Join(",", r.Select(x => x.Id[0])), "2,1", "lo último jugado va primero");
        Es(r[1].Ultima, "2026-12-26T00:30:00+01:00", "hora local de invierno");
        Es(r[1].Horas + "|" + r[1].Sesiones + "|" + r[1].Recientes.Count + "|" + r[1].Recientes[0].Minutos, 1.02 + "|2|1|" + 1.5, "totales con todo, recientes solo 90 días");
        Es(Fechas.Local(Fechas.LeerUtc("2026-07-01T10:00:00Z"), Madrid), "2026-07-01T12:00:00+02:00", "hora local de verano");
    }

    static async Task Subidas()
    {
        var g = new Google(); SesionGoogle s; var m = new Memoria { P = "renueva" };
        var v = Nuevo(g, m, out s);
        var act = Resumen.Hacer(new[] { P(A, "2026-12-26T10:00:00Z", 600) }, Ahora, Madrid);
        Func<string, byte[]> foto = c => Foto;
        var no = CancellationToken.None;

        var r = await v.Hacer(Juegos(), act, Ahora, Madrid, foto, null, no);
        Es(r.Cambios && r.Caratulas == 2, true, "primera vez: datos y dos carátulas (la de Internet no)");
        Es(g.Ficheros.Count, 7, "dos carpetas, tres JSON y dos imágenes");
        var img = g.De(A + "__c.png.jpg");
        Es(img.Datos.SequenceEqual(Foto) && img.Tipo == "image/jpeg" && img.Padre == g.De("caratulas").Id, true, "la imagen llega intacta y a su carpeta");
        var bib = Json.Leer<Fichero<Juego>>(g.De("playnite-juegos.json").Datos);
        Es(bib.Juegos[2].Nombre, "Zelda ñ \"x\" / 日本", "nombres con tildes, comillas y japonés");
        Es(bib.Generado, "2026-12-26T17:00:00+01:00", "generado_el");
        var texto = Encoding.UTF8.GetString(g.De("playnite-juegos.json").Datos);
        Es(Regex.Match(texto, "\\{\"nombre\":\"Astro\".*?\\}").Value, "{\"nombre\":\"Astro\",\"id_playnite\":\"" + B + "\",\"fuente\":null,\"plataformas\":[],\"instalado\":false,\"oculto\":false,\"favorito\":false,\"estado\":null,\"horas_jugadas\":0,\"veces_jugado\":0,\"ultima_vez\":null,\"anadido\":null,\"ano_lanzamiento\":2020,\"generos\":[],\"caratula\":\"" + B + "\\\\d.jpg\"}", "mismos campos que el script actual");
        Es(string.Join(",", Json.Leer<List<string>>(g.De("caratulas.json").Datos)), A + "\\c.png," + B + "\\d.jpg", "caratulas.json");

        r = await v.Hacer(Juegos(), act, Ahora.AddHours(1), Madrid, foto, null, no);
        Es(r.Cambios || g.Ficheros.Any(f => f.Versiones > 1), false, "sin cambios no se sube nada");

        var id = g.De("playnite-juegos.json").Id;
        var js = Juegos(); js[0].Estado = "Terminado"; js[1].Caratula = B + "\\nueva.jpg";
        r = await v.Hacer(js, act, Ahora, Madrid, foto, null, no);
        Es(r.Caratulas + "|" + g.De("playnite-juegos.json").Versiones + "|" + (g.De("playnite-juegos.json").Id == id) + "|" + g.De("playnite-actividad.json").Versiones, "1|2|True|1", "solo sube lo cambiado, sobre el mismo fichero");

        r = await v.Hacer(new List<Juego>(), new List<Actividad>(), Ahora, Madrid, null, null, no);
        Es(g.De("playnite-juegos.json").Versiones, 2, "una biblioteca vacía no pisa la buena");

        g.Ficheros.Remove(g.De(A + "__c.png.jpg")); g.De("Registro de juegos").Nombre = "Otro nombre";
        r = await v.Hacer(js, act, Ahora, Madrid, c => c.StartsWith("1") ? null : Foto, null, no);
        Es(r.CaratulasFallidas + "|" + g.Ficheros.Count(f => f.Marca == "raiz"), "1|1", "una carátula ilegible no para el resto; la carpeta puede renombrarse");

        // Cortes
        int veces = 0; js[0].Horas = 9;
        g.Romper = (me, ru) => veces++ == 0 ? throw new HttpRequestException("corte") : veces == 2 ? Google.Error(503) : veces == 3 ? Google.Error(403, "{\"reason\":\"userRateLimitExceeded\"}") : null;
        r = await v.Hacer(js, act, Ahora, Madrid, null, null, no);
        Es(r.Cambios, true, "aguanta un corte, un 503 y un límite de peticiones");
        g.Romper = null; g.Renovaciones++; js[0].Horas = 10;
        Es((await v.Hacer(js, act, Ahora, Madrid, null, null, no)).Cambios, true, "si Google rechaza el acceso, lo renueva una vez");
        g.Romper = (me, ru) => ru.StartsWith("/upload") ? Google.Error(403, "{\"reason\":\"storageQuotaExceeded\"}") : null; js[0].Horas = 11;
        await Falla<DriveException>(() => v.Hacer(js, act, Ahora, Madrid, null, null, no), "Drive lleno da error y no insiste");
        g.Romper = null; s.OlvidarAcceso();
        g.Romper = (me, ru) => ru == "/token" ? Google.Error(500) : null;
        await Falla<DriveException>(() => s.Acceso(no), "un fallo de Google al renovar no es una sesión caducada");
        Es(m.P, "renueva", "y no cierra la sesión");
        g.Romper = null; g.Retirado = true;
        await Falla<SinSesionException>(() => v.Hacer(js, act, Ahora, Madrid, null, null, no), "permiso retirado");
        Es(s.Iniciada, false, "y pide iniciar sesión de nuevo");
    }

    static string Visitar(string url)
    {
        var u = new Uri(url);
        using (var c = new TcpClient("127.0.0.1", u.Port)) using (var s = c.GetStream())
        {
            var b = Encoding.ASCII.GetBytes("GET " + u.PathAndQuery + " HTTP/1.1\r\nHost: x\r\n\r\n"); s.Write(b, 0, b.Length);
            using (var l = new StreamReader(s)) return l.ReadToEnd();
        }
    }

    static async Task Entrada()
    {
        var g = new Google(); SesionGoogle s; var m = new Memoria(); Nuevo(g, m, out s);
        var no = CancellationToken.None;
        string reto = null, malo = null, bueno = null;
        await s.Iniciar(url =>
        {
            var q = new Uri(url).Query.TrimStart('?').Split('&').Select(x => x.Split('=')).ToDictionary(x => x[0], x => Uri.UnescapeDataString(x[1]));
            reto = q["code_challenge"];
            Es(q["scope"] + "|" + q["access_type"], "https://www.googleapis.com/auth/drive.file|offline", "solo pide sus propios ficheros");
            Task.Run(() =>
            {
                Visitar(q["redirect_uri"] + "favicon.ico");
                malo = Visitar(q["redirect_uri"] + "?code=robado&state=otro");
                bueno = Visitar(q["redirect_uri"] + "?state=" + q["state"] + "&code=4%2Fabc");
            });
        }, "BIEN", "MAL", no);
        await Task.Delay(100);
        Es(g.UltimoPermiso["code"], "4/abc", "usa el código bueno y descarta el que no pidió");
        Es(malo.StartsWith("HTTP/1.1 404") && malo.Contains("MAL") && bueno.Contains("BIEN"), true, "páginas de respuesta");
        using (var sha = System.Security.Cryptography.SHA256.Create())
            Es(Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(g.UltimoPermiso["code_verifier"]))).TrimEnd('=').Replace('+', '-').Replace('/', '_'), reto, "PKCE");
        Es(m.P, "renueva", "guarda el permiso");
        await s.Cerrar(); Es(s.Iniciada, false, "cerrar sesión");

        Func<string, Task> con = resto => s.Iniciar(url => { var q = Regex.Match(url, "redirect_uri=([^&]+).*state=([^&]+)"); Task.Run(() => Visitar(Uri.UnescapeDataString(q.Groups[1].Value) + "?state=" + q.Groups[2].Value + resto)); }, "BIEN", "MAL", no);
        await Falla<SinSesionException>(() => con("&error=access_denied"), "el usuario dice que no");
        g.Alcance = "openid";
        await Falla<SinSesionException>(() => con("&code=x"), "casilla de Drive sin marcar");
        Es(s.Iniciada, false, "y no queda a medias");
        using (var f = new CancellationTokenSource(200)) await Falla<OperationCanceledException>(() => s.Iniciar(_ => { }, "", "", f.Token), "cancelar la espera");
    }

    // Con una carpeta como argumento deja allí los JSON, para leerlos con el código de la web.
    static async Task Muestra(string carpeta)
    {
        var g = new Google(); SesionGoogle s; var v = Nuevo(g, new Memoria { P = "renueva" }, out s);
        await v.Hacer(Juegos(), Resumen.Hacer(new[] { P(A, "2026-12-26T10:00:00Z", 600) }, Ahora, Madrid), Ahora, Madrid, c => Foto, null, CancellationToken.None);
        foreach (var f in g.Ficheros.Where(f => f.Tipo == "application/json")) File.WriteAllBytes(Path.Combine(carpeta, f.Nombre), f.Datos);
    }

    static int Main(string[] args)
    {
        if (args.Length > 0) { Muestra(args[0]).GetAwaiter().GetResult(); return 0; }
        Partidas(); Subidas().GetAwaiter().GetResult(); Entrada().GetAwaiter().GetResult();
        Console.WriteLine(bien + " bien, " + mal + " mal");
        return mal;
    }
}
