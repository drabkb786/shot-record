using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace NowayShot
{
    [DataContract]
    internal sealed class Cue
    {
        [DataMember] public int Kind, X, Y, W, H, Level;
        [DataMember] public long Start, End;
        [DataMember] public string Text;
        public override string ToString()
        {
            string name = Kind == 1 ? "Zoom " + Level + "%" : Kind == 2 ? "Blur" : "Caption";
            return $"{TimeSpan.FromMilliseconds(Start):hh\\:mm\\:ss\\.f}   {name}";
        }
    }

    [DataContract]
    internal sealed class PointerSample
    {
        [DataMember] public int T, X, Y;
        [DataMember] public bool Click;
    }

    [DataContract]
    internal sealed class Effects
    {
        [DataMember] public bool Halo, Follow;
        [DataMember] public List<Cue> Cues = new List<Cue>();
        [DataMember] public List<PointerSample> Points = new List<PointerSample>();
        public bool Active => Cues.Count > 0 || (Points.Count > 0 && (Halo || Follow));

        public void Check()
        {
            if (Cues == null || Points == null || Cues.Count > 2000 || Points.Count > 1000000 ||
                Cues.Any(c => c == null || c.Kind < 1 || c.Kind > 3 || c.Start < 0 || c.End <= c.Start ||
                    c.End > 1000000000 || c.X < 0 || c.X > 10000 || c.Y < 0 || c.Y > 10000 ||
                    c.W < 0 || c.H < 0 || c.W > 10000-c.X || c.H > 10000-c.Y ||
                    c.Level < 0 || c.Level > 400 || c.Text?.Length > 600 ||
                    (c.Kind == 1 && c.Level < 100) || (c.Kind == 2 && (c.W == 0 || c.H == 0)) ||
                    (c.Kind == 3 && string.IsNullOrWhiteSpace(c.Text))))
                throw new InvalidDataException("Invalid effect or time range.");
            int last = -1;
            foreach (var p in Points)
            {
                if (p == null || p.T < 0 || p.T < last || p.T > 1000000000 ||
                    p.X < 0 || p.X > 10000 || p.Y < 0 || p.Y > 10000)
                    throw new InvalidDataException("Invalid cursor data.");
                last = p.T;
            }
        }

        public string Write(long start, long end)
        {
            Check();
            string path = Path.Combine(Path.GetTempPath(), "Noway-" + Guid.NewGuid().ToString("N") + ".bin");
            try
            {
                using (var file = new BinaryWriter(File.Open(path, FileMode.CreateNew, FileAccess.Write)))
                {
                    file.Write(checked((int)start)); file.Write(checked((int)end));
                    file.Write(Halo ? 1 : 0); file.Write(Follow ? 1 : 0);
                    file.Write(Cues.Count);
                    foreach (var c in Cues)
                    {
                        file.Write(c.Kind); file.Write((int)c.Start); file.Write((int)c.End);
                        file.Write(c.X); file.Write(c.Y); file.Write(c.W); file.Write(c.H); file.Write(c.Level);
                        var bytes = Encoding.Unicode.GetBytes(c.Text ?? "");
                        file.Write(bytes.Length / 2); file.Write(bytes);
                    }
                    file.Write(Points.Count);
                    foreach (var p in Points) { file.Write(p.T); file.Write(p.X); file.Write(p.Y); file.Write(p.Click ? 1 : 0); }
                }
                return path;
            }
            catch { File.Delete(path); throw; }
        }
    }

    internal static class Batch
    {
        public static async Task<int> Export(string[] sources, string folder, CancellationToken token, Action<int,string> report)
        {
            int completed = 0;
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var file in sources)
            {
                token.ThrowIfCancellationRequested();
                try
                {
                    if (file.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Recover the recording first.");
                    var project = ShotProject.Open(file);
                    if (!seen.Add(project.Source)) { report(completed, "Skipped duplicate " + Path.GetFileName(file)); continue; }
                    string name = Path.GetFileNameWithoutExtension(project.Source);
                    string output = Path.Combine(folder, name + " - edited.mp4");
                    int index = 2;
                    while (Media.Reserved(output)) output = Path.Combine(folder, name + " - edited " + index++ + ".mp4");
                    long duration = await Media.Duration(project.Source);
                    long end = project.End == 0 ? duration : project.End;
                    if (end > duration) throw new InvalidDataException("Saved trim exceeds the original duration.");
                    await Media.Export(project.Source, output, project.Start, end, token, null, project.Style);
                    report(++completed, "Saved " + Path.GetFileName(output));
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
                catch (Exception ex) { report(completed, Path.GetFileName(file) + " — " + ex.Message); }
            }
            return completed;
        }
    }
}
