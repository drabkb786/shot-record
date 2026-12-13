using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace NowayShot
{
    internal sealed class Endpoint
    {
        public string Name { get; }
        public string Id { get; }
        public bool Input { get; }
        public Endpoint(string name, string id, bool input) { Name = name; Id = id; Input = input; }
        public override string ToString() => Name;
    }

    internal static class Media
    {
        internal static string QuoteForCapture(string request) => "\"" + request.Replace("\"", "\\\"") + "\"";

        internal static string Quote(string value)
        {
            if (value.Contains("\"") || value.EndsWith("\\")) throw new ArgumentException("Invalid file name");
            return "\"" + value + "\"";
        }

        private static async Task<string> Command(string args, CancellationToken token, IProgress<int> progress = null)
        {
            string engine = await Task.Run(Engine.Prepare, token);
            token.ThrowIfCancellationRequested();
            using (var child = Engine.Start(engine, args))
            using (token.Register(() => Terminate(child)))
            {
                var errors = child.StandardError.ReadToEndAsync();
                var result = new StringBuilder();
                string line;
                while ((line = await child.StandardOutput.ReadLineAsync()) != null)
                {
                    if (line.StartsWith("progress ") && int.TryParse(line.Substring(9), out int percent))
                        progress?.Report(percent);
                    else result.AppendLine(line);
                }
                await Task.Run(() => child.WaitForExit());
                token.ThrowIfCancellationRequested();
                string message = (await errors).Trim();
                if (child.ExitCode != 0)
                    throw new IOException(message.Length == 0 ? "Windows could not process the video (" + child.ExitCode + ")." : message);
                return result.ToString().Trim();
            }
        }

        private static void Terminate(Process child)
        {
            try { if (!child.HasExited) child.Kill(); }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
        }

        public static async Task<List<Endpoint>> Devices()
        {
            var list = new List<Endpoint>();
            using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10)))
            {
                var text = await Command("--devices", timeout.Token);
                foreach (string line in text.Split('\n'))
                {
                    var parts = line.TrimEnd('\r').Split(new[] { '\t' }, 3);
                    if (parts.Length == 3 && parts[1].Length != 0)
                        list.Add(new Endpoint(parts[2], parts[1], parts[0] == "mic"));
                }
            }
            return list;
        }

        public static async Task Preview(CaptureTarget target, bool cursor, Action<byte[]> receive, CancellationToken token)
        {
            string engine = await Task.Run(Engine.Prepare, token);
            string request = target.Request(5, false, false, cursor);
            token.ThrowIfCancellationRequested();
            using (var child = Engine.Start(engine, QuoteForCapture(request) + " --preview"))
            using (token.Register(() => Terminate(child)))
            {
                var errors = child.StandardError.ReadToEndAsync();
                try
                {
                    string line;
                    while (!token.IsCancellationRequested)
                    {
                        var pending = child.StandardOutput.ReadLineAsync();
                        while (!pending.IsCompleted)
                        {
                            if (await Task.WhenAny(pending, Task.Delay(450, token)) == pending) break;
                            token.ThrowIfCancellationRequested();
                            if (!target.Available()) throw new IOException("Preview source is no longer available.");
                        }
                        line = await pending;
                        if (line == null || token.IsCancellationRequested) break;
                        if (line.StartsWith("preview ")) receive(Convert.FromBase64String(line.Substring(8)));
                    }
                    await Task.Run(() => child.WaitForExit());
                    if (!token.IsCancellationRequested)
                    {
                        var message = (await errors).Trim();
                        throw new IOException("Preview ended (" + child.ExitCode + "). " + (message.Length < 190 ? message : "Refresh the source and try again."));
                    }
                }
                finally { Terminate(child); }
            }
        }

        internal static async Task Frames(string video, long from, long end, Action<long, byte[]> receive, CancellationToken token, Effects effects = null)
        {
            string path = effects?.Active == true ? effects.Write(from, end) : null;
            try
            {
                string command = path == null ? "--frames " + Quote(video) + $" {from} {end}" :
                    "--effects " + Quote(video) + " --watch " + Quote(path);
                await StreamFrames(command, receive, token);
            }
            finally { if (path != null) File.Delete(path); }
        }

        private static async Task StreamFrames(string command, Action<long, byte[]> receive, CancellationToken token)
        {
            string engine = await Task.Run(Engine.Prepare, token);
            token.ThrowIfCancellationRequested();
            using (var child = Engine.Start(engine, command))
            using (token.Register(() => Terminate(child)))
            {
                var errors = child.StandardError.ReadToEndAsync();
                try
                {
                    string line;
                    bool decoded = false;
                    while ((line = await child.StandardOutput.ReadLineAsync()) != null)
                    {
                        token.ThrowIfCancellationRequested();
                        int space = line.IndexOf(' ');
                        if (space <= 0 || !long.TryParse(line.Substring(0, space), out long ms)) continue;
                        receive(ms, Convert.FromBase64String(line.Substring(space + 1)));
                        decoded = true;
                    }
                    await Task.Run(() => child.WaitForExit());
                    token.ThrowIfCancellationRequested();
                    if (child.ExitCode != 0 || !decoded)
                        throw new IOException("Could not show frames (" + child.ExitCode + "). " + await errors);
                }
                finally { Terminate(child); }
            }
        }

        internal static Task Remux(string source, string destination, CancellationToken token) =>
            Command("--remux " + Quote(source) + " " + Quote(destination), token);

        public static async Task<long> Duration(string file)
        {
            using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30)))
            {
                string text = await Command("--duration " + Quote(file), timeout.Token);
                if (!long.TryParse(text, out long ms) || ms <= 0) throw new IOException("Video length is unavailable.");
                return ms;
            }
        }

        internal static bool Reserved(string file) =>
            File.Exists(file) || Directory.Exists(file) || File.Exists(Path.ChangeExtension(file, ".nowayshot"));

        public static async Task Export(string source, string destination, long from, long until,
            CancellationToken token, IProgress<int> progress = null, Effects effects = null, Action<string> stats = null)
        {
            if (from < 0 || until <= from) throw new ArgumentException("Choose a valid time range.");
            token.ThrowIfCancellationRequested();
            if (!ShotProject.IsMp4(destination) || destination.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase) || Reserved(destination))
                throw new IOException("Choose an unused MP4 name without an existing project or .partial suffix.");
            var dir = Path.GetDirectoryName(destination);
            if (Storage.Check(dir) == SpaceStatus.Blocked) throw new IOException("Free more disk space before export.");
            var temp = Path.Combine(dir, ".export-" + Guid.NewGuid().ToString("N") + ".mp4");
            using (File.Open(temp, FileMode.CreateNew, FileAccess.Write)) { }
            try
            {
                if (effects?.Active == true)
                {
                    string plan = effects.Write(from, until);
                    try
                    {
                        var result = await Command("--effects " + Quote(source) + " " + Quote(temp) + " " + Quote(plan), token, progress);
                        stats?.Invoke(result);
                    }
                    finally { File.Delete(plan); }
                }
                else await Command("--trim " + Quote(source) + " " + Quote(temp) + $" {from} {until}", token, progress);
                token.ThrowIfCancellationRequested();
                await Engine.Verify(await Task.Run(Engine.Prepare), temp);
                long duration = await Duration(temp);
                if (Math.Abs(duration - (until - from)) > 300) throw new IOException("Export length did not match the selected range.");
                token.ThrowIfCancellationRequested();
                if (Reserved(destination)) throw new IOException("The output name is already used.");
                File.Move(temp, destination);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
}
