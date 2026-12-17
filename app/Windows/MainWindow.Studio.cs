using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace NowayShot
{
    public partial class MainWindow
    {
        private CaptureTarget selectedArea;
        private CaptureTarget CurrentTarget => AreaMode.IsChecked == true ? selectedArea : Targets.SelectedItem as CaptureTarget;
        private CancellationTokenSource preview;
        private CancellationTokenSource restoring;
        private string unfinished;
        private int deviceRequest;
        private bool busy;

        private void UpdateTarget()
        {
            if (Record == null || AreaButton == null || session != null || counting) return;
            bool area = AreaMode.IsChecked == true;
            AreaButton.Visibility = area ? Visibility.Visible : Visibility.Collapsed;
            AreaButton.IsEnabled = Targets.SelectedItem != null;
            var target = CurrentTarget;
            SetupButton.IsEnabled = Record.IsEnabled = PreviewButton.IsEnabled = target != null;
            AreaButton.Content = target == null ? "Select area" : "Change area";
            SourceLabel.Text = target == null ? (area ? "Select an area on the chosen display" : "Choose a source")
                : area ? $"Area   ·   {target.Area.Width} × {target.Area.Height} px   ·   {target.Title.Split('·')[0].Trim()}"
                : target.Title;
            SourceLabel.ToolTip = SourceLabel.Text;
        }

        private void PickArea(object sender, RoutedEventArgs e)
        {
            if (!(Targets.SelectedItem is CaptureTarget screen) || screen.IsWindow || busy) return;
            StopPreview();
            busy = true;
            try
            {
                Hide();
                var picker = new AreaPicker(screen.Bounds);
                if (picker.ShowDialog() == true) selectedArea = screen.WithArea(picker.Selection);
            }
            catch (Exception ex) { Show(); Report(ex.Message); }
            finally
            {
                Show();
                Activate();
                busy = false;
                UpdateTarget();
            }
        }

        private static string Device(ComboBox box) => (box.SelectedItem as Endpoint)?.Id ?? "";

        private static void FillDevices(ComboBox box, IEnumerable<Endpoint> devices, CheckBox toggle, bool input)
        {
            string previous = Device(box);
            var items = new[] { new Endpoint("Windows default", "", input) }.Concat(devices).ToList();
            box.ItemsSource = items;
            var match = items.FirstOrDefault(d => d.Id == previous);
            if (match == null) toggle.IsChecked = false;
            box.SelectedItem = match ?? items[0];
        }

        private async void LoadDevices()
        {
            int request = ++deviceRequest;
            if (MicDevice.Items.Count == 0)
            {
                FillDevices(MicDevice, Enumerable.Empty<Endpoint>(), Microphone, true);
                FillDevices(OutputDevice, Enumerable.Empty<Endpoint>(), Sound, false);
            }
            try
            {
                var list = await Media.Devices();
                if (request != deviceRequest || session != null) return;
                FillDevices(MicDevice, list.Where(d => d.Input), Microphone, true);
                FillDevices(OutputDevice, list.Where(d => !d.Input), Sound, false);
            }
            catch (Exception)
            {
                if (request == deviceRequest && session == null)
                    Hint.Text = "Audio device list unavailable. Refresh to try again.";
            }
        }

        private void StopPreview()
        {
            var prior = preview;
            if (prior == null) return;
            preview = null;
            prior.Cancel();
            Monitor.Source = null;
            Monitor.Visibility = Visibility.Collapsed;
            Standby.Visibility = Visibility.Visible;
            PreviewButton.Content = "Live preview";
            Status.Text = "READY";
        }

        private void ChangeCursor(object sender, RoutedEventArgs e) => StopPreview();

        private async void TogglePreview(object sender, RoutedEventArgs e)
        {
            if (preview != null) { StopPreview(); return; }
            if (busy || session != null || !(CurrentTarget is CaptureTarget target)) return;
            using (var source = new CancellationTokenSource())
            {
                preview = source;
                PreviewButton.Content = "End preview";
                Status.Text = "CONNECTING";
                try
                {
                    await Media.Preview(target, CursorToggle.IsChecked == true, bytes =>
                    {
                        if (preview != source) return;
                        var photo = new BitmapImage();
                        using (var frame = new MemoryStream(bytes))
                        {
                            photo.BeginInit();
                            photo.CacheOption = BitmapCacheOption.OnLoad;
                            photo.StreamSource = frame;
                            photo.EndInit();
                        }
                        photo.Freeze();
                        Monitor.Source = photo;
                        Standby.Visibility = Visibility.Collapsed;
                        Monitor.Visibility = Visibility.Visible;
                        Status.Text = "PREVIEW";
                    }, source.Token);
                }
                catch (Exception ex)
                {
                    if (preview == source) { StopPreview(); Report(ex.Message); }
                }
                finally { if (preview == source) StopPreview(); }
            }
        }

        private void Remember(string file)
        {
            lastVideo = file;
            FooterDetail.Text = file == null ? "No recordings yet" : Path.GetFileName(file);
            FooterDetail.ToolTip = file;
            Edit.Visibility = Play.Visibility = file == null ? Visibility.Collapsed : Visibility.Visible;
        }

        private void ScanFolder()
        {
            unfinished = null;
            Remember(null);
            RecoveryButton.Content = "Recover";
            if (!Directory.Exists(folder)) return;
            try
            {
                var files = new DirectoryInfo(folder).EnumerateFiles("Noway Shot *.mp4")
                    .Where(f => ShotProject.IsMp4(f.Name)).OrderByDescending(f => f.LastWriteTimeUtc).ToList();
                Remember(files.FirstOrDefault(f => !f.Name.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase))?.FullName);
                var partials = files.Where(f => f.Name.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase) &&
                    !File.Exists(Recovery.Destination(f.FullName))).ToList();
                if (partials.Count > 0)
                {
                    unfinished = partials[0].FullName;
                    RecoveryButton.Content = "Recover (" + partials.Count + ")";
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private async void Recover(object sender, RoutedEventArgs e)
        {
            if (busy || session != null) return;
            StopPreview();
            var dialog = new OpenFileDialog
            {
                Title = "Recover an unfinished recording",
                Filter = "Unfinished recording|*.partial.mp4",
                InitialDirectory = folder, FileName = unfinished ?? ""
            };
            if (dialog.ShowDialog(this) != true) return;
            busy = true;
            restoring = new CancellationTokenSource();
            Settings.IsEnabled = Advanced.IsEnabled = ScrollShot.IsEnabled = Record.IsEnabled = PreviewButton.IsEnabled = false;
            ChooseButton.IsEnabled = Recent.IsEnabled = LibraryButtons.IsEnabled = false;
            Status.Text = "RECOVERING";
            try
            {
                string video = await Recovery.Restore(dialog.FileName, restoring.Token);
                ScanFolder();
                Remember(video);
                Hint.Text = "Recovered a copy. The unfinished file is unchanged.";
                try { ShotProject.New(video).Save(); }
                catch (Exception ex) { Report("Video recovered. Project could not be saved. " + ex.Message); }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { Report(ex.Message); }
            finally
            {
                restoring.Dispose();
                restoring = null;
                busy = false;
                Settings.IsEnabled = Advanced.IsEnabled = ScrollShot.IsEnabled = ChooseButton.IsEnabled = Recent.IsEnabled = LibraryButtons.IsEnabled = true;
                Status.Text = "READY";
                UpdateTarget();
                if (closeAfter) Close();
            }
        }

        private void Browse(object sender, RoutedEventArgs e)
        {
            StopPreview();
            var dialog = new OpenFileDialog
            {
                Title = "Open a recording or project", InitialDirectory = folder,
                Filter = "Noway Shot projects and MP4 videos|*.nowayshot;*.mp4|Projects|*.nowayshot|Videos|*.mp4"
            };
            if (dialog.ShowDialog(this) == true) OpenEditor(dialog.FileName);
        }

        private void EditLast(object sender, RoutedEventArgs e) => OpenEditor(lastVideo);

        private void OpenEditor(string path)
        {
            if (busy || session != null) return;
            StopPreview();
            busy = true;
            try
            {
                if (path.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Use Recover first to create a playable copy.");
                var window = new EditorWindow(ShotProject.Open(path)) { Owner = this };
                window.ShowDialog();
            }
            catch (Exception ex) { Report(ex.Message); }
            finally { busy = false; }
        }
    }
}
