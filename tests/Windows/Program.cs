using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using NowayShot;

static class Program
{
    private static void Check(bool value, string label)
    {
        if (!value) throw new InvalidOperationException(label);
        Console.WriteLine("PASS " + label);
    }

    private static async Task Until(Func<bool> condition, Task run)
    {
        var timer = Stopwatch.StartNew();
        while (!condition())
        {
            if (run.IsCompleted) { await run; throw new Exception("Recording ended early."); }
            if (timer.Elapsed.TotalSeconds > 35) throw new TimeoutException("Missing capture event");
            await Task.Delay(60);
        }
    }

    private static async Task TestInterruption(CaptureTarget target, string engine, string root)
    {
        string broken = Path.Combine(root, "Power loss.partial.mp4");
        string request = target.Request(30, false, false, true);
        using (var child = Engine.Start(engine, Media.QuoteForCapture(request) + " " + Media.Quote(broken)))
        {
            var errors = child.StandardError.ReadToEndAsync();
            try
            {
                string line;
                bool started = false;
                while ((line = await child.StandardOutput.ReadLineAsync()) != null)
                    if (line.Contains("recording-started")) { started = true; break; }
                if (!started) throw new Exception(await errors);
                var output = child.StandardOutput.ReadToEndAsync();
                await Task.Delay(5400);
                child.Kill();
                await Task.Run(() => child.WaitForExit());
                await Task.WhenAll(output, errors);
            }
            finally { if (!child.HasExited) child.Kill(); }
        }
        long size = new FileInfo(broken).Length;
        Console.WriteLine("Interrupted size " + size);
        using (var input = File.OpenRead(broken))
            Console.WriteLine("Complete bytes " + Recovery.CompleteBytes(input));
        var recovered = await Recovery.Restore(broken, System.Threading.CancellationToken.None);
        var info = await Engine.Verify(engine, recovered, true);
        Check(new FileInfo(broken).Length == size && await Media.Duration(recovered) > 500,
            "Interrupted capture recovered " + info);
        File.Delete(broken);
        File.Delete(recovered);
    }

    private static async Task TestAdvanced(CaptureTarget first,CaptureTarget second,string root,string engine)
    {
        var plan=new RecordingPlan { Rate=60,Replay=5,Pointer=true,Keys=true,Second=second,StopSeconds=5,PartSeconds=2,Start=DateTime.Now.AddHours(1) };
        var file=Path.Combine(root,"Session.nprofile");
        plan.Save(file);
        var copy=RecordingPlan.Load(file);
        Check(!copy.Keys && !copy.Pointer && copy.Start==null && copy.Second==null && copy.Replay==5 &&
            !copy.Due(TimeSpan.FromSeconds(4.99)) && copy.Due(TimeSpan.FromSeconds(5)), "Profile permissions excluded and active timer boundary");
        var main=new Recorder();
        var aux=new Recorder();
        main.Message=Console.WriteLine;
        var capture=main.Run(first,root,60,false,false,true,plan:plan);
        var extra=aux.Run(second,root,120,false,false,false);
        try
        {
            await Task.WhenAll(Until(()=>main.Started,capture),Until(()=>aux.Started,extra));
            main.Send("pointer 5000 5000 11 3 1");
            await Task.Delay(650);
            main.Send("pointer 8000 6500 8 1 0");
            main.TogglePause(); aux.TogglePause();
            await Task.WhenAll(Until(()=>main.Paused,capture),Until(()=>aux.Paused,extra));
            await Task.Delay(350);
            main.TogglePause(); aux.TogglePause();
            await Task.WhenAll(Until(()=>!main.Paused,capture),Until(()=>!aux.Paused,extra));
            main.Send("clear");
            await Task.Delay(4800);
            main.Send("replay");
            await Until(()=>main.Replays==1,capture);
            Check(!capture.IsCompleted,"Replay saved while master is still recording");
            main.Stop(); aux.Stop();
            await Task.WhenAll(capture,extra);
            string screen=await capture, other=await extra;
            var report=Take.Build(main,screen,60,aux,other,0,null);
            report.Save(Path.ChangeExtension(screen,".take.json"));
            Check(report.tracks.Count==2 && main.Clock>0 && aux.Clock>0 && report.frames>0 && report.width>0,"Concurrent display and window creation with QPC offsets");
            foreach(var item in new[]{report,Take.Build(aux,other,120,null,null,0,null)})
                Console.WriteLine($"Capture {item.width}x{item.height} target={item.fps} frames={item.frames} span={item.videoMs}ms missed={item.missedSlots} updates={item.sourceUpdates}");
            Console.WriteLine("Second track offset ms "+report.tracks[1].offsetMs);
            var clip=Directory.GetFiles(root,"* Replay 1.mp4")[0];
            long ms=await Media.Duration(clip);
            var decoded=await Engine.Verify(engine,clip,true);
            var countText=System.Text.RegularExpressions.Regex.Match(decoded,@"decoded=(\d+)").Groups[1].Value;
            Check(ms>4000 && ms<=5100 && int.Parse(countText)<=60,"Rolling 5s replay "+ms+" ms "+decoded);
            Console.WriteLine("Main "+await Engine.Verify(engine,screen,true));
            Console.WriteLine("Second "+await Engine.Verify(engine,other,true));
            int count=0;
            await plan.Split(screen,System.Threading.CancellationToken.None,n=>count=n);
            Check(count>=3 && File.Exists(screen) && Directory.GetFiles(root,"* Part *.mp4").Length==count,"Automatic numbered parts and full source retained");
            foreach(var path in Directory.GetFiles(root)) File.Delete(path);
        }
        finally { main.Stop(); aux.Stop(); }
    }

