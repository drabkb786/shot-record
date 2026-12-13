using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using RectPx = System.Drawing.Rectangle;

namespace NowayShot
{
    internal sealed class AreaPicker : Window
    {
        private readonly RectPx display;
        private readonly Canvas layer = new Canvas { Background = Brushes.Transparent };
        private readonly Border box = new Border
        {
            BorderBrush = Brushes.White, BorderThickness = new Thickness(2),
            Background = new SolidColorBrush(Color.FromArgb(60, 96, 106, 255))
        };
        private readonly TextBlock prompt = new TextBlock
        {
            Text = "Drag to select a recording area     •     Esc to cancel", Foreground = Brushes.White,
            FontSize = 15, Background = new SolidColorBrush(Color.FromRgb(22, 26, 49)),
            Padding = new Thickness(16, 9, 16, 9), HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 20, 0, 0),
            IsHitTestVisible = false
        };
        private Point? origin;
        public RectPx Selection { get; private set; }

        public AreaPicker(RectPx bounds)
        {
            display = bounds;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            AllowsTransparency = true;
            Topmost = true;
            ShowInTaskbar = false;
            Background = new SolidColorBrush(Color.FromArgb(90, 12, 19, 36));
            Cursor = Cursors.Cross;
            var view = new Grid();
            view.Children.Add(layer);
            view.Children.Add(prompt);
            layer.Children.Add(box);
            Content = view;
            Loaded += (s, e) =>
            {
                if (!SetWindowPos(new WindowInteropHelper(this).Handle, new IntPtr(-1),
                    bounds.X, bounds.Y, bounds.Width, bounds.Height, 0x0040))
                    DialogResult = false;
                else Activate();
            };
            KeyDown += (s, e) => { if (e.Key == Key.Escape) DialogResult = false; };
            MouseRightButtonDown += (s, e) => DialogResult = false;
            MouseLeftButtonDown += (s, e) => { origin = e.GetPosition(layer); layer.CaptureMouse(); };
            MouseMove += (s, e) => Draw(e.GetPosition(layer));
            MouseLeftButtonUp += (s, e) =>
            {
                if (!origin.HasValue) return;
                Draw(e.GetPosition(layer));
                origin = null;
                layer.ReleaseMouseCapture();
                if (Selection.Width >= 16 && Selection.Height >= 16) DialogResult = true;
                else prompt.Text = "Select at least 16 × 16 pixels     •     Esc to cancel";
            };
        }

        private void Draw(Point current)
        {
            if (!origin.HasValue || layer.ActualWidth <= 0 || layer.ActualHeight <= 0) return;
            Point a = origin.Value;
            double sx = display.Width / layer.ActualWidth, sy = display.Height / layer.ActualHeight;
            int x = (int)Math.Ceiling(Math.Max(0, Math.Min(a.X, current.X)) * sx);
            int y = (int)Math.Ceiling(Math.Max(0, Math.Min(a.Y, current.Y)) * sy);
            int endX = (int)Math.Floor(Math.Min(layer.ActualWidth, Math.Max(a.X, current.X)) * sx);
            int endY = (int)Math.Floor(Math.Min(layer.ActualHeight, Math.Max(a.Y, current.Y)) * sy);
            Selection = new RectPx(x, y, Math.Max(0, endX - x) & ~1, Math.Max(0, endY - y) & ~1);
            Canvas.SetLeft(box, x / sx);
            Canvas.SetTop(box, y / sy);
            box.Width = Selection.Width / sx;
            box.Height = Selection.Height / sy;
            prompt.Text = $"{Selection.Width} × {Selection.Height} px     •     Release to select     •     Esc to cancel";
        }

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int width, int height, uint flags);
    }
}
