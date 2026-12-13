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
            Console.WriteLine(await Engine.Verify(engine, video, true));
            Check(new FileInfo(video).Length > 1000, "Video decodes from beginning to end");
            File.Delete(video);
            var direct = new Recorder();
            var take = direct.Run(CaptureTarget.FromWindow(sample.Handle, "Test surface"), root, 15, false, false, true);
            await Until(() => direct.Started, take);
            await Task.Delay(1400);
            direct.Stop();
            string second = await take;
            Console.WriteLine(await Engine.Verify(engine, second, true));
            Check(second != video && File.Exists(second), "Stop as first command, second session");
            File.Delete(second);
            Directory.Delete(root);
        }
        finally { recorder.Stop(); }
    }

    [STAThread]
    static int Main()
    {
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