    private static async Task TestEffects(string folder)
    {
        string tool = Path.GetFullPath(@"build\native\Release\tone_test.exe");
        string source = Path.Combine(folder, "Tone.mp4");
        string rendered = Path.Combine(folder, "Tone edited.mp4");
        using (var child = Process.Start(new ProcessStartInfo(tool, "--make " + Media.Quote(source)) { UseShellExecute = false }))
        {
            await Task.Run(() => child.WaitForExit());
            Check(child.ExitCode == 0, "Synthetic video with 440 Hz audio");
        }
        var metrics = new CaptureStats { MicPeak = 9600, MicMs = 1150, CameraUpdates = 50, LastCameraMs = 2270 };
        var toneInfo=await Engine.Verify(Engine.Prepare(),source,true);
        Console.WriteLine("Synthetic A/V timing "+toneInfo.Replace(Environment.NewLine," ").Replace("\n"," "));
        var sampleReport = SetupCheck.Inspect(toneInfo, metrics, 25, true, true, true, false);
        Check(sampleReport[1].Passed == true && sampleReport[2].Passed == false && sampleReport[3].Passed == true &&
            sampleReport[4].Passed == true, "Decoded AAC tone and isolated silent PC audio");
        var quiet = SetupCheck.Inspect("H264 640x480 decoded=240 span_ms=7967\naudio_peak=0 active_ms=0",
            metrics, 30, true, false, true, false);
        Check(quiet[0].Passed == true && quiet[2].Passed == null && quiet[3].Passed == false &&
            quiet[4].Passed == false, "Silent export and stale webcam flagged");
        var late=SetupCheck.Inspect("H264 640x480 decoded=200 span_ms=7967\naudio_peak=1200 active_ms=2100\naudio_start_ms=30 audio_end_ms=8400",
            metrics,30,true,false,false,false);
        Check(late[0].Detail.Contains("40 estimated") && late[3].Passed==false && late[3].Detail.Contains("+400 ms"),
            "Late audio endpoints and missed frame slots flagged");
        Check(!SetupCheck.Summary(sampleReport, 25).Contains(source) && metrics.Warning(true,true,true,8000).Contains("webcam"),
            "Summary omits source paths and warns about stale camera");
        var token = System.Threading.CancellationToken.None;
        var style = new Effects { Halo = true, Follow = true };
        style.Cues.Add(new Cue { Kind=2, Start=0, End=2000, X=0, Y=0, W=5000, H=5000 });
        style.Cues.Add(new Cue { Kind=3, Start=0, End=2000, Text="Noway" });
        style.Points.Add(new PointerSample { T=500, X=7500, Y=2500, Click=true });
        await Media.Frames(source, 500, 500, (ms, bytes) =>
        {
            using (var input = new MemoryStream(bytes))
            using (var picture = new Bitmap(input))
            {
                int low=0, high=0, yellow=0;
                for (int x=20;x<140;x++)
                {
                    low+=Math.Abs(picture.GetPixel(x,60).R-picture.GetPixel(x+1,60).R);
                    high+=Math.Abs(picture.GetPixel(x,150).R-picture.GetPixel(x+1,150).R);
                }
                for (int x=225;x<255;x++)
                    for (int y=45;y<75;y++)
                    {
                        Color c=picture.GetPixel(x,y);
                        if (c.R>c.B+40 && c.G>c.B+40) yellow++;
                    }
                Check(high>1000 && low<high/2, "Blur reduces contrast inside the selected region");
                Check(yellow>100, "Cursor halo present");
            }
        },token,style);
        style.Follow = false;
        foreach (var cue in style.Cues) cue.End = 800;
        string counters = null;
        var elapsed = Stopwatch.StartNew();
        await Media.Export(source,rendered,300,1500,token,null,style,stats => counters = stats);
        Console.WriteLine($"Effects export {elapsed.ElapsedMilliseconds} ms, {counters}");
        var parts = counters.Split(' ');
        Check(parts.Length == 3 && int.Parse(parts[1]) > 0 && int.Parse(parts[2]) > 0, "Untouched frames skip color conversion");
        using (var child = Process.Start(new ProcessStartInfo(tool, "--check " + Media.Quote(rendered)) { UseShellExecute = false }))
        {
            await Task.Run(() => child.WaitForExit());
            Check(child.ExitCode == 0, "Effects export retains audible AAC samples");
        }
        File.Delete(source);
        File.Delete(rendered);
    }

