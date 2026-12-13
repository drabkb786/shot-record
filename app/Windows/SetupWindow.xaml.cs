using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;

namespace NowayShot
{
    public partial class MainWindow
    {
        private void TestSetup(object sender, RoutedEventArgs args)
        {
            if (busy || session != null || !(CurrentTarget is CaptureTarget target)) return;
            StopPreview();
            busy = true;
            try
            {
                int fps = int.Parse((string)((System.Windows.Controls.ComboBoxItem)Rate.SelectedItem).Tag);
                new SetupWindow(target, folder, fps, Microphone.IsChecked == true, Sound.IsChecked == true,
                    CursorToggle.IsChecked == true, Camera.IsChecked == true ? CameraCorner.SelectedIndex : -1,
                    MicDevice.SelectedItem as Endpoint, OutputDevice.SelectedItem as Endpoint) { Owner = this }.ShowDialog();
            }
            catch (Exception ex) { Report(ex.Message); }
            finally { busy = false; }
        }
    }

    public partial class SetupWindow : Window
    {
        private readonly Recorder recorder = new Recorder();
        private readonly DispatcherTimer tick = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(100) };
        private readonly Stopwatch clock = new Stopwatch();
        private readonly CaptureTarget target;
        private readonly int fps, camera;
        private readonly bool mic, pc, cursor;
        private readonly Endpoint input, output;
        private readonly string directory;
        private bool running, closing, interrupted;
        private string report;
        internal string FilePath { get; private set; }
        internal bool Complete { get; private set; }

        internal SetupWindow(CaptureTarget target, string folder, int fps, bool mic, bool pc, bool cursor,
            int camera, Endpoint input, Endpoint output)
        {
            InitializeComponent();
            this.target = target;
            this.fps = fps;
            this.mic = mic;
            this.pc = pc;
            this.cursor = cursor;
            this.camera = camera;
            this.input = input;
            this.output = output;
            directory = Path.Combine(folder, "Setup tests");
            Height = Math.Min(Height, SystemParameters.WorkArea.Height);
            Width = Math.Min(Width, SystemParameters.WorkArea.Width);
            var area = target.Area;
            var title = area.IsEmpty ? target.Title : $"Area {area.Width} × {area.Height} on {target.Title}";
            CheckResult Row(string label, bool enabled, string source) =>
                new CheckResult(label, enabled ? source : "Disabled", null, enabled ? "ON" : "OFF");
            Readings.ItemsSource = new[]
            {
                Row("Video", true, $"{title}  ·  {fps} fps"),
                Row("Microphone", mic, input?.Name ?? "Windows default"),
                Row("PC audio", pc, output?.Name ?? "Windows default"),
                Row("Saved audio", mic || pc, "Check the sound in the finished MP4"),
                Row("Webcam", camera >= 0, "First available camera")
            };
            Guidance.Text = "Record the selected source and enabled devices. Close private content first. Change inputs in the main window.";
            Location.Text = "Test clips stay on this PC until deleted. Save folder  ·  " + directory;
            Closing += OnClosing;
            recorder.Changed += UpdateState;
            tick.Tick += Tick;
        }

        private void UpdateState(string state)
        {
            if (state == "recording-started")
            {
                clock.Restart();
                tick.Start();
                Guidance.Text = "Move something on screen." + (mic ? " Speak into your mic." : "") +
                    (pc ? " Play a sound on your PC." : "") + (camera >= 0 ? " Move in front of the camera." : "");
                Tick(this, EventArgs.Empty);
            }
            if (state == "recording-stopped")
            {
                tick.Stop();
                Begin.IsEnabled = false;
                Heading.Text = "Checking the saved video…";
            }
        }

        private void Tick(object sender, EventArgs args)
        {
            TimeBar.Value = Math.Min(8, clock.Elapsed.TotalSeconds);
            Heading.Text = $"Recording test  ·  {Math.Ceiling(8 - TimeBar.Value):0} s left";
            if (clock.Elapsed.TotalSeconds > 10 || (clock.ElapsedMilliseconds % 1000 < 110 && Storage.Check(directory) == SpaceStatus.Blocked))
                StopTest();
        }

        private void StopTest()
        {
            interrupted = true;
            tick.Stop();
            Begin.IsEnabled = false;
            Heading.Text = "Stopping…";
            recorder.Stop();
        }

        private async void StartTest(object sender, RoutedEventArgs e)
        {
            if (running) { StopTest(); return; }
            if (Complete) return;
            running = true;
            Heading.Text = "Starting test…";
            Begin.Content = "Stop early";
            Done.IsEnabled = false;
            try
            {
                FilePath = await recorder.Run(target, directory, fps, mic, pc, cursor, input?.Id ?? "",
                    output?.Id ?? "", camera, true);
                Location.Text = "Saved locally  ·  " + FilePath;
                Play.Visibility = Remove.Visibility = Visibility.Visible;
                if (closing) return;
                string engine = await Task.Run(Engine.Prepare);
                string decoded = await Engine.Verify(engine, FilePath, true);
                var results = SetupCheck.Inspect(decoded, recorder.Stats, fps, mic, pc, camera >= 0, interrupted || recorder.SourceEnded);
                Readings.ItemsSource = results;
                report = SetupCheck.Summary(results, fps);
                Copy.Visibility = Visibility.Visible;
                bool needsCheck = results.Any(item => item.Passed == false);
                Heading.Text = needsCheck ? "Review your setup" : "Enabled checks passed";
                Guidance.Text = "Play the test to confirm the picture and sound. Copy results excludes file names, source titles and device names.";
            }
            catch (OperationCanceledException) { Heading.Text = "Test stopped"; }
            catch (Exception ex)
            {
                Heading.Text = "Test incomplete";
                Guidance.Text = ex.Message + " Check device access, free space and source availability.";
                if (File.Exists(recorder.Partial)) Location.Text = "Unfinished test  ·  " + recorder.Partial;
            }
            finally
            {
                tick.Stop();
                running = false;
                Complete = true;
                Begin.Visibility = Visibility.Collapsed;
                Done.IsEnabled = true;
                if (closing) Close();
            }
        }

        private void OnClosing(object sender, CancelEventArgs e)
        {
            if (!running) return;
            e.Cancel = true;
            closing = true;
            if (FilePath == null) StopTest();
        }

        private void CopyResults(object sender, RoutedEventArgs args)
        {
            try { Clipboard.SetText(report); Copy.Content = "Copied"; }
            catch (Exception ex) { Guidance.Text = ex.Message; }
        }

        private void PlayClip(object sender, RoutedEventArgs args)
        {
            try { Process.Start(new ProcessStartInfo(FilePath) { UseShellExecute = true }); }
            catch (Exception ex) { Guidance.Text = ex.Message; }
        }

        private void DeleteClip(object sender, RoutedEventArgs args)
        {
            if (FilePath == null || MessageBox.Show(this, "Delete this test MP4 permanently?", "Delete test clip",
                MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) != MessageBoxResult.Yes) return;
            try
            {
                File.Delete(FilePath);
                Play.Visibility = Remove.Visibility = Visibility.Collapsed;
                Location.Text = "Test clip deleted";
                Guidance.Text = "The readings remain available until you close this window.";
            }
            catch (Exception ex) { Guidance.Text = ex.Message; }
        }

        private void Dismiss(object sender, RoutedEventArgs args) => Close();
    }
}
