using System;
using System.ComponentModel;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace NowayShot
{
    public partial class EditorWindow : Window
    {
        private readonly ShotProject project;
        private readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(45) };
        private long length;
        private long savedStart;
        private long savedEnd;
        private bool tracking;
        private bool available;
        private bool silent;
        private bool animating;
        private CancellationTokenSource frames;
        private bool closed;
        private bool closeRequested;
        private CancellationTokenSource encoding;

        internal EditorWindow(ShotProject project)
        {
            this.project = project;
            InitializeComponent();
            Width = Math.Min(Width, SystemParameters.WorkArea.Width);
            Height = Math.Min(Height, SystemParameters.WorkArea.Height);
            FileLabel.Text = Path.GetFileName(project.Source);
            FileLabel.ToolTip = project.Source;
            timer.Tick += FollowPlayer;
            Loaded += LoadVideo;
            Closing += ClosingEditor;
            Closed += (s, e) => { closed = true; CancelFrames(); timer.Stop(); Player.Close(); };
        }

        private static string Stamp(long ms)
        {
            var time = TimeSpan.FromMilliseconds(ms);
            return $"{(int)time.TotalHours:00}:{time.Minutes:00}:{time.Seconds:00}.{time.Milliseconds:000}";
        }

        private async void LoadVideo(object sender, RoutedEventArgs e)
        {
            try
            {
                long total = await Media.Duration(project.Source);
                if (closed) return;
                if (project.End == 0) project.End = total;
                if (project.End > total || project.Start >= project.End)
                    throw new InvalidDataException("The saved range exceeds the length of this recording.");
                savedStart = project.Start;
                savedEnd = project.End;
                Timeline.Maximum = total;
                length = total;
                Controls.IsEnabled = Render.IsEnabled = Save.IsEnabled = true;
                MoveTo(savedStart);
                UpdateRange();
                InitEffects();
                if (StyleData.Active) { UseFrames(); return; }
                Player.Source = new Uri(project.Source);
                Player.Play();
                await Task.Delay(2000);
                if (!available && !silent && !closed) UseFrames();
            }
            catch (Exception ex)
            {
                if (closed) return;
                PlayerStatus.Text = "Cannot open this recording. " + ex.Message;
                Note.Text = "Open a playable MP4 with Windows media support installed.";
            }
        }

        private void Opened(object sender, RoutedEventArgs e)
        {
            if (closed || silent) return;
            available = Playback.IsEnabled = true;
            PlayerStatus.Visibility = Visibility.Collapsed;
            Player.Pause();
            Player.Position = TimeSpan.FromMilliseconds(Timeline.Value);
        }

        private void Failed(object sender, ExceptionRoutedEventArgs e)
        {
            if (!closed && length > 0) UseFrames();
        }

        internal void UseFrames()
        {
            if (silent) return;
            silent = true;
            available = false;
            timer.Stop();
            Player.Close();
            Frame.Visibility = MutedHint.Visibility = Visibility.Visible;
            Playback.Content = "Play";
            Playback.IsEnabled = false;
            DisplayFrames(false);
        }

        private void CancelFrames()
        {
            var prior = frames;
            frames = null;
            animating = false;
            prior?.Cancel();
        }

        private async void DisplayFrames(bool play)
        {
            CancelFrames();
            using (var source = new CancellationTokenSource())
            {
                frames = source;
                animating = play;
                Playback.Content = play ? "Pause" : "Play";
                long start = Math.Min(Position, Math.Max(0, length - 50));
                try
                {
                    if (!play) await Task.Delay(120, source.Token);
                    await Media.Frames(project.Source, start, play ? project.End : start, (at, pixels) =>
                    {
                        if (frames != source) return;
                        var photo = new BitmapImage();
                        using (var input = new MemoryStream(pixels))
                        {
                            photo.BeginInit();
                            photo.CacheOption = BitmapCacheOption.OnLoad;
                            photo.StreamSource = input;
                            photo.EndInit();
                        }
                        photo.Freeze();
                        Frame.Source = photo;
                        ShowPickFrame();
                        PlayerStatus.Visibility = Visibility.Collapsed;
                        Playback.IsEnabled = true;
                        if (play)
                        {
                            tracking = true;
                            Timeline.Value = at;
                            tracking = false;
                            UpdatePosition();
                        }
                    }, source.Token, picking == 0 ? StyleData : null);
                    if (play && frames == source)
                    {
                        tracking = true;
                        Timeline.Value = project.End;
                        tracking = false;
                        UpdatePosition();
                    }
                }
                catch (Exception ex)
                {
                    if (frames == source)
                    {
                        PlayerStatus.Text = "Preview unavailable. You can still set times and export.";
                        PlayerStatus.ToolTip = ex.Message;
                        PlayerStatus.Visibility = Visibility.Visible;
                        Frame.Source = null;
                        Playback.IsEnabled = false;
                    }
                }
                finally
                {
                    if (frames == source)
                    {
                        Playback.Content = "Play";
                        animating = false;
                        frames = null;
                    }
                }
            }
        }

        private void UpdateRange()
        {
            Before.Width = new GridLength(project.Start, GridUnitType.Star);
            Inside.Width = new GridLength(project.End - project.Start, GridUnitType.Star);
            After.Width = new GridLength(length - project.End, GridUnitType.Star);
            InTime.Content = Stamp(project.Start);
            OutTime.Content = Stamp(project.End);
            LengthLabel.Text = "Keep  " + Stamp(project.End - project.Start);
            Title = (Dirty ? "* " : "") + "Edit recording · Noway Shot";
            UpdatePosition();
        }

        private bool Dirty => length > 0 && (edited || savedStart != project.Start || savedEnd != project.End);
        private long Position => (long)Math.Round(Timeline.Value);

        private void UpdatePosition()
        {
            TimeLabel.Text = Stamp(Position) + " / " + Stamp(length);
            MarkIn.IsEnabled = project.End - Position >= 100;
            MarkOut.IsEnabled = Position - project.Start >= 100;
        }

        private void MoveTo(long ms)
        {
            tracking = true;
            Timeline.Value = Math.Max(0, Math.Min(ms, length));
            tracking = false;
            if (available) Player.Position = TimeSpan.FromMilliseconds(Position);
            else if (silent) DisplayFrames(false);
            UpdatePosition();
        }

        private void Seek(object sender, RoutedPropertyChangedEventArgs<double> e)
        {
            if (tracking || length == 0) return;
            PauseVideo();
            if (available) Player.Position = TimeSpan.FromMilliseconds(Position);
            else if (silent) DisplayFrames(false);
            UpdatePosition();
        }

        private void FollowPlayer(object sender, EventArgs e)
        {
            long ms = (long)Player.Position.TotalMilliseconds;
            if (ms >= project.End) { Ended(this, null); return; }
            tracking = true;
            Timeline.Value = ms;
            tracking = false;
            UpdatePosition();
        }

        private void PauseVideo()
        {
            if (animating) CancelFrames();
            if (available) Player.Pause();
            timer.Stop();
            Playback.Content = "Play";
        }

        private void Ended(object sender, RoutedEventArgs e)
        {
            if (!available) return;
            PauseVideo();
            MoveTo(project.End);
        }

        private void Toggle(object sender, RoutedEventArgs e)
        {
            if (!available && !silent) return;
            if (animating || timer.IsEnabled) { PauseVideo(); return; }
            if (Position < project.Start || Position >= project.End) MoveTo(project.Start);
            if (silent) { DisplayFrames(true); return; }
            Player.Play();
            timer.Start();
            Playback.Content = "Pause";
        }

        private void GoStart(object sender, RoutedEventArgs e) { PauseVideo(); MoveTo(project.Start); }
        private void GoEnd(object sender, RoutedEventArgs e) { PauseVideo(); MoveTo(project.End); }
        private void SetStart(object sender, RoutedEventArgs e) { PauseVideo(); project.Start = Position; UpdateRange(); }
        private void SetEnd(object sender, RoutedEventArgs e) { PauseVideo(); project.End = Position; UpdateRange(); }

        private void Reset(object sender, RoutedEventArgs e)
        {
            PauseVideo();
            project.Start = 0;
            project.End = length;
            MoveTo(0);
            UpdateRange();
        }

        private bool SaveProject()
        {
            try
            {
                project.Save();
                edited = false;
                savedStart = project.Start;
                savedEnd = project.End;
                Note.Text = "Saved " + Path.GetFileName(project.FileName);
                UpdateRange();
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "Could not save project", MessageBoxButton.OK, MessageBoxImage.Warning);
                return false;
            }
        }

        private void SaveClicked(object sender, RoutedEventArgs e) => SaveProject();

        private async void Export(object sender, RoutedEventArgs e)
        {
            if (encoding != null) { encoding.Cancel(); Render.IsEnabled = false; return; }
            PauseVideo();
            if (picking != 0) CancelPlacement(this, null);
            var picker = new SaveFileDialog
            {
                AddExtension = true, DefaultExt = ".mp4", Filter = "MP4 video|*.mp4",
                FileName = Path.GetFileNameWithoutExtension(project.Source) + " - edited.mp4",
                InitialDirectory = Path.GetDirectoryName(project.Source), OverwritePrompt = false
            };
            if (picker.ShowDialog(this) != true) return;
            if (!ShotProject.IsMp4(picker.FileName) || Media.Reserved(picker.FileName))
            {
                Note.Text = "Choose a new MP4 file name to keep existing videos intact.";
                return;
            }
            await ExportTo(picker.FileName);
        }

        internal async Task<bool> ExportTo(string file)
        {
            encoding = new CancellationTokenSource();
            var source = encoding;
            ToolsPanel.IsEnabled = Controls.IsEnabled = Save.IsEnabled = false;
            Render.Content = "Cancel export";
            Progress.Value = 0;
            Progress.Visibility = Visibility.Visible;
            Note.Text = "Exporting selection…";
            try
            {
                var progress = new Progress<int>(p =>
                {
                    if (encoding == source) Progress.Value = Math.Min(100, Math.Max(0, p));
                });
                await Media.Export(project.Source, file, project.Start, project.End, source.Token, progress, StyleData);
                Note.Text = "Saved " + Path.GetFileName(file);
                Note.ToolTip = file;
                return true;
            }
            catch (OperationCanceledException) { Note.Text = "Export cancelled."; }
            catch (Exception ex) { Note.Text = "Export failed. " + ex.Message; }
            finally
            {
                Render.Content = "Export MP4";
                ToolsPanel.IsEnabled = Controls.IsEnabled = Save.IsEnabled = Render.IsEnabled = true;
                Progress.Visibility = Visibility.Collapsed;
                encoding = null;
                source.Dispose();
                if (closeRequested) Close();
            }
            return false;
        }

        private void ClosingEditor(object sender, CancelEventArgs e)
        {
            if (encoding != null)
            {
                closeRequested = e.Cancel = true;
                encoding.Cancel();
                return;
            }
            closeRequested = false;
            if (!Dirty) return;
            PauseVideo();
            var answer = MessageBox.Show(this, "Save your trim points and effects before closing?", "Noway Shot",
                MessageBoxButton.YesNoCancel, MessageBoxImage.Question);
            e.Cancel = answer == MessageBoxResult.Cancel || (answer == MessageBoxResult.Yes && !SaveProject());
        }
    }
}