    private static async Task TestLoss(string root, string engine)
    {
        using (var transient = new Form { Text = "Temporary window", ClientSize = new Size(480,320), TopMost = true })
        {
            transient.Show();
            await Task.Delay(400);
            var target = CaptureTarget.FromWindow(transient.Handle,"Temporary");
            var session = new Recorder();
            var running = session.Run(target,root,15,false,false,true);
            try
            {
                await Until(() => session.Started,running);
                await Task.Delay(1450);
                transient.Close();
                if (await Task.WhenAny(running, Task.Delay(15000)) != running)
                    throw new TimeoutException("Closed window recording did not stop.");
                var file = await running;
                Check(session.SourceEnded && !target.Available(), "Closing the selected window ends recording");
                Console.WriteLine(await Engine.Verify(engine,file,true));
                File.Delete(file);
            }
            finally { session.Stop(); }
        }
    }

    private static async Task TestFiles(string root, string video)
    {
        var existing = Path.Combine(root, "Existing.mp4");
        File.WriteAllText(existing,"keep");
        bool blocked = false;
        try { await Media.Export(video,existing,250,1250,System.Threading.CancellationToken.None); }
        catch (IOException) { blocked = true; }
        Check(blocked && File.ReadAllText(existing)=="keep", "Existing output preserved");
        File.Delete(existing);
        string sidecar = Path.ChangeExtension(existing,".nowayshot");
        File.WriteAllText(sidecar,"keep");
        Check(Media.Reserved(existing),"Existing project reserves its video name");
        File.Delete(sidecar);
        File.WriteAllText(sidecar,"{\"video\":\"../Other.mp4\",\"version\":1,\"startMs\":0,\"endMs\":0}");
        blocked = false;
        try { ShotProject.Open(sidecar); }
        catch (InvalidDataException) { blocked=true; }
        Check(blocked,"Out-of-folder project path rejected");
        File.Delete(sidecar);
        var legacy = Path.ChangeExtension(video,".nowayshot");
        File.WriteAllText(legacy,"{\"video\":\""+Path.GetFileName(video)+"\",\"version\":1,\"startMs\":10,\"endMs\":700}");
        var upgraded = ShotProject.Open(legacy);
        Check(upgraded.Start==10 && upgraded.End==700 && !upgraded.Style.Active,"Legacy project loaded without effect data");
        File.Delete(legacy);
        using (var cancel = new System.Threading.CancellationTokenSource())
        {
            cancel.Cancel();
            try { await Media.Export(video,existing,250,1250,cancel.Token); throw new Exception("Cancellation ignored."); }
            catch (OperationCanceledException) { }
            Check(!File.Exists(existing) && Directory.GetFiles(root,".export-*").Length==0,"Cancelled export left no partial file");
        }
        var empty = Path.Combine(root,"Empty.partial.mp4");
        File.WriteAllBytes(empty,new byte[]{0,0,0,80,109,111,111,118});
        try { await Recovery.Restore(empty,System.Threading.CancellationToken.None); throw new Exception("Truncated header accepted."); }
        catch (InvalidDataException) { }
        Check(File.Exists(empty) && !File.Exists(Recovery.Destination(empty)), "Corrupt recovery kept input only");
        File.Delete(empty);
    }

