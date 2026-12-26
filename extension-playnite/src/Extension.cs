using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Playnite.SDK;
using Playnite.SDK.Events;
using Playnite.SDK.Plugins;

namespace RegistroJuegos
{
    // El permiso de Google se guarda cifrado por Windows: solo lo abre este usuario en este PC.
    class PermisoEnWindows : IAlmacenPermiso
    {
        readonly string ruta;
        public PermisoEnWindows(string ruta) { this.ruta = ruta; }
        public string Leer()
        {
            try { return File.Exists(ruta) ? Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(ruta), null, DataProtectionScope.CurrentUser)) : null; }
            catch (CryptographicException) { return null; } // copiado de otro PC u otro usuario
        }
        public void Guardar(string permiso) { File.WriteAllBytes(ruta, ProtectedData.Protect(Encoding.UTF8.GetBytes(permiso), null, DataProtectionScope.CurrentUser)); }
        public void Borrar() { File.Delete(ruta); }
    }

    public class Extension : GenericPlugin
    {
        static readonly ILogger log = LogManager.GetLogger();
        public override Guid Id { get; } = Guid.Parse("3d0f6c1e-5b7a-4c52-9b0e-6a4f1f0c7d21");

        readonly DiarioPartidas diario;
        readonly HttpClient http;
        readonly Volcado volcado;
        readonly SemaphoreSlim turno = new SemaphoreSlim(1, 1);
        readonly CancellationTokenSource cierre = new CancellationTokenSource();
        readonly Timer reloj;
        volatile bool pendiente;
        CancellationTokenSource inicio;

        internal readonly Textos T;
        internal readonly SesionGoogle Sesion; // null si falta google.json
        internal event Action Cambio;
        internal string Estado { get; private set; }
        internal bool Iniciando { get { return inicio != null; } }

        public Extension(IPlayniteAPI api) : base(api)
        {
            Properties = new GenericPluginProperties { HasSettings = true };
            T = Textos.Para(api.ApplicationSettings.Language);
            var datos = GetPluginUserDataPath();
            Directory.CreateDirectory(datos);
            diario = new DiarioPartidas(Path.Combine(datos, "partidas.jsonl"));
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            http = new HttpClient { Timeout = TimeSpan.FromMinutes(2) };
            reloj = new Timer(_ => { var t = Sincronizar(false); }, null, Timeout.Infinite, Timeout.Infinite);

            ClienteGoogle cliente = null;
            try { cliente = ClienteGoogle.Cargar(Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location), "google.json")); }
            catch (Exception e) { log.Error(e, "google.json"); }
            if (cliente != null)
            {
                var dir = new Direcciones();
                Sesion = new SesionGoogle(http, cliente, new PermisoEnWindows(Path.Combine(datos, "google.dat")), dir);
                volcado = new Volcado(new Drive(http, Sesion, dir), "Registro de juegos");
            }
            Estado = Sesion == null ? T.SinConfigurar : Sesion.Iniciada ? T.Conectado : T.SinSesion;
        }

        // ---- Lo que avisa Playnite ----

        public override void OnApplicationStarted(OnApplicationStartedEventArgs args)
        {
            PlayniteApi.Database.Games.ItemUpdated += (s, e) => Programar(60);
            PlayniteApi.Database.Games.ItemCollectionChanged += (s, e) => Programar(60);
            Programar(20);
            if (Sesion != null && !Sesion.Iniciada)
                PlayniteApi.Notifications.Add(new NotificationMessage("registro-sesion", T.AvisoSesion, NotificationType.Info, () => OpenSettingsView()));
        }

        public override void OnGameStopped(OnGameStoppedEventArgs args)
        {
            try
            {
                if (args.ElapsedSeconds > 0)
                    diario.Anotar(new Partida { Id = args.Game.Id.ToString(), Nombre = args.Game.Name,
                        Inicio = DateTime.UtcNow.AddSeconds(-(double)args.ElapsedSeconds), Segundos = (long)args.ElapsedSeconds });
            }
            catch (Exception e) { log.Error(e, "No se ha podido anotar la partida."); }
            Programar(10);
        }

        public override void OnApplicationStopped(OnApplicationStoppedEventArgs args)
        {
            reloj.Change(Timeout.Infinite, Timeout.Infinite);
            if (pendiente && Sesion != null && Sesion.Iniciada)
                // Un último intento corto, sin carátulas. Si no llega, se hará al abrir.
                using (var fin = new CancellationTokenSource(TimeSpan.FromSeconds(8)))
                    try { Task.Run(() => Volcar(false, fin.Token)).Wait(TimeSpan.FromSeconds(9)); }
                    catch (Exception e) { log.Warn(e, "Al cerrar no ha dado tiempo a subir los datos."); }
            cierre.Cancel();
        }

        // Varios cambios seguidos cuentan como uno.
        void Programar(int segundos)
        {
            pendiente = true;
            reloj.Change(TimeSpan.FromSeconds(segundos), Timeout.InfiniteTimeSpan);
        }

        // ---- Sincronizar ----

        void Decir(string estado) { Estado = estado; var c = Cambio; if (c != null) c(); }

        internal async Task Sincronizar(bool aMano)
        {
            if (Sesion == null || !Sesion.Iniciada) { Decir(Sesion == null ? T.SinConfigurar : T.SinSesion); return; }
            if (!await turno.WaitAsync(0).ConfigureAwait(false))
            {
                if (!aMano) Programar(60); // hay otra en marcha: se repite después
                return;
            }
            try
            {
                Decir(T.Subiendo);
                var r = await Volcar(true, cierre.Token).ConfigureAwait(false);
                PlayniteApi.Notifications.Remove("registro-fallo");
                Decir(string.Format(r.Cambios ? T.Subido : T.AlDia, DateTime.Now.ToString("t"))
                    + (r.CaratulasFallidas > 0 ? " " + string.Format(T.SinLeer, r.CaratulasFallidas) : ""));
            }
            catch (OperationCanceledException) when (cierre.IsCancellationRequested) { }
            catch (SinSesionException e)
            {
                log.Warn(e, "Sin sesión de Google.");
                Decir(T.Caducada);
                PlayniteApi.Notifications.Add(new NotificationMessage("registro-fallo", T.Caducada, NotificationType.Error, () => OpenSettingsView()));
            }
            catch (Exception e)
            {
                log.Error(e, "No se han podido subir los datos.");
                Decir(string.Format(T.Fallo, e is DriveException ? e.Message : T.SinConexion));
                if (!cierre.IsCancellationRequested) Programar(15 * 60);
            }
            finally { turno.Release(); }
        }

        async Task<Resultado> Volcar(bool conCaratulas, CancellationToken fin)
        {
            pendiente = false;
            try
            {
                var juegos = PlayniteApi.Database.Games.ToList().Select(Convertir).ToList();
                var ajenas = GameActivity.Leer(Path.Combine(PlayniteApi.Paths.ExtensionsDataPath, "afbb1a0d-04a1-4d0c-9afa-c6e42ca855b4", "GameActivity"));
                var actividad = Resumen.Hacer(Resumen.Juntar(diario.Leer(), ajenas), DateTime.UtcNow, TimeZoneInfo.Local);
                return await volcado.Hacer(juegos, actividad, DateTime.UtcNow, TimeZoneInfo.Local,
                    conCaratulas ? Reducir : (Func<string, byte[]>)null,
                    (i, n) => { if (i % 10 == 0) Decir(string.Format(T.SubiendoCaratulas, i, n)); }, fin).ConfigureAwait(false);
            }
            catch { pendiente = true; throw; }
        }

        static List<string> Nombres<TObj>(IEnumerable<TObj> l) where TObj : Playnite.SDK.Models.DatabaseObject
        {
            return l == null ? new List<string>() : l.Where(x => x != null).Select(x => x.Name).ToList();
        }

        static Juego Convertir(Playnite.SDK.Models.Game g)
        {
            return new Juego
            {
                Nombre = g.Name, Id = g.Id.ToString(), Fuente = g.Source == null ? null : g.Source.Name, Plataformas = Nombres(g.Platforms),
                Instalado = g.IsInstalled, Oculto = g.Hidden, Favorito = g.Favorite, Estado = g.CompletionStatus == null ? null : g.CompletionStatus.Name,
                Horas = Math.Round(g.Playtime / 3600.0, 2), Veces = (int)g.PlayCount, UltimaVez = Fechas.Simple(g.LastActivity), Anadido = Fechas.Simple(g.Added),
                Ano = g.ReleaseYear, Generos = Nombres(g.Genres), Caratula = g.CoverImage,
            };
        }

        // Como mucho 480x720, en JPEG.
        byte[] Reducir(string caratula)
        {
            try
            {
                var ruta = PlayniteApi.Database.GetFullFilePath(caratula);
                if (!File.Exists(ruta)) return null;
                BitmapFrame m;
                using (var e = File.OpenRead(ruta)) m = BitmapFrame.Create(e, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
                var f = Math.Min(1.0, Math.Min(480.0 / m.PixelWidth, 720.0 / m.PixelHeight));
                var j = new JpegBitmapEncoder { QualityLevel = 84 };
                j.Frames.Add(BitmapFrame.Create(new TransformedBitmap(m, new ScaleTransform(f, f))));
                using (var s = new MemoryStream()) { j.Save(s); return s.ToArray(); }
            }
            catch (Exception e) { log.Warn(e, "No se puede leer la carátula " + caratula); return null; }
        }

        // ---- Sesión ----

        internal async Task IniciarSesion()
        {
            if (Sesion == null || inicio != null) return;
            inicio = CancellationTokenSource.CreateLinkedTokenSource(cierre.Token);
            inicio.CancelAfter(TimeSpan.FromMinutes(5));
            Decir(T.EnNavegador);
            bool bien = false;
            try
            {
                await Sesion.Iniciar(url => Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }), T.PaginaBien, T.PaginaMal, inicio.Token).ConfigureAwait(false);
                PlayniteApi.Notifications.Remove("registro-sesion");
                PlayniteApi.Notifications.Remove("registro-fallo");
                bien = true;
            }
            catch (OperationCanceledException) { Decir(T.SinSesion); }
            catch (Exception e) { log.Error(e, "No se ha podido iniciar sesión."); Decir(string.Format(T.FalloSesion, e.Message)); }
            finally { inicio = null; }
            if (bien) await Sincronizar(true).ConfigureAwait(false);
            else { var c = Cambio; if (c != null) c(); }
        }
        internal void CancelarInicio() { var i = inicio; if (i != null) i.Cancel(); }
        internal async Task CerrarSesion()
        {
            try { await Sesion.Cerrar().ConfigureAwait(false); } catch (Exception e) { log.Warn(e, "Google no ha confirmado la retirada del permiso."); }
            Decir(T.SinSesion);
        }

        // ---- Menú y ajustes ----

        public override IEnumerable<MainMenuItem> GetMainMenuItems(GetMainMenuItemsArgs args)
        {
            yield return new MainMenuItem { MenuSection = "@" + T.Nombre, Description = T.SincronizarAhora, Action = _ =>
            {
                if (Sesion == null || !Sesion.Iniciada) OpenSettingsView(); else { var t = Sincronizar(true); }
            } };
            yield return new MainMenuItem { MenuSection = "@" + T.Nombre, Description = T.Ajustes, Action = _ => OpenSettingsView() };
        }
        public override ISettings GetSettings(bool firstRunSettings) { return new SinAjustes(); }
        public override UserControl GetSettingsView(bool firstRunView) { return new Vista(this); }
        public override void Dispose() { reloj.Dispose(); http.Dispose(); }
    }
}
