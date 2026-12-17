using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;

[assembly: InternalsVisibleTo("NowayShot.Tests")]

namespace NowayShot
{
    internal enum SpaceStatus { Ok, Warn, Blocked }

    internal static class Storage
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern bool GetDiskFreeSpaceEx(string dir, out ulong free, out ulong total, out ulong diskFree);

        internal static SpaceStatus Assess(ulong? bytes)
        {
            if (!bytes.HasValue) return SpaceStatus.Ok;
            if (bytes < 200UL * 1024 * 1024) return SpaceStatus.Blocked;
            if (bytes < 2UL * 1024 * 1024 * 1024) return SpaceStatus.Warn;
            return SpaceStatus.Ok;
        }

        internal static SpaceStatus Check(string path) =>
            Assess(GetDiskFreeSpaceEx(path, out ulong free, out _, out _) ? free : (ulong?)null);
    }

    internal static class Engine
    {
        public static string Notices()
        {
            using (var stream = typeof(Engine).Assembly.GetManifestResourceStream("Notices"))
            using (var reader = new StreamReader(stream)) return reader.ReadToEnd();
        }

        private static string Hash(Stream data)
        {
            using (var algorithm = SHA256.Create())
                return BitConverter.ToString(algorithm.ComputeHash(data)).Replace("-", "");
        }

        public static string Prepare()
        {
            using (var bytes = typeof(Engine).Assembly.GetManifestResourceStream("Capture.exe"))
            {
                string digest = Hash(bytes);
                string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Noway Shot", "Engine", digest.Substring(0, 20));
                Directory.CreateDirectory(folder);
                string path = Path.Combine(folder, "NowayShot.Capture.exe");
                if (!File.Exists(path))
                {
                    var scratch = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
                    try
                    {
                        bytes.Position = 0;
                        using (var output = File.Open(scratch, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            bytes.CopyTo(output);
                        try { File.Move(scratch, path); }
                        catch (IOException) when (File.Exists(path)) { }
                    }
                    finally { File.Delete(scratch); }
                }
                using (var source = File.OpenRead(path))
                    if (Hash(source) != digest) throw new IOException("The capture component failed verification. Reinstall Noway Shot.");
                return path;
            }
        }

        public static Process Start(string engine, string args)
        {
            var settings = new ProcessStartInfo(engine, args)
            {
                WorkingDirectory = Path.GetDirectoryName(engine),
                CreateNoWindow = true, UseShellExecute = false, RedirectStandardInput = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            settings.EnvironmentVariables["OPENSCREEN_WGC_DISABLE_SECONDARY_WINDOWS"] = "1";
            return Process.Start(settings);
        }

        internal static async Task<string> Verify(string engine, string path, bool full = false)
        {
            using (var check = Start(engine, (full ? "--decode" : "--verify") + " \"" + path + "\""))
            {
                var text = check.StandardOutput.ReadToEndAsync();
                var warnings = check.StandardError.ReadToEndAsync();
                if (!await Task.Run(() => check.WaitForExit(full ? 60000 : 20000)))
                {
                    check.Kill();
                    throw new TimeoutException("The video check timed out. The original file was kept.");
                }
                string result = await text;
                if (check.ExitCode != 0)
                    throw new IOException("Windows could not decode the MP4 (" + check.ExitCode + "). The original was kept. " + await warnings);
                return result.Trim();
            }
        }
    }

    internal sealed class Recorder
    {
        private Process process;
        private bool stopping;
        private bool finalized;
        private string lastError;
        private readonly Stopwatch lifetime = new Stopwatch();
        public event Action<string> Changed;
        public CaptureStats Stats { get; private set; }
        public bool SourceEnded { get; private set; }
        public bool Started { get; private set; }
        public bool Paused { get; private set; }
        public bool Stopping => stopping;
        public string Partial { get; private set; }
        public string CameraFile { get; private set; }
        public string CameraError { get; private set; }

        public Action<string> Message;
        public long Clock { get; private set; }
        public int Width { get; private set; }
        public int Height { get; private set; }
        public string MicFile, PcFile, TrackError;
        public int Replays { get; private set; }

        internal void Send(string command)
        {
            if (process == null || process.HasExited) return;
            try
            {
                var stream = process.StandardInput.BaseStream;
                byte[] packet = Encoding.ASCII.GetBytes(command + "\n");
                stream.Write(packet, 0, packet.Length);
                stream.Flush();
            }
            catch (IOException) { process.StandardInput.Close(); }
            catch (InvalidOperationException) { }
        }

        public void Stop()
        {
            if (stopping) return;
            stopping = true;
            lifetime.Restart();
            Send("stop");
        }

        public void TogglePause()
        {
            if (Started && !stopping) Send(Paused ? "resume" : "pause");
        }

        private async Task ReadEvents(Process child)
        {
            var serializer = new DataContractJsonSerializer(typeof(Dictionary<string, object>),
                new DataContractJsonSerializerSettings { UseSimpleDictionaryFormat = true });
            string line;
            while ((line = await child.StandardOutput.ReadLineAsync()) != null)
            {
                if (!line.StartsWith("{", StringComparison.Ordinal)) continue;
                Dictionary<string, object> message;
                try
                {
                    using (var data = new MemoryStream(Encoding.UTF8.GetBytes(line)))
                        message = (Dictionary<string, object>)serializer.ReadObject(data);
                }
                catch (SerializationException) { continue; }
                catch (ArgumentException) { continue; }
                catch (InvalidOperationException) { continue; }
                if (message == null || !message.TryGetValue("event", out object kind)) continue;
                switch (kind as string)
                {
                    case "capture-stats": Stats = CaptureStats.From(message); continue;
                    case "source-ended": SourceEnded = true; continue;
                    case "replay-busy": Message?.Invoke("A replay is still being saved."); continue;
                    case "replay-saved": ++Replays; Message?.Invoke("Replay saved · " + Replays); continue;
                    case "replay-failed": Message?.Invoke("Replay unavailable. Allow more recording time and check space."); continue;
                    case "recording-started":
                        if (message.TryGetValue("clock",out object stamp)) Clock=Convert.ToInt64(stamp);
                        if (message.TryGetValue("width",out object width)) Width=Convert.ToInt32(width);
                        if (message.TryGetValue("height",out object height)) Height=Convert.ToInt32(height);
                        Started = true;
                        break;
                    case "recording-paused": Paused = true; break;
                    case "recording-resumed": Paused = false; break;
                    case "recording-stopped": finalized = true; break;
                    default: continue;
                }
                Changed?.Invoke((string)kind);
            }
        }

        private async Task ReadErrors(Process child)
        {
            string line;
            while ((line = await child.StandardError.ReadLineAsync()) != null)
                if (line.StartsWith("ERROR:", StringComparison.Ordinal))
                    lastError = line.Substring(6).Trim();
        }

        public async Task<string> Run(CaptureTarget source, string folder, int fps, bool mic, bool sound, bool cursor, string microphone = "", string speaker = "", int camera = -1, bool setupTest = false, RecordingPlan plan = null)
        {
            if (process != null || Partial != null) throw new InvalidOperationException("This session has already been used.");
            Directory.CreateDirectory(folder);
            if (Storage.Check(folder) == SpaceStatus.Blocked)
                throw new IOException("Less than 200 MB free. Choose a different folder.");
            string name = "Noway Shot " + DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss") + " " + Guid.NewGuid().ToString("N").Substring(0, 8);
            string final = Path.Combine(folder, name + ".mp4");
            Partial = Path.Combine(folder, name + ".partial.mp4");
            string engine = await Task.Run(Engine.Prepare);
            if (stopping) throw new OperationCanceledException();
            string webcam = camera == 4 && !setupTest ? Path.Combine(folder, name + " Camera.partial.mp4") : "";
            plan?.Validate();
            string request = source.Request(fps, mic, sound, cursor, microphone, speaker, camera == 4 ? 0 : camera, setupTest, webcam, plan);
            string args = Media.QuoteForCapture(request) + " " + Media.Quote(Partial);
            using (var child = Engine.Start(engine, args))
            {
                process = child;
                lifetime.Start();
                try
                {
                    var events = ReadEvents(child);
                    var errors = ReadErrors(child);
                    var exit = Task.Run(() => child.WaitForExit());
                    while (await Task.WhenAny(exit, Task.Delay(300)) != exit)
                    {
                        if (Started && !stopping && !source.Available())
                        {
                            SourceEnded = true;
                            Stop();
                        }
                        if ((!Started && !stopping && lifetime.Elapsed.TotalSeconds > 30) ||
                            (stopping && lifetime.Elapsed.TotalSeconds > 65))
                        {
                            lastError = "The recording engine did not respond in time.";
                            if (!child.HasExited) child.Kill();
                            break;
                        }
                    }
                    await Task.WhenAll(exit, events, errors);
                    if (stopping && !Started && !finalized) throw new OperationCanceledException();
                    if (child.ExitCode != 0 || !finalized || !File.Exists(Partial))
                        throw new IOException(lastError ?? "Capture stopped unexpectedly (code " + child.ExitCode + ").");
                }
                finally
                {
                    process = null;
                    if (!child.HasExited) child.StandardInput.Close();
                }
            }
            await Engine.Verify(engine, Partial);
            File.Move(Partial, final);
            if (webcam.Length > 0)
            {
                try
                {
                    await Engine.Verify(engine, webcam);
                    var output = Path.Combine(folder, name + " Camera.mp4");
                    File.Move(webcam, output);
                    CameraFile = output;
                }
                catch (Exception ex) { CameraError = "Screen video saved. Separate camera could not be verified. " + ex.Message; }
            }
            if (plan?.Stems == true)
            {
                string Finish(string kind, string suffix)
                {
                    try
                    {
                        string src = Partial + suffix, dst = Path.Combine(folder,name + " " + kind + ".wav");
                        if (new FileInfo(src).Length <= 80) throw new IOException("No samples.");
                        File.Move(src,dst);
                        return dst;
                    }
                    catch (Exception ex)
                    {
                        TrackError = "Mixed sound kept. Check " + kind + " file. " + ex.Message;
                        return null;
                    }
                }
                if (mic) MicFile = Finish("Microphone",".mic.wav");
                if (sound) PcFile = Finish("System",".pc.wav");
            }
            return final;
        }
    }
}