    private static async Task Test(Form sample)
    {
        const ulong mib = 1024 * 1024;
        Check(Storage.Assess(null) == SpaceStatus.Ok && Storage.Assess(199 * mib) == SpaceStatus.Blocked &&
              Storage.Assess(200 * mib) == SpaceStatus.Warn && Storage.Assess(2047 * mib) == SpaceStatus.Warn &&
              Storage.Assess(2048 * mib) == SpaceStatus.Ok, "Capturia disk thresholds");
        Check(Engine.Notices().Contains("Siddharth Vaddem"), "Licenses present");
        string engine = Engine.Prepare();
        Check(engine == Engine.Prepare(), "Embedded helper verifies on second launch");
        string root = Path.Combine(Path.GetTempPath(), "Noway's test ü " + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        var devices = await Media.Devices();
        Console.WriteLine("PASS Device enumeration, active endpoints=" + devices.Count);
        var target = CaptureTarget.FromWindow(sample.Handle, "Test surface");
        var area = target.WithArea(new Rectangle(68, 61, 320, 200));
        using (var preview = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(20)))
        {
            bool seen = false;
            await Media.Preview(area, true, bytes =>
            {
                using (var stream = new MemoryStream(bytes))
                using (var frame = new Bitmap(stream))
                    seen = frame.Width == 320 && frame.Height == 200;
                preview.Cancel();
            }, preview.Token);
            Check(seen, "Live area preview, 320 x 200");
        }
        var recorder = new Recorder();
        recorder.Changed += Console.WriteLine;
        var capture = recorder.Run(CaptureTarget.FromWindow(sample.Handle, "Test surface"), root, 30, false, false, true);
        try
        {
            await Until(() => recorder.Started, capture);
            await Task.Delay(1250);
            recorder.TogglePause();
            await Until(() => recorder.Paused, capture);
            await Task.Delay(450);
            recorder.TogglePause();
            await Until(() => !recorder.Paused, capture);
            await Task.Delay(1250);
            recorder.Stop();
            string video = await capture;
            Check(File.Exists(video) && !File.Exists(recorder.Partial), "Final MP4 and no partial");
            string decoded = await Engine.Verify(engine, video, true);
            Console.WriteLine(decoded);
            Check(recorder.Stats != null && decoded.Contains("audio_peak=-1 "), "Video-only capture has no audio stream");
            Check(new FileInfo(video).Length > 1000, "Video decodes from beginning to end");
            long duration = await Media.Duration(video);
            Console.WriteLine("Original length " + duration);
            Check(duration >= 1800 && duration <= 3300, "Capture duration excludes pause");
            var output = Path.Combine(root, "Edited clip.mp4");
            await Media.Export(video, output, 300, 1500, System.Threading.CancellationToken.None);
            Console.WriteLine(await Engine.Verify(engine, output, true));
            Check(Math.Abs(await Media.Duration(output) - 1200) <= 200, "Trim, export and decode 1200 ms");
            await TestFiles(root,video);
            var project = ShotProject.New(video);
            project.Save();
            project.Start = 300;
            project.End = 1500;
            project.Save();
            var reopened = ShotProject.Open(project.FileName);
            Check(reopened.Source == video && reopened.Start == 300 && reopened.End == 1500, "Save project and reopen edits");
            var partial = Path.Combine(root, "Interrupted.partial.mp4");
            File.Copy(video, partial);
            long originalSize = new FileInfo(video).Length;
            using (var stream = File.Open(partial, FileMode.Append))
                stream.Write(new byte[] { 0, 0, 0, 32, 109, 111, 111, 102, 1, 2, 3, 4 }, 0, 12);
            var repaired = await Recovery.Restore(partial, System.Threading.CancellationToken.None);
            Check(new FileInfo(repaired).Length == originalSize && new FileInfo(partial).Length == originalSize + 12,
                "Recovery drops an incomplete fragment and preserves the source");
            Console.WriteLine(await Engine.Verify(engine, repaired, true));
            var style = project.Style;
            style.Cues.Add(new Cue { Kind=1, Start=300, End=1400, Level=160, X=5000, Y=5000 });
            style.Cues.Add(new Cue { Kind=2, Start=300, End=1500, X=500, Y=100, W=4000, H=2400 });
            style.Cues.Add(new Cue { Kind=3, Start=300, End=1500, Text="Noway Shot" });
            style.Halo = style.Follow = true;
            style.Points.Add(new PointerSample { T=400, X=4500, Y=3500, Click=true });
            project.Save();
            Check(ShotProject.Open(video).Style.Cues.Count == 3, "Project retains timed effects");
            bool rendered = false;
            await Media.Frames(video, 500, 500, (ms, bytes) => rendered = bytes.Length > 1000, System.Threading.CancellationToken.None, style);
            Check(rendered, "Effects preview");
            string exported = "";
            Check(await Batch.Export(new[] { project.FileName, video }, root, System.Threading.CancellationToken.None,
                (n, log) => { exported=log; Console.WriteLine(log); }) == 1, "Batch effect render " + exported);
            var edited = Path.Combine(root, Path.GetFileNameWithoutExtension(video) + " - edited.mp4");
            Console.WriteLine(await Engine.Verify(engine, edited, true));
            File.Delete(edited);
            File.Delete(project.FileName);
            File.Delete(partial);
            File.Delete(repaired);
            File.Delete(output);
            if (Directory.Exists("build")) File.Copy(video, Path.Combine("build", "Sample.mp4"), true);
            File.Delete(video);
            var direct = new Recorder();
            var take = direct.Run(area, root, 15, false, false, true);
            await Until(() => direct.Started, take);
            await Task.Delay(1400);
            direct.Stop();
            string second = await take;
            string info = await Engine.Verify(engine, second, true);
            Console.WriteLine(info);
            Check(info.Contains("320x200"), "Area stored at selected size before editing");
            Check(second != video && File.Exists(second), "Stop as first command, second session");
            File.Delete(second);
            var display = CaptureTarget.List(false)[0];
            var screenArea = display.WithArea(new Rectangle(24, 24, 352, 240));
            var desktop = new Recorder();
            var recording = desktop.Run(screenArea, root, 15, false, false, true);
            try
            {
                await Until(() => desktop.Started, recording);
                await Task.Delay(1400);
                desktop.Stop();
                string third = await recording;
                var desktopInfo = await Engine.Verify(engine, third, true);
                Check(desktopInfo.Contains("352x240"), "Desktop area recorded " + desktopInfo);
                File.Delete(third);
            }
            finally { desktop.Stop(); }
            string advanced=Path.Combine(root,"Advanced");
            Directory.CreateDirectory(advanced);
            await TestAdvanced(area,screenArea,advanced,engine);
            Directory.Delete(advanced);
            await TestInterruption(target, engine, root);
            await TestEffects(root);
            await TestLoss(root,engine);
            Directory.Delete(root);
        }
        finally { recorder.Stop(); }
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 1) return Views.Run(Path.GetFullPath(args[0]));
        int result = 1;
        using (var sample = new Form { Text = "Noway Shot test surface", ClientSize = new Size(640, 360),
                                       StartPosition = FormStartPosition.CenterScreen, TopMost = true })
        using (var animation = new Timer { Interval = 33 })
        {
            int tick = 0;
            animation.Tick += (s, e) => { tick++; sample.Invalidate(); };
            sample.Paint += (s, e) =>
            {
                e.Graphics.Clear(Color.MidnightBlue);
                e.Graphics.FillEllipse(Brushes.OrangeRed, (tick * 6) % 520, 100, 96, 96);
                e.Graphics.DrawString("Noway Shot  /  " + tick, SystemFonts.MessageBoxFont, Brushes.White, 32, 24);
            };
            sample.Shown += async (s, e) =>
            {
                try { animation.Start(); await Task.Delay(800); await Test(sample); result = 0; }
                catch (Exception ex) { Console.Error.WriteLine(ex); }
                finally { sample.Close(); }
            };
            Application.Run(sample);
        }
        return result;
    }
}
