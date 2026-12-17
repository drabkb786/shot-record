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
                if (w.ToInt32() == MicId) ToggleSound(true);
                if (w.ToInt32() == PcId) ToggleSound(false);
                if (w.ToInt32() == ReplayId) SaveReplay();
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
            var sources = CaptureTarget.List(WindowMode.IsChecked == true || GameMode.IsChecked == true);
            Targets.ItemsSource = sources;
            Targets.SelectedItem = sources.FirstOrDefault(t => t.Handle == previous?.Handle && t.Title == previous?.Title)
                                      ?? (GameMode.IsChecked==true ? null : sources.FirstOrDefault());
            UpdateTarget();
            Hint.Text = sources.Count == 0 ? "Open or restore a window, then refresh the list." : shortcuts;
        }

        private void SourceChanged(object sender, RoutedEventArgs e)
        {
            if (!IsLoaded) return;
            RefreshTargets();
            if (GameMode.IsChecked==true)
            {
                Targets.SelectedIndex=-1;
                Rate.SelectedIndex=2;
                plan.Replay=30;
                MinimizeOnStart.IsChecked=true;
                Hint.Text="Choose a visible windowed or borderless game · 60 fps target · 30s replay";
            }
            DescribePlan();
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
            if (counter!=null) counter.Text=Clock.Text;
            if (current.Started && !current.Stopping && dividing==null && plan.Due(time)) Stop();
            if (current.Started && !current.Stopping && ++diskInterval % 5 == 0 &&
                Storage.Check(folder) == SpaceStatus.Blocked)
            {
                lowSpace = true;
                Stop();
            }
        }

        private void SetUI(string state, bool active, bool saving = false)
        {
            Status.Text = state;
            Advanced.IsEnabled=ScrollShot.IsEnabled=Settings.IsEnabled = !active;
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
            if (barPause!=null) { barPause.Content=Pause.Content; barPause.IsEnabled=Pause.IsEnabled; }
            if (!active) DescribePlan();
            Signal.Fill = paused ? Brushes.Gold : active ? Brushes.Salmon : Brushes.Turquoise;
            Title = active ? state + "  ·  Noway Shot" : "Noway Shot";
            Hint.Text = shortcuts;
        }

        private void SessionChanged(string kind)
        {
            if (session == null) return;
            if (kind == "recording-stopped")
            {
                secondary?.Stop();
                EndControls();
                elapsed.Stop();
                SetUI("CHECKING VIDEO", true, true);
                return;
            }
            if (session.Stopping) return;
            pendingPause = false;
            if (session.Paused) elapsed.Stop(); else elapsed.Start();
            SetUI(session.Paused ? "PAUSED" : "RECORDING", true);
            lastPacket=null;
            if (kind=="recording-started")
            {
                Hint.Text=$"{session.Width} × {session.Height}  ·  {plan.Rate} fps target  ·  "+shortcuts;
                try { ShowControls(); }
                catch(Exception ex) { EndControls(); Hint.Text="Use recorder controls. "+ex.Message; }
            }
        }

        private async void RecordClicked(object sender, RoutedEventArgs e)
        {
            if (dividing!=null) { dividing.Cancel(); return; }
            if (counting) { counting = false; Record.IsEnabled = false; return; }
            if (!Record.IsEnabled) return;
            if (session != null) { Stop(); return; }
            if (busy || !(CurrentTarget is CaptureTarget target)) return;
            StopPreview();
            int fps = int.Parse((string)((ComboBoxItem)Rate.SelectedItem).Tag);
            if (Storage.Check(folder) == SpaceStatus.Warn &&
                MessageBox.Show(this, "Less than 2 GB free. Record here anyway?", "Low disk space",
                    MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            plan.Rate=fps;
            if (plan.Second!=null && (RecordingOptions.Same(target,plan.Second) || !plan.Second.Available()))
            {
                Report("Choose a different, available second source in Recording options.");
                return;
            }
            if (!await WaitForStart()) return;
            if (!target.Available() || plan.Second?.Available()==false || Storage.Check(folder)==SpaceStatus.Blocked)
            {
                Report("Check both sources and free disk space before starting.");
                return;
            }
            lowSpace = pendingPause = false;
            diskInterval = 0;
            if (MinimizeOnStart.IsChecked == true) WindowState = WindowState.Minimized;
            session = new Recorder();
            session.Changed += SessionChanged;
            session.Message=message=>Hint.Text=message;
            elapsed.Reset();
            Clock.Text = "00:00:00";
            SetUI("STARTING", true);
            timer.Start();
            captured = new Effects();
            held = true;
            if (TrackCursor.IsChecked == true || plan.Keys || plan.Pointer) pointerTimer.Start();
            string state = "READY", error = null, warning = null;
            try
            {
                if (plan.Second!=null)
                {
                    secondary=new Recorder();
                    otherRun=OtherSource(plan.Second,fps);
                }
                lastVideo = await session.Run(target, folder, fps, Microphone.IsChecked == true,
                    Sound.IsChecked == true, CursorToggle.IsChecked == true, Device(MicDevice), Device(OutputDevice),
                    Camera.IsChecked == true ? CameraCorner.SelectedIndex : -1,plan:plan);
                secondary?.Stop();
                string extra=null;
                if (otherRun!=null)
                {
                    try { extra=await otherRun; }
                    catch(Exception ex) { error="Second source stopped. "+ex.Message; }
                }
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
                int expected=plan.Stems ? (Microphone.IsChecked==true ? 1:0)+(Sound.IsChecked==true ? 1:0) : 0;
                warning=string.Join(" · ",new[]{session.TrackError,session.CameraError,warning,error}.Where(v=>!string.IsNullOrEmpty(v)));
                var take=Take.Build(session,lastVideo,fps,secondary,extra,expected,warning);
                var note=Path.ChangeExtension(lastVideo,".take.json");
                try { take.Save(note); }
                catch(Exception ex) { error="Video saved. Could not save timing report. "+ex.Message; }
                if (plan.PartSeconds>0 && !lowSpace)
                {
                    using (dividing=new System.Threading.CancellationTokenSource())
                    {
                        try
                        {
                            RecordText.Text="Cancel split";
                            Record.IsEnabled=true;
                            await plan.Split(lastVideo,dividing.Token,n=>Status.Text="CREATING PART "+n);
                        }
                        catch(OperationCanceledException) { warning="Splitting cancelled. Original kept."; }
                        catch(Exception ex) { error="Original saved. "+ex.Message; }
                    }
                    dividing=null;
                }
                if (string.IsNullOrEmpty(warning))
                    warning=$"{take.width} × {take.height}  ·  {take.frames} frames  ·  {take.missedSlots} estimated missed slots";
                if (inStudio)
                {
                    try
                    {
                        File.WriteAllLines(Path.Combine(studioSession, "take.txt"),
                            new[] { lastVideo, session.CameraFile ?? "", take.warning?.Replace("\n"," ").Replace("\r"," ") ?? "" });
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
                EndControls();
                secondary?.Stop();
                if (otherRun!=null && state!="SAVED")
                {
                    try { var other=await otherRun; error=(error??"")+" Second recording saved at "+other; }
                    catch (Exception ex) { if (error==null) error=ex.Message; }
                }
                otherRun=null;
                secondary=null;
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
            EndControls();
            secondary?.Stop();
            session.Stop();
            SetUI("SAVING", true, true);
        }

        private void PauseClicked(object sender, RoutedEventArgs e)
        {
            if (session == null || !Pause.IsEnabled || pendingPause) return;
            pendingPause = true;
            Pause.IsEnabled = false;
            if (barPause!=null) barPause.IsEnabled=false;
            secondary?.Send(session.Paused ? "resume" : "pause");
            session.TogglePause();
        }

        private void ClosingWindow(object sender, CancelEventArgs e)
        {
            StopPreview();
            counting = false;
            dividing?.Cancel();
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
                Content = new TextBox { Text = "Noway Shot Studio 2.0.0 Alpha 4  •  Windows x64\n\n" + Engine.Notices(),
                    IsReadOnly = true, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(18),
                    VerticalScrollBarVisibility = ScrollBarVisibility.Auto }
            }.ShowDialog();
        }

        [DllImport("user32.dll")] private static extern bool IsWindowEnabled(IntPtr window);
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr h, int id, uint modifiers, uint vk);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr h, int id);
    }
}
