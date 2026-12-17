using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using Forms = System.Windows.Forms;

namespace NowayShot
{
    public partial class MainWindow
    {
        private RecordingPlan plan = new RecordingPlan();
        private Recorder secondary;
        private Task<string> otherRun;
        private CancellationTokenSource dividing;
        private Window controls;
        private TextBlock counter;
        private Button barPause, muteMic, mutePc;
        private bool mutedMic, mutedPc, light, zoom, ink;
        private bool visiblePointer;
        private string lastPacket;
        private bool pressed;
        private const int ReplayId=143, MicId=144, PcId=145;
        private readonly List<int> installedKeys = new List<int>();

        [DllImport("user32.dll")]
        private static extern bool SetWindowDisplayAffinity(IntPtr handle, uint value);

        private void EditPlan(object sender, RoutedEventArgs args)
        {
            if (session!=null || busy || counting) return;
            StopPreview();
            busy=true;
            try
            {
                var current=plan.Copy();
                current.Rate=int.Parse((string)((ComboBoxItem)Rate.SelectedItem).Tag);
                var options=new RecordingOptions(current) { Owner=this };
                if (options.ShowDialog()!=true) return;
                plan=options.Plan;
                Rate.SelectedIndex=Array.IndexOf(new[]{15,30,60,120},plan.Rate);
                DescribePlan();
            }
            catch (Exception ex) { Report(ex.Message); }
            finally { busy=false; }
        }

        private void DescribePlan()
        {
            if (session!=null || counting || Advanced==null) return;
            var tags=new List<string>();
            if (plan.Start.HasValue) tags.Add(plan.Start.Value.ToString("dd MMM HH:mm"));
            if (plan.StopSeconds>0) tags.Add("Stop "+TimeSpan.FromSeconds(plan.StopSeconds));
            if (plan.Second!=null) tags.Insert(0,"2 sources");
            if (plan.Replay>0) tags.Add("Replay "+plan.Replay+"s");
            if (plan.Pointer || plan.Keys) tags.Insert(0,"Live effects");
            Advanced.Content=tags.Count==0 ? "Recording options" : "Options · "+string.Join(" · ",tags.Take(2));
            Advanced.ToolTip=string.Join("\n",tags)+(plan.Second==null ? "" : "\n"+plan.Second.Title);
            RecordText.Text=plan.Start.HasValue ? "Arm schedule" : "Start recording";
        }

        private async Task<bool> WaitForStart()
        {
            var when=plan.Start;
            if (!when.HasValue && Countdown.IsChecked!=true) return true;
            if (when.HasValue && when.Value<=DateTime.Now)
            {
                plan.Start=null;
                DescribePlan();
                Report("The scheduled time has passed. Choose a new time.");
                return false;
            }
            counting=true;
            SetUI(when.HasValue ? "SCHEDULED" : "GET READY",true);
            Pause.Visibility=Visibility.Collapsed;
            RecordText.Text=when.HasValue ? "Cancel schedule" : "Cancel countdown";
            Record.IsEnabled=true;
            bool late=false;
            if (when.HasValue)
            {
                Hint.Text="Armed for "+when.Value.ToString("f")+" · Keep this PC awake";
                while(counting && when.Value>DateTime.Now)
                {
                    var remaining=when.Value-DateTime.Now;
                    Clock.Text=$"{(long)remaining.TotalHours:00}:{remaining.Minutes:00}:{remaining.Seconds:00}";
                    await Task.Delay(200);
                }
                late=DateTime.Now>when.Value.AddSeconds(3);
                plan.Start=null;
            }
            else for (int i=3; i>0 && counting; --i)
            {
                Clock.Text="00:00:0"+i;
                await Task.Delay(1000);
            }
            bool begin=counting && !late && IsLoaded;
            counting=false;
            if (IsLoaded)
            {
                SetUI("READY",false);
                Clock.Text="00:00:00";
                DescribePlan();
                if (late) Hint.Text="Scheduled time missed. Recording did not start.";
            }
            return begin;
        }

        private async Task<string> OtherSource(CaptureTarget target,int fps)
        {
            try
            {
                var path=await secondary.Run(target,folder,fps,false,false,CursorToggle.IsChecked==true);
                if (session!=null && !session.Stopping) Stop();
                return path;
            }
            catch
            {
                if (session!=null && !session.Stopping) Stop();
                throw;
            }
        }

        private void RegisterControls()
        {
            var missing=new List<string>();
            void KeyBinding(int id,uint key,string title)
            {
                if (RegisterHotKey(hwnd,id,0x4006,key)) installedKeys.Add(id);
                else missing.Add(title);
            }
            if (plan.Replay>0) KeyBinding(ReplayId,0x77,"F8");
            if (Microphone.IsChecked==true) KeyBinding(MicId,0x7A,"F11");
            if (Sound.IsChecked==true) KeyBinding(PcId,0x7B,"F12");
            if (missing.Count>0) Hint.Text="Shortcut unavailable · "+string.Join(", ",missing);
        }

        private void EndControls()
        {
            foreach (var key in installedKeys) UnregisterHotKey(hwnd,key);
            installedKeys.Clear();
            controls?.Close();
            controls=null;
            counter=null;
            barPause=muteMic=mutePc=null;
        }

        private void ToggleSound(bool mic)
        {
            if (session?.Started!=true || session.Stopping || (mic ? Microphone : Sound).IsChecked!=true) return;
            if (mic) mutedMic=!mutedMic; else mutedPc=!mutedPc;
            bool muted=mic ? mutedMic : mutedPc;
            session.Send((mic ? "mic-" : "pc-")+(muted ? "off" : "on"));
            var label=(mic ? "Mic" : "PC")+(muted ? " muted" : " on");
            var button=mic ? muteMic : mutePc;
            if (button!=null) { button.Content=label; button.Foreground=muted ? Brushes.Crimson : Brushes.MidnightBlue; }
            Hint.Text=label;
        }

