using System;
using System.Linq;
using System.Windows;
using System.Windows.Input;
using System.Windows.Controls;

namespace NowayShot
{
    public partial class EditorWindow
    {
        private bool edited;
        private bool syncing;
        private int picking;
        private Point? origin;
        private Effects StyleData => project.Style;
        private long CueEnd => Math.Min(length, SpanBox.SelectedIndex == 3 ? length :
            Position + new long[] { 1000, 2000, 5000 }[Math.Max(0,SpanBox.SelectedIndex)]);

        private void InitEffects()
        {
            syncing = true;
            ZoomClicks.IsChecked = StyleData.Follow;
            Highlight.IsChecked = StyleData.Halo;
            ZoomClicks.IsEnabled = StyleData.Points.Any(p => p.Click);
            Highlight.IsEnabled = StyleData.Points.Count > 0;
            TrackingNote.Visibility = Highlight.IsEnabled ? Visibility.Collapsed : Visibility.Visible;
            CueList.ItemsSource = StyleData.Cues.OrderBy(c => c.Start).ToArray();
            syncing = false;
            ToolsPanel.IsEnabled = true;
        }

        private void Rerender()
        {
            PauseVideo();
            CancelPick();
            edited = true;
            Note.Text = "Changes apply to the exported copy. Save the project to keep editing.";
            UpdateRange();
            InitEffects();
            if (!silent) UseFrames();
            else DisplayFrames(false);
        }

        private void SwitchEffects(object sender, RoutedEventArgs e)
        {
            if (syncing || length == 0) return;
            StyleData.Follow = ZoomClicks.IsChecked == true;
            StyleData.Halo = Highlight.IsChecked == true;
            Rerender();
        }

        private void CancelPick()
        {
            picking = 0;
            origin = null;
            DragBox.Visibility = Visibility.Collapsed;
            PickSurface.ReleaseMouseCapture();
            PickSurface.Visibility = Visibility.Collapsed;
            Controls.IsEnabled = true;
            FinishPick.Visibility = Visibility.Collapsed;
        }

        private void CancelPlacement(object sender, RoutedEventArgs e)
        {
            CancelPick();
            Note.Text = "Placement cancelled.";
            DisplayFrames(false);
        }

        private bool CanAdd()
        {
            if (StyleData.Cues.Count >= 2000) { Note.Text = "This project has reached 2,000 effects."; return false; }
            if (CueEnd - Position < 100) { Note.Text = "Move the playhead earlier to add an effect."; return false; }
            return true;
        }

        private void BeginPick(object sender, RoutedEventArgs e)
        {
            if (!CanAdd()) return;
            PauseVideo();
            CancelPick();
            picking = sender == ZoomButton ? 1 : 2;
            Note.Text = picking == 1 ? "Click the focus point in the original frame." : "Drag a rectangle across the original frame to blur.";
            FinishPick.Visibility = Visibility.Visible;
            Controls.IsEnabled = false;
            Frame.Source = null;
            if (!silent) UseFrames();
            else DisplayFrames(false);
        }

        private void ShowPickFrame()
        {
            if (picking == 0 || Frame.Source == null) return;
            PickSurface.Visibility = Visibility.Visible;
        }

        private Rect VideoRect()
        {
            double ratio = Math.Min(PickSurface.ActualWidth / Frame.Source.Width, PickSurface.ActualHeight / Frame.Source.Height);
            double w = Frame.Source.Width * ratio, h = Frame.Source.Height * ratio;
            return new Rect((PickSurface.ActualWidth - w) / 2, (PickSurface.ActualHeight - h) / 2, w, h);
        }

        private void BeginDrag(object sender, MouseButtonEventArgs e)
        {
            if (Frame.Source == null || picking == 0) return;
            var rect = VideoRect();
            Point p = e.GetPosition(PickSurface);
            if (!rect.Contains(p)) return;
            if (picking == 1)
            {
                StyleData.Cues.Add(new Cue { Kind=1, Start=Position, End=CueEnd, Level=(int)Magnify.Value,
                    X=(int)((p.X-rect.X)*10000/rect.Width), Y=(int)((p.Y-rect.Y)*10000/rect.Height) });
                Rerender();
                return;
            }
            origin = p;
            PickSurface.CaptureMouse();
        }

        private void Drag(object sender, MouseEventArgs e)
        {
            if (origin == null || Frame.Source == null) return;
            var box = Rect.Intersect(new Rect(origin.Value, e.GetPosition(PickSurface)), VideoRect());
            if (box.IsEmpty) return;
            Canvas.SetLeft(DragBox,box.Left);
            Canvas.SetTop(DragBox,box.Top);
            DragBox.Width=box.Width;
            DragBox.Height=box.Height;
            DragBox.Visibility=Visibility.Visible;
        }

        private void EndDrag(object sender, MouseButtonEventArgs e)
        {
            if (origin == null || Frame.Source == null) return;
            PickSurface.ReleaseMouseCapture();
            var video = VideoRect();
            var rect = Rect.Intersect(new Rect(origin.Value, e.GetPosition(PickSurface)), video);
            origin = null;
            DragBox.Visibility = Visibility.Collapsed;
            if (rect.Width < 5 || rect.Height < 5) return;
            int x = (int)((rect.X-video.X)*10000/video.Width), y = (int)((rect.Y-video.Y)*10000/video.Height);
            StyleData.Cues.Add(new Cue { Kind=2, Start=Position, End=CueEnd, X=x, Y=y,
                W=Math.Min(10000-x,(int)Math.Ceiling(rect.Width*10000/video.Width)),
                H=Math.Min(10000-y,(int)Math.Ceiling(rect.Height*10000/video.Height)) });
            Rerender();
        }

        private void Caption(object sender, RoutedEventArgs e)
        {
            if (!CanAdd()) return;
            string text = CaptionText.Text.Trim();
            if (text.Length == 0) { Note.Text = "Enter the words to show in the video."; return; }
            StyleData.Cues.Add(new Cue { Kind=3, Text=text, Start=Position, End=CueEnd });
            CaptionText.Clear();
            Rerender();
        }

        private void SelectEffect(object sender, SelectionChangedEventArgs e)
        {
            if (syncing || !(CueList.SelectedItem is Cue cue)) return;
            PauseVideo();
            CancelPick();
            MoveTo(cue.Start + Math.Min(300, (cue.End-cue.Start)/2));
            Note.Text = Stamp(cue.Start) + "  –  " + Stamp(cue.End) + "   " + cue.Text;
        }

        private void RemoveEffect(object sender, RoutedEventArgs e)
        {
            if (!(CueList.SelectedItem is Cue cue)) { Note.Text = "Select an effect to remove."; return; }
            StyleData.Cues.Remove(cue);
            Rerender();
        }
    }
}
