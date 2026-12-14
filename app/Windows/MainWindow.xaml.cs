using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace NowayShot
{
    public partial class MainWindow : Window
    {
        private const int ToggleId = 141, PauseId = 142;
        private readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
        private readonly Stopwatch elapsed = new Stopwatch();
        private readonly string preferences = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Noway Shot", "folder.txt");
        private IntPtr hwnd;
        private Recorder session;
        private string folder;
        private string lastVideo;
        private string shortcuts;
        private bool closeAfter;
        private bool counting;
        private string studioSession;
        private bool inStudio => studioSession != null;
        private bool pendingPause;
        private bool lowSpace;
        private int diskInterval;

        public MainWindow()
        {
            InitializeComponent();
            string token = Environment.GetEnvironmentVariable("NOWAY_STUDIO_SESSION");
            if (Guid.TryParseExact(token, "N", out var guid))
            {
                var dir = Path.Combine(Path.GetTempPath(), "NowayStudio-" + guid.ToString("N"));
                if (Directory.Exists(dir))
                {
                    studioSession = dir;
                    CameraCorner.Items.Add(new ComboBoxItem { Content = "Separate track" });
                    CameraCorner.SelectedIndex = 4;
                    StudioHint.Visibility = Visibility.Visible;
                    Countdown.IsChecked = true;
                    MinimizeOnStart.IsChecked = true;
                }
            }
            Width = Math.Min(Width, SystemParameters.WorkArea.Width);
            Height = Math.Min(Height, SystemParameters.WorkArea.Height);
            folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyVideos), "Noway Shot");
            try
            {
                if (File.Exists(preferences))
                {
                    string saved = File.ReadAllText(preferences);
                    if (Path.IsPathRooted(saved) && Directory.Exists(saved)) folder = saved;
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            SetFolderLabel();
            timer.Tick += Tick;
            pointerTimer.Tick += SamplePointer;
            Closing += ClosingWindow;
            SourceInitialized += Setup;
            Closed += (s, e) => { UnregisterHotKey(hwnd, ToggleId); UnregisterHotKey(hwnd, PauseId); };
        }

        private void Setup(object sender, EventArgs e)
        {
            hwnd = new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(hwnd).AddHook(Shortcut);
            bool toggle = RegisterHotKey(hwnd, ToggleId, 0x4006, 0x78);
            bool pause = RegisterHotKey(hwnd, PauseId, 0x4006, 0x79);
            shortcuts = (toggle ? "Ctrl + Shift + F9   Start / stop" : "Start shortcut unavailable") +
                (pause ? "       Ctrl + Shift + F10   Pause" : "       Pause shortcut unavailable");
            Hint.Text = shortcuts;
            RefreshTargets();
            LoadDevices();
            ScanFolder();
        }

        private IntPtr Shortcut(IntPtr handle, int msg, IntPtr w, IntPtr l, ref bool handled)
        {
            if (msg == 0x0312 && IsEnabled && IsVisible && IsWindowEnabled(hwnd) && !busy)
            {
                if (w.ToInt32() == ToggleId && Record.IsEnabled) RecordClicked(this, null);
                if (w.ToInt32() == PauseId && Pause.IsEnabled) PauseClicked(this, null);
                handled = true;
            }
            return IntPtr.Zero;
        }

        private void RefreshTargets()
        {
            StopPreview();
            selectedArea = null;
            var previous = Targets.SelectedItem as CaptureTarget;
            var sources = CaptureTarget.List(WindowMode.IsChecked == true);
            Targets.ItemsSource = sources;
            Targets.SelectedItem = sources.FirstOrDefault(t => t.Handle == previous?.Handle && t.Title == previous?.Title)
                                      ?? sources.FirstOrDefault();
            UpdateTarget();
            Hint.Text = sources.Count == 0 ? "Open or restore a window, then refresh the list." : shortcuts;
        }

        private void SourceChanged(object sender, RoutedEventArgs e)
        {
            if (IsLoaded) RefreshTargets();
        }

        private void Selection(object sender, SelectionChangedEventArgs e)
        {
            StopPreview();
            selectedArea = null;
            UpdateTarget();
            Targets.ToolTip = Targets.SelectedItem?.ToString();
        }

        private void Reload(object sender, RoutedEventArgs e) { RefreshTargets(); LoadDevices(); }

        private void SetFolderLabel()
        {
            DirectoryLabel.Text = folder;
            DirectoryLabel.ToolTip = folder;
        }

        private void ChooseFolder(object sender, RoutedEventArgs e)
        {
            StopPreview();
            using (var picker = new Forms.FolderBrowserDialog { Description = "Choose a recording folder", SelectedPath = folder })
            {
                busy = true;
                try { if (picker.ShowDialog() != Forms.DialogResult.OK) return; }
                finally { busy = false; }
                folder = picker.SelectedPath;
                ScanFolder();
                SetFolderLabel();
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(preferences));
                    File.WriteAllText(preferences, folder);
                }
                catch (Exception ex) { Report("Folder chosen for this session only. " + ex.Message); }
            }
        }

        private void Tick(object sender, EventArgs e)
        {
            var current = session;
            if (current == null) return;
            var time = elapsed.Elapsed;
            Clock.Text = $"{(int)time.TotalHours:00}:{time.Minutes:00}:{time.Seconds:00}";
            if (current.Started && !current.Stopping && ++diskInterval % 25 == 0 &&
                Storage.Check(folder) == SpaceStatus.Blocked)
            {
                lowSpace = true;
                Stop();
            }
        }

        private void SetUI(string state, bool active, bool saving = false)
        {
            Status.Text = state;
            Settings.IsEnabled = !active;
            Settings.Opacity = active ? .66 : 1;
            Record.IsEnabled = !saving && (active || CurrentTarget != null);
            LibraryButtons.IsEnabled = Recent.IsEnabled = ChooseButton.IsEnabled = !active;
            SetupButton.IsEnabled = PreviewButton.IsEnabled = !active && CurrentTarget != null;
            RecordText.Text = saving ? "Saving video…" : active ? "Stop recording" : "Start recording";
            RecordMark.CornerRadius = new CornerRadius(active ? 2 : 7);
            Pause.Visibility = active ? Visibility.Visible : Visibility.Collapsed;
            Pause.IsEnabled = active && !saving && !pendingPause && session?.Started == true;
            bool paused = session?.Paused == true;
            Pause.Content = paused ? "Resume" : "Pause";
            Signal.Fill = paused ? Brushes.Gold : active ? Brushes.Salmon : Brushes.Turquoise;
            Title = active ? state + "  ·  Noway Shot" : "Noway Shot";
            Hint.Text = shortcuts;
        }

        private void SessionChanged(string kind)
        {
            if (session == null) return;
            if (kind == "recording-stopped")
            {
                elapsed.Stop();
                SetUI("CHECKING VIDEO", true, true);
                return;
            }
            if (session.Stopping) return;
            pendingPause = false;
            if (session.Paused) elapsed.Stop(); else elapsed.Start();
            SetUI(session.Paused ? "PAUSED" : "RECORDING", true);
        }

        private async void RecordClicked(object sender, RoutedEventArgs e)
        {
            if (counting) { counting = false; Record.IsEnabled = false; return; }
            if (!Record.IsEnabled) return;
            if (session != null) { Stop(); return; }
            if (busy || !(CurrentTarget is CaptureTarget target)) return;
            StopPreview();
            int fps = int.Parse((string)((ComboBoxItem)Rate.SelectedItem).Tag);
            if (Storage.Check(folder) == SpaceStatus.Warn &&
                MessageBox.Show(this, "Less than 2 GB free. Record here anyway?", "Low disk space",
                    MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            if (Countdown.IsChecked == true)
            {
                counting = true;
                Settings.IsEnabled = ChooseButton.IsEnabled = LibraryButtons.IsEnabled = Recent.IsEnabled = PreviewButton.IsEnabled = false;
                RecordText.Text = "Cancel countdown";
                for (int step = 3; step > 0 && counting; step--)
                {
                    Clock.Text = "00:00:0" + step;
                    Status.Text = "GET READY";
                    await System.Threading.Tasks.Task.Delay(1000);
                }
                bool cancelled = !counting;
                counting = false;
                SetUI("READY", false);
                Clock.Text = "00:00:00";
                if (cancelled || !IsLoaded) return;
            }
            lowSpace = pendingPause = false;
            diskInterval = 0;
            if (MinimizeOnStart.IsChecked == true) WindowState = WindowState.Minimized;
            session = new Recorder();
            session.Changed += SessionChanged;
            elapsed.Reset();
            Clock.Text = "00:00:00";
            SetUI("STARTING", true);
            timer.Start();
            captured = new Effects();
            held = true;
            if (TrackCursor.IsChecked == true) pointerTimer.Start();
            string state = "READY", error = null, warning = null;
            try
            {
                lastVideo = await session.Run(target, folder, fps, Microphone.IsChecked == true,
                    Sound.IsChecked == true, CursorToggle.IsChecked == true, Device(MicDevice), Device(OutputDevice),
                    Camera.IsChecked == true ? CameraCorner.SelectedIndex : -1);
                state = "SAVED";
                warning = session.Stats?.Warning(Microphone.IsChecked == true, Sound.IsChecked == true,
                    Camera.IsChecked == true, elapsed.ElapsedMilliseconds);
                pointerTimer.Stop();
                Remember(lastVideo);
                try
                {
                    var project = ShotProject.New(lastVideo);
                    captured.Follow = captured.Points.Any(p => p.Click);
                    captured.Halo = captured.Points.Count > 0;
                    project.Style = captured;
                    await System.Threading.Tasks.Task.Run(project.Save);
                }
                catch (Exception ex) { error = "Video saved. Could not save its project. " + ex.Message; }
                if (inStudio)
                {
                    try
                    {
                        File.WriteAllLines(Path.Combine(studioSession, "take.txt"),
                            new[] { lastVideo, session.CameraFile ?? "", session.CameraError ?? warning ?? "" });
                        closeAfter = true;
                    }
                    catch (IOException ex) { error = "Recording saved. Import it from your folder. " + ex.Message; }
                    catch (UnauthorizedAccessException ex) { error = ex.Message; }
                }
            }
            catch (OperationCanceledException) { state = "CANCELLED"; }
            catch (Exception ex)
            {
                state = "RECORDING FAILED";
                error = ex.Message;
                if (error.IndexOf("WASAPI", StringComparison.OrdinalIgnoreCase) >= 0)
                    error += "\nCheck Windows audio devices and microphone access, or turn off the unavailable audio input.";
                if (File.Exists(session.Partial)) error += "\nAn unfinished file was kept at\n" + session.Partial;
            }
            finally
            {
                elapsed.Stop();
                timer.Stop();
                pointerTimer.Stop();
                captured = null;
                bool sourceEnded = session.SourceEnded;
                session.Changed -= SessionChanged;
                session = null;
                SetUI(state, false);
                if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
                if (warning != null) Hint.Text = warning;
                if (sourceEnded)
                {
                    selectedArea = null;
                    Targets.SelectedIndex = -1;
                    Hint.Text = "Source closed, minimized or resized. Recording stopped. Refresh to select a source.";
                }
                if (lowSpace) Hint.Text = "Stopped automatically because disk space was low.";
            }
            if (error != null) { ScanFolder(); Report(error); }
            if (closeAfter) Close();
        }

        private void Stop()
        {
            if (session == null || session.Stopping) return;
            elapsed.Stop();
            session.Stop();
            SetUI("SAVING", true, true);
        }

        private void PauseClicked(object sender, RoutedEventArgs e)
        {
            if (session == null || !Pause.IsEnabled || pendingPause) return;
            pendingPause = true;
            Pause.IsEnabled = false;
            session.TogglePause();
        }

        private void ClosingWindow(object sender, CancelEventArgs e)
        {
            StopPreview();
            counting = false;
            if (restoring != null) { restoring.Cancel(); e.Cancel = true; closeAfter = true; return; }
            if (session == null) return;
            e.Cancel = true;
            closeAfter = true;
            Stop();
        }

        private void PlayClicked(object sender, RoutedEventArgs e)
        {
            try
            {
                if (!File.Exists(lastVideo)) throw new FileNotFoundException("The recording was moved or deleted.");
                Process.Start(new ProcessStartInfo(lastVideo) { UseShellExecute = true });
            }
            catch (Exception ex) { Report(ex.Message); }
        }

        private void OpenLocation(object sender, RoutedEventArgs e)
        {
            try
            {
                Directory.CreateDirectory(folder);
                Process.Start(new ProcessStartInfo("explorer.exe", "\"" + folder + "\"") { UseShellExecute = false });
            }
            catch (Exception ex) { Report(ex.Message); }
        }

        private void Report(string text) =>
            MessageBox.Show(this, text, "Noway Shot", MessageBoxButton.OK, MessageBoxImage.Warning);

        private void ShowAbout(object sender, RoutedEventArgs e)
        {
            StopPreview();
            new Window
            {
                Owner = this, Title = "About Noway Shot", Width = 510, Height = 440,
                WindowStartupLocation = WindowStartupLocation.CenterOwner,
                Content = new TextBox { Text = "Noway Shot Studio 1.0.0 Beta 1  •  Windows x64\n\n" + Engine.Notices(),
                    IsReadOnly = true, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(18),
                    VerticalScrollBarVisibility = ScrollBarVisibility.Auto }
            }.ShowDialog();
        }

        [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr h, int id, uint modifiers, uint vk);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr h, int id);
    }
}