        private void SaveReplay()
        {
            if (plan.Replay==0 || session?.Started!=true || session.Stopping) return;
            if (Storage.Check(folder)==SpaceStatus.Blocked) { Stop(); return; }
            session.Send("replay");
            Hint.Text="Saving the last "+plan.Replay+" seconds…";
        }

        private void ShowControls()
        {
            mutedMic=mutedPc=light=zoom=ink=visiblePointer=false;
            lastPacket=null;
            pressed=true;
            RegisterControls();
            if (!plan.Controls && !plan.Pointer && installedKeys.Count==(plan.Replay>0 ? 1:0)+(Microphone.IsChecked==true ? 1:0)+(Sound.IsChecked==true ? 1:0)) return;
            var row=new WrapPanel { MaxWidth=Math.Min(900,SystemParameters.WorkArea.Width-36), Margin=new Thickness(7) };
            counter=new TextBlock { Text="00:00:00",Foreground=Brushes.White,FontWeight=FontWeights.SemiBold,VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(6,0,10,0),Cursor=Cursors.SizeAll };
            counter.MouseLeftButtonDown+=(s,e)=>{ if (e.LeftButton==MouseButtonState.Pressed) controls.DragMove(); };
            row.Children.Add(counter);
            Button Add(string title,Action<Button> action,string tip)
            {
                var b=new Button { Content=title,Padding=new Thickness(9,6,9,6),Margin=new Thickness(2),ToolTip=tip,FontSize=12 };
                b.Click+=(s,e)=>action(b);
                row.Children.Add(b);
                return b;
            }
            void Switch(Button b,bool on) { b.Background=on ? Brushes.Aquamarine : Brushes.AliceBlue; }
            barPause=Add("Pause",b=>PauseClicked(this,null),"Ctrl+Shift+F10");
            if (plan.Replay>0) Add("Replay",b=>SaveReplay(),"Save replay · Ctrl+Shift+F8");
            if (Microphone.IsChecked==true) muteMic=Add("Mic on",b=>ToggleSound(true),"Mute microphone · Ctrl+Shift+F11");
            if (Sound.IsChecked==true) mutePc=Add("PC on",b=>ToggleSound(false),"Mute system · Ctrl+Shift+F12");
            if (plan.Pointer)
            {
                Add("Ink",b=>Switch(b,ink=!ink),"Trace left drags on the recording. Clicks still reach the app.");
                Add("Clear",b=>session?.Send("clear"),"Clear all ink");
                Add("Spot",b=>Switch(b,light=!light),"Highlight around the pointer");
                Add("2×",b=>Switch(b,zoom=!zoom),"Zoom around the pointer");
            }
            var stop=Add("Stop",b=>Stop(),"Ctrl+Shift+F9");
            stop.Background=Brushes.Crimson; stop.Foreground=Brushes.White;
            controls=new Window { Title="Noway Shot controls",Topmost=true,ShowInTaskbar=false,ShowActivated=false,
                WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,SizeToContent=SizeToContent.WidthAndHeight,
                Background=new SolidColorBrush(Color.FromRgb(25,29,53)),Content=row,
                Left=SystemParameters.WorkArea.Left+16,Top=SystemParameters.WorkArea.Top+16 };
            controls.SourceInitialized+=(s,e)=>{
                if (!SetWindowDisplayAffinity(new WindowInteropHelper(controls).Handle,0x11))
                    Hint.Text="Move the floating controls outside your capture area.";
            };
            controls.Closed+=(s,e)=>controls=null;
            controls.Show();
        }

        private void SendPointer()
        {
            if (session==null || session.Stopping || !session.Started || session.Paused || (!plan.Pointer && !plan.Keys)) return;
            bool down=plan.Pointer && (GetAsyncKeyState(1)&0x8000)!=0;
            bool click=down && !pressed;
            pressed=down;
            var source=CurrentTarget;
            var pt=Forms.Cursor.Position;
            bool inside=source!=null && controls?.IsMouseOver!=true;
            var rect=source?.Bounds ?? System.Drawing.Rectangle.Empty;
            if (inside && source.IsWindow)
            {
                inside=GetForegroundWindow()==source.Handle && source.Available();
                if (inside && (DwmGetWindowAttribute(source.Handle,9,out BoundsPx r,16)==0 || GetWindowRect(source.Handle,out r)))
                    rect=System.Drawing.Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom);
            }
            else if (inside && !source.Area.IsEmpty) { var area=source.Area; area.Offset(rect.Location); rect=area; }
            if (!inside || !rect.Contains(pt))
            {
                if (visiblePointer) session.Send("hide");
                visiblePointer=false; lastPacket=null;
                return;
            }
            int keys=0;
            if (plan.Keys)
            {
                int[] allowed={17,16,18,37,38,39,40};
                for(int i=0;i<allowed.Length;i++) if ((GetAsyncKeyState(allowed[i]) & 0x8000)!=0) keys |= 1<<i;
            }
            int x=plan.Pointer ? (pt.X-rect.X)*10000/rect.Width : 0;
            int y=plan.Pointer ? (pt.Y-rect.Y)*10000/rect.Height : 0;
            int modes=(plan.Pointer ? 1:0)|(light ? 2:0)|(zoom ? 4:0)|(ink ? 8:0);
            string packet=$"pointer {x} {y} {modes} {(click ? 3 : down ? 1 : 0)} {keys}";
            if (packet!=lastPacket) session.Send(packet);
            lastPacket=packet;
            visiblePointer=true;
        }
    }
}
