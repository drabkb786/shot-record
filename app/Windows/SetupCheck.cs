using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;

namespace NowayShot
{
    internal sealed class CaptureStats
    {
        public int MicPeak, PcPeak;
        public long FirstVideoMs, LastVideoMs, Frames, Updates, AudioMs, CameraOffsetMs;
        public long MicMs, PcMs, CameraUpdates, LastCameraMs;

        public static CaptureStats From(Dictionary<string,object> values)
        {
            long Read(string key) => values.TryGetValue(key, out var value) && value is int i ? i :
                value is long n ? n : 0;
            return new CaptureStats
            {
                MicPeak = (int)Read("micPeak"), PcPeak = (int)Read("pcPeak"),
                MicMs = Read("micMs"), PcMs = Read("pcMs"), CameraUpdates = Read("cameraUpdates"),
                FirstVideoMs=Read("firstVideoMs"), LastVideoMs=Read("lastVideoMs"),
                Frames=Read("videoFrames"), Updates=Read("sourceFrames"), AudioMs=Read("audioMs"),
                CameraOffsetMs=Read("cameraOffsetMs"), LastCameraMs = Read("lastCameraMs")
            };
        }

        public string Warning(bool mic, bool pc, bool camera, long elapsedMs)
        {
            var issues = new List<string>();
            if (mic && MicPeak == 0) issues.Add("no microphone signal");
            if (pc && PcPeak == 0) issues.Add("no PC audio signal");
            if (camera && (CameraUpdates == 0 || LastCameraMs + 3000 < elapsedMs))
                issues.Add("webcam frames missing");
            return issues.Count == 0 ? null : "Check recording before sharing · " + string.Join(", ", issues);
        }
    }

    internal sealed class CheckResult
    {
        public string Name { get; }
        public string Detail { get; }
        public bool? Passed { get; }
        public string State { get; }
        public string Tint => Passed == true ? "#08785F" : Passed == false ? "#A73A10" : "#60687F";
        public CheckResult(string name, string detail, bool? passed, string state = null)
        {
            Name = name;
            Detail = detail;
            Passed = passed;
            State = state ?? (passed == true ? "PASS" : passed == false ? "CHECK" : "OFF");
        }
    }

    internal static class SetupCheck
    {
        internal static List<CheckResult> Inspect(string decoded, CaptureStats stats, int fps, bool mic,
            bool pc, bool camera, bool interrupted)
        {
            var match = Regex.Match(decoded, @"H264 (\d+x\d+) decoded=(\d+) span_ms=(\d+)\s+audio_peak=(-?\d+) active_ms=(\d+)");
            if (!match.Success || stats == null) throw new InvalidOperationException("Incomplete test results. Play the test clip to review it.");
            int frames = int.Parse(match.Groups[2].Value);
            long span = long.Parse(match.Groups[3].Value);
            int peak = int.Parse(match.Groups[4].Value);
            long activity = long.Parse(match.Groups[5].Value);
            double measured = (frames - 1) * 1000.0 / Math.Max(1, span);
            bool complete = !interrupted && span >= 7000;
            var results = new List<CheckResult>();
            string video = $"{match.Groups[1].Value}  ·  {frames} frames  ·  {span / 1000.0:F1} s  ·  {measured:F1} fps";
            long missed=Math.Max(0,1+(span*fps+500)/1000-frames);
            video += $"  ·  {missed} estimated missed slots";
            if (!complete) video += "  ·  Ended early";
            else if (measured < fps * .90) video += "  ·  Try a lower frame rate";
            results.Add(new CheckResult("Video", video, complete && measured >= fps * .90));
            results.Add(Signal("Microphone", mic, stats.MicPeak, stats.MicMs, "Speak near the selected mic."));
            results.Add(Signal("PC audio", pc, stats.PcPeak, stats.PcMs, "Play sound on the selected output."));
            var saved=Signal("Saved audio", mic || pc, peak, activity, "Listen to the saved clip.");
            var pts=Regex.Match(decoded,@"audio_start_ms=(-?\d+) audio_end_ms=(-?\d+)");
            if ((mic || pc) && pts.Success)
            {
                long first=long.Parse(pts.Groups[1].Value);
                long tail=long.Parse(pts.Groups[2].Value)-span-1000/fps;
                saved=new CheckResult("Saved audio",saved.Detail+$"  ·  Start {first} ms, end vs video {tail:+0;-0;0} ms",
                    saved.Passed==true && Math.Abs(first)<=150 && Math.Abs(tail)<=150);
            }
            results.Add(saved);
            if (!camera) results.Add(new CheckResult("Webcam", "Disabled for this test", null));
            else
            {
                bool live = stats.CameraUpdates >= 2 && stats.LastCameraMs + 2000 >= span;
                results.Add(new CheckResult("Webcam", live ? $"{stats.CameraUpdates} updates · Start {stats.CameraOffsetMs-stats.FirstVideoMs} ms · Last update {stats.LastVideoMs-stats.LastCameraMs} ms before end"
                    : "No recent visible frames. Check privacy settings and lighting.", live));
            }
            return results;
        }

        private static CheckResult Signal(string name, bool enabled, int peak, long active, string suggestion)
        {
            if (!enabled) return new CheckResult(name, "Disabled for this test", null);
            if (peak < 0) return new CheckResult(name, peak == -1 ? "Audio track missing" : "Audio could not be decoded", false);
            if (peak == 0) return new CheckResult(name, "Silent. " + suggestion, false);
            string level = (20 * Math.Log10(peak / 32768.0)).ToString("0.0", CultureInfo.CurrentCulture);
            bool audible = active >= 50;
            return new CheckResult(name, "Peak " + level + " dBFS" + (audible ? "  ·  Signal detected" :
                "  ·  Weak or brief. " + suggestion), audible);
        }

        internal static string Summary(IEnumerable<CheckResult> results, int targetFps) =>
            "Noway Shot Studio 2.0 Alpha 4" +
            $" · Windows x64 · Target {targetFps} fps" + Environment.NewLine +
            string.Join(Environment.NewLine, results.Select(item => $"{item.Name}  {item.State}  {item.Detail}"));
    }
}
