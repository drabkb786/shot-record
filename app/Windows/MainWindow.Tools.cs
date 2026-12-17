using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using Microsoft.Win32;
using Forms = System.Windows.Forms;

namespace NowayShot
{
    public partial class MainWindow
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct BoundsPx { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out BoundsPx rect, int bytes);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out BoundsPx rect);

        private readonly DispatcherTimer pointerTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(33) };
        private Effects captured;
        private bool held;

        private void SamplePointer(object sender, EventArgs e)
        {
            SendPointer();
            if (TrackCursor.IsChecked!=true) return;
            var source = CurrentTarget;
            if (source == null || !elapsed.IsRunning || session == null || session.Paused || session.Stopping ||
                captured == null || captured.Points.Count >= 1000000) return;
            var rect = source.Bounds;
            if (source.IsWindow)
            {
                if (GetForegroundWindow() != source.Handle || !source.Available()) return;
                if (DwmGetWindowAttribute(source.Handle, 9, out BoundsPx window, 16) != 0 &&
                    !GetWindowRect(source.Handle, out window)) return;
                rect = System.Drawing.Rectangle.FromLTRB(window.Left,window.Top,window.Right,window.Bottom);
            }
            else if (!source.Area.IsEmpty)
            {
                var area = source.Area;
                area.Offset(rect.Location);
                rect = area;
            }
            var point = Forms.Cursor.Position;
            bool down = (GetAsyncKeyState(1) & 0x8000) != 0;
            bool click = down && !held;
            held = down;
            if (!rect.Contains(point)) return;
            int t = (int)elapsed.ElapsedMilliseconds;
            int x = (point.X-rect.X)*10000/rect.Width, y = (point.Y-rect.Y)*10000/rect.Height;
            var last = captured.Points.LastOrDefault();
            if (!click && last != null && last.X == x && last.Y == y && t - last.T < 130) return;
            captured.Points.Add(new PointerSample { T=t, X=x, Y=y, Click=click });
        }

        private void RunBatch(object sender, RoutedEventArgs e)
        {
            if (busy || session != null) return;
            StopPreview();
            busy = true;
            try
            {
                var dialog = new OpenFileDialog
                {
                    Title = "Choose projects or MP4 files to export", Multiselect = true, InitialDirectory = folder,
                    Filter = "Noway Shot projects|*.nowayshot|MP4 files|*.mp4"
                };
                if (dialog.ShowDialog(this) != true) return;
                using (var output = new Forms.FolderBrowserDialog { Description = "Export copies to", SelectedPath = folder })
                {
                    if (output.ShowDialog() != Forms.DialogResult.OK) return;
                    var button = new Button { Content = "Cancel batch", Margin = new Thickness(0,10,0,0) };
                    var header = new TextBlock { Text = "Exporting " + dialog.FileNames.Length + " videos", FontSize = 18, Margin = new Thickness(0,0,0,10) };
                    var log = new TextBox { IsReadOnly = true, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(9),
                        VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
                    var panel = new DockPanel { Margin = new Thickness(18) };
                    DockPanel.SetDock(header,Dock.Top);
                    DockPanel.SetDock(button,Dock.Bottom);
                    panel.Children.Add(header); panel.Children.Add(button); panel.Children.Add(log);
                    var progress = new Window { Owner=this, WindowStartupLocation=WindowStartupLocation.CenterOwner,
                        Width=530, Height=350, Title="Batch export · Noway Shot", Content=panel };
                    using (var source = new CancellationTokenSource())
                    {
                        bool complete = false;
                        progress.Closing += (s,args) => { if (!complete) { args.Cancel = true; source.Cancel(); } };
                        button.Click += (s,args) => { if (complete) progress.Close(); else source.Cancel(); };
                        progress.Loaded += async (s,args) =>
                        {
                            try
                            {
                                int saved = await Batch.Export(dialog.FileNames, output.SelectedPath, source.Token, (n, message) =>
                                {
                                    log.AppendText(message + Environment.NewLine);
                                    log.ScrollToEnd();
                                    header.Text = "Saved " + n + " of " + dialog.FileNames.Length;
                                });
                                header.Text = "Finished   ·   " + saved + " of " + dialog.FileNames.Length + " saved";
                            }
                            catch (OperationCanceledException) { header.Text = "Stopped. Finished videos were kept."; }
                            catch (Exception ex) { log.AppendText(ex.Message); }
                            finally { complete = true; button.Content = "Close"; }
                        };
                        progress.ShowDialog();
                    }
                }
            }
            finally { busy = false; }
        }
    }
}
