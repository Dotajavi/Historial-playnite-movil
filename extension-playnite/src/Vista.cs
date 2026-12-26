using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using Playnite.SDK;

namespace RegistroJuegos
{
    // Los botones actúan al momento: no hay nada que guardar ni cancelar.
    public class SinAjustes : ISettings
    {
        public void BeginEdit() { }
        public void CancelEdit() { }
        public void EndEdit() { }
        public bool VerifySettings(out List<string> errors) { errors = new List<string>(); return true; }
    }

    class Vista : UserControl
    {
        readonly Extension ext;
        readonly TextBlock estado = new TextBlock { TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 16) };
        readonly Button entrar = Boton(), cancelar = Boton(), subir = Boton(), salir = Boton();

        static Button Boton() { return new Button { Padding = new Thickness(14, 6, 14, 6), Margin = new Thickness(0, 0, 10, 0) }; }

        public Vista(Extension ext)
        {
            this.ext = ext;
            var t = ext.T;
            entrar.Content = t.Entrar; cancelar.Content = t.Cancelar; subir.Content = t.SincronizarAhora; salir.Content = t.Salir;
            entrar.Click += async (s, e) => await ext.IniciarSesion();
            cancelar.Click += (s, e) => ext.CancelarInicio();
            subir.Click += async (s, e) => await ext.Sincronizar(true);
            salir.Click += async (s, e) => await ext.CerrarSesion();
            var fila = new StackPanel { Orientation = Orientation.Horizontal };
            foreach (var b in new[] { entrar, cancelar, subir, salir }) fila.Children.Add(b);
            var todo = new StackPanel { Margin = new Thickness(20), MaxWidth = 620, HorizontalAlignment = HorizontalAlignment.Left };
            todo.Children.Add(new TextBlock { Text = t.Explicacion, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 16) });
            todo.Children.Add(estado);
            todo.Children.Add(fila);
            Content = todo;
            Loaded += (s, e) => { ext.Cambio -= Avisar; ext.Cambio += Avisar; Pintar(); };
            Unloaded += (s, e) => ext.Cambio -= Avisar;
        }

        void Avisar() { Dispatcher.BeginInvoke(new Action(Pintar)); }
        void Pintar()
        {
            bool lista = ext.Sesion != null, dentro = lista && ext.Sesion.Iniciada;
            estado.Text = ext.Estado;
            entrar.Visibility = Ver(lista && !dentro && !ext.Iniciando);
            cancelar.Visibility = Ver(ext.Iniciando);
            subir.Visibility = salir.Visibility = Ver(dentro && !ext.Iniciando);
        }
        static Visibility Ver(bool si) { return si ? Visibility.Visible : Visibility.Collapsed; }
    }
}
