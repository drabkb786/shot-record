using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using NowayShot;

internal static class Views
{
    private static void Require(bool condition, string name)
    {
        if (!condition) throw new InvalidOperationException(name);
        Console.WriteLine("PASS " + name);
    }

    private static void Snapshot(Window window, string name)
    {
        window.UpdateLayout();
        var root = (FrameworkElement)VisualTreeHelper.GetChild(window, 0);
        var image = new RenderTargetBitmap((int)root.ActualWidth, (int)root.ActualHeight, 96, 96, PixelFormats.Pbgra32);
        image.Render(root);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(image));
        using (var output = File.Create(Path.Combine("build", "package", name))) encoder.Save(output);
    }

    private static void Click(Button button) => button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));

    private static async Task ScheduleTest(MainWindow main)
    {
        var root=Path.Combine(Path.GetTempPath(),"Noway timer "+Guid.NewGuid().ToString("N"));
        var fields=System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance;
        var plan=(RecordingPlan)typeof(MainWindow).GetField("plan",fields).GetValue(main);
        var folder=typeof(MainWindow).GetField("folder",fields);
        var previous=folder.GetValue(main);
        try
        {
            folder.SetValue(main,root);
            main.AreaMode.IsChecked=true;
            typeof(MainWindow).GetField("selectedArea",fields).SetValue(main,
                CaptureTarget.List(false)[0].WithArea(new System.Drawing.Rectangle(0,0,352,240)));
            typeof(MainWindow).GetMethod("UpdateTarget",fields).Invoke(main,null);
            plan.Start=DateTime.Now.AddSeconds(15);
            plan.StopSeconds=2;
            plan.Controls=true;
            plan.Pointer=true;
            plan.Replay=5;
            Click(main.Record);
            Require(main.Status.Text=="SCHEDULED" && !main.Settings.IsEnabled && !main.SetupButton.IsEnabled,
                "Armed countdown locks source and setup");
            Click(main.Record);
            await Task.Delay(500);
            Require(!Directory.Exists(root) && main.Record.IsEnabled && !plan.Start.HasValue,
                "Cancelled schedule creates no files");
            plan.Start=DateTime.Now.AddSeconds(2);
            Click(main.Record);
            await Task.Delay(400);
            Require(main.Status.Text=="SCHEDULED" && !Directory.Exists(root),"Future schedule waits before opening capture");
            var clock=Stopwatch.StartNew();
            while (main.Status.Text!="SAVED" && clock.Elapsed.TotalSeconds<40) await Task.Delay(100);
            Require(main.Status.Text=="SAVED" && Directory.GetFiles(root,"*.take.json").Length==1,"Scheduled start and automatic stop produced a timing report");
            long ms=await Media.Duration(Directory.GetFiles(root,"*.mp4")[0]);
            Require(ms>=1600 && ms<3400,"Automatic stop after two active seconds · "+ms+" ms");
        }
        finally
        {
            folder.SetValue(main,previous);
            if (Directory.Exists(root) && main.Status.Text=="SAVED") Directory.Delete(root,true);
        }
    }

    private static async Task SetupTest(MainWindow main)
    {
        var directory = Path.Combine(Path.GetTempPath(), "Noway test " + Guid.NewGuid().ToString("N"));
        var target = CaptureTarget.List(false)[0].WithArea(new System.Drawing.Rectangle(0,0,352,240));
        var check = new SetupWindow(target, directory, 30, false, false, true, -1, null, null) { Owner = main };
        check.Show();
        try
        {
            Require(!Directory.Exists(directory) && check.Begin.IsVisible, "Test waits for explicit start");
            Click(check.Begin);
            var time = Stopwatch.StartNew();
            while (!check.Complete && time.Elapsed.TotalSeconds < 65) await Task.Delay(100);
            Console.WriteLine(check.Heading.Text + " " + check.Guidance.Text);
            foreach (CheckResult row in check.Readings.Items) Console.WriteLine(row.Name + " " + row.State + " " + row.Detail);
            Require(check.Complete && File.Exists(check.FilePath) && check.Play.IsVisible && check.Copy.IsVisible,
                "Timed setup check saved and analyzed the MP4");
            Require(check.Readings.Items.Count == 5 && ((CheckResult)check.Readings.Items[0]).Passed == true &&
                ((CheckResult)check.Readings.Items[4]).Passed == null, "Video passed with camera off");
            long duration = await Media.Duration(check.FilePath);
            Require(duration >= 7000 && duration < 9700, "Native eight-second stop " + duration + " ms");
            Require(Directory.GetFiles(directory, "*.partial.mp4", SearchOption.AllDirectories).Length == 0,
                "Test did not leave partial files");
            check.Location.Text = @"Saved locally  ·  Videos\Noway Shot\Setup tests";
            Snapshot(check, "NowayShot-SetupTest.png");
        }
        finally
        {
            check.Close();
            if (check.Complete && Directory.Exists(directory)) Directory.Delete(directory, true);
        }
    }

    public static int Run(string video)
    {
        int result = 1;
        var app = new App();
        app.InitializeComponent();
        var main = new MainWindow();
        main.Loaded += async (s, e) =>
        {
            try
            {
                await Task.Delay(550);
                Require(main.Record.IsEnabled && main.Targets.Items.Count > 0, "Display selection ready");
                Require(main.Microphone.IsChecked == false && main.Sound.IsChecked == false &&
                    main.MicDevice.SelectedIndex == 0 && main.OutputDevice.SelectedIndex == 0, "Audio off and defaults selected");
                main.DirectoryLabel.Text = @"Videos\Noway Shot";
                Require(main.SetupButton.IsEnabled, "Test setup available for a selected display");
                Snapshot(main, "NowayShot.png");
                var options=new RecordingOptions(new RecordingPlan { Rate=60,Replay=15,StopSeconds=1800,PartSeconds=300 }) { Owner=main };
                options.Show();
                await Task.Delay(200);
                Require(options.Values(true).Rate==60 && options.Values(true).Replay==15 && options.Values(true).StopSeconds==1800 &&
                    !options.Values(true).Keys && !options.Values(true).Pointer && options.Values(true).Second==null, "Advanced dialog and input permissions off");
                Snapshot(options,"RecordingOptions.png");
                options.Close();
                main.GameMode.IsChecked=true;
                Require(!main.Record.IsEnabled && main.Rate.SelectedIndex==2,"Game mode requires explicit window");
                main.AreaMode.IsChecked = true;
                Require(!main.Record.IsEnabled && !main.PreviewButton.IsEnabled && !main.SetupButton.IsEnabled && main.AreaButton.IsVisible,
                    "Area mode cannot silently capture a full screen");
                main.Display.IsChecked = true;
                Require(main.Record.IsEnabled, "Return to display mode");
                using(var scroll=new ScrollCanvas())
                using(var frame=new System.Drawing.Bitmap(160,320))
                {
                    var noise=new Random(19);
                    for (int i=0;i<frame.Height;i++)
                        for(int j=0;j<frame.Width;j++)
                            frame.SetPixel(j,i,System.Drawing.Color.FromArgb(noise.Next(255),noise.Next(255),noise.Next(255)));
                    using(var first=frame.Clone(new System.Drawing.Rectangle(0,0,160,200),frame.PixelFormat))
                    using(var next=frame.Clone(new System.Drawing.Rectangle(0,120,160,200),frame.PixelFormat))
                    {
                        scroll.Append(first);
                        scroll.Append(next);
                        bool refused=false;
                        try { scroll.Append(next); } catch(IOException) { refused=true; }
                        Require(refused && scroll.Height==320,"Scroll stitch 80px overlap and unchanged page refusal");
                    }
                }
                await SetupTest(main);
                await ScheduleTest(main);
                var editor = new EditorWindow(ShotProject.Open(video)) { Owner = main };
                editor.Show();
                var timeout = Stopwatch.StartNew();
                while (!editor.Render.IsEnabled && timeout.Elapsed.TotalSeconds < 35) await Task.Delay(100);
                Require(editor.Render.IsEnabled, "Editor loaded duration");
                editor.Timeline.Value = 300;
                Click(editor.MarkIn);
                editor.Timeline.Value = 1500;
                Click(editor.MarkOut);
                Click(editor.Save);
                var reopened = ShotProject.Open(video);
                Require(reopened.Start == 300 && reopened.End == 1500, "Trim buttons and project save");
                editor.Timeline.Value = 750;
                await Task.Delay(2400);
                Console.WriteLine("System player ready=" + (editor.Playback.IsEnabled && !editor.MutedHint.IsVisible));
                editor.UseFrames();
                timeout.Restart();
                while (editor.Frame.Source == null && timeout.Elapsed.TotalSeconds < 9) await Task.Delay(100);
                Require(editor.Playback.IsEnabled && editor.Frame.Source != null, "Silent preview available " + editor.PlayerStatus.ToolTip);
                Click(editor.Playback);
                timeout.Restart();
                while (editor.Timeline.Value < 1000 && timeout.Elapsed.TotalSeconds < 7) await Task.Delay(100);
                Require(editor.Timeline.Value >= 1000, "Silent player follows selected range");
                if (editor.Playback.Content.ToString() == "Pause") Click(editor.Playback);
                await Task.Delay(300);
                editor.Timeline.Value = 500;
                editor.CaptionText.Text = "Noway Shot  •  Recording a tutorial";
                Click(editor.AddCaption);
                Click(editor.Save);
                timeout.Restart();
                await Task.Delay(1000);
                Require(editor.CueList.Items.Count == 1 && ShotProject.Open(video).Style.Cues.Count == 1, "Caption saved in editor");
                Snapshot(editor, "NowayShot-Editor.png");
                var export = Path.Combine(Path.GetDirectoryName(video), Guid.NewGuid().ToString("N") + ".mp4");
                Require(await editor.ExportTo(export), "Editor export " + editor.Note.Text);
                Require(Math.Abs(await Media.Duration(export) - 1200) <= 200, "Editor selection written to disk");
                File.Delete(export);
                editor.Close();
                result = 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); }
            finally { app.Shutdown(result); }
        };
        app.Run(main);
        return result;
    }
}
