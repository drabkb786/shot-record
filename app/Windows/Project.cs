using System;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace NowayShot
{
    [DataContract]
    internal sealed class ShotProject
    {
        [DataMember(Name = "version", IsRequired = true)] private int version = 1;
        [DataMember(Name = "video", IsRequired = true)] private string video;
        [DataMember(Name = "startMs", IsRequired = true)] public long Start { get; set; }
        [DataMember(Name = "endMs", IsRequired = true)] public long End { get; set; }
        [DataMember(Name = "effects", EmitDefaultValue = false)] public Effects Style = new Effects();
        public string FileName { get; private set; }
        public string Source => Path.Combine(Path.GetDirectoryName(FileName), video);

        private static DataContractJsonSerializer Serializer() => new DataContractJsonSerializer(typeof(ShotProject), new DataContractJsonSerializerSettings { MaxItemsInObjectGraph = 6000000 });

        public static ShotProject New(string media)
        {
            if (!IsMp4(media) || media.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase) || !File.Exists(media)) throw new IOException("Choose a local MP4 recording.");
            return new ShotProject { FileName = Path.ChangeExtension(Path.GetFullPath(media), ".nowayshot"), video = Path.GetFileName(media) };
        }

        public static bool IsMp4(string file) => string.Equals(Path.GetExtension(file), ".mp4", StringComparison.OrdinalIgnoreCase);

        public static ShotProject Open(string file)
        {
            file = Path.GetFullPath(file);
            if (IsMp4(file))
            {
                var project = New(file);
                if (!File.Exists(project.FileName)) return project;
                file = project.FileName;
            }
            if (!file.EndsWith(".nowayshot", StringComparison.OrdinalIgnoreCase) || new FileInfo(file).Length > 67108864)
                throw new InvalidDataException("Choose a Noway Shot project or MP4 file.");
            ShotProject loaded;
            using (var input = File.OpenRead(file))
                loaded = (ShotProject)Serializer().ReadObject(input);
            if (loaded == null || loaded.version != 1 || string.IsNullOrWhiteSpace(loaded.video) ||
                loaded.video.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || !IsMp4(loaded.video) ||
                !string.Equals(Path.GetFileNameWithoutExtension(loaded.video), Path.GetFileNameWithoutExtension(file), StringComparison.OrdinalIgnoreCase) ||
                loaded.Start < 0 || loaded.End < 0 || (loaded.End != 0 && loaded.End <= loaded.Start))
                throw new InvalidDataException("This project is invalid or from a newer version.");
            if (loaded.Style == null) loaded.Style = new Effects();
            loaded.Style.Check();
            loaded.FileName = file;
            if (loaded.Source.EndsWith(Recovery.Suffix, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Recover this recording before editing.");
            if (!File.Exists(loaded.Source)) throw new FileNotFoundException("Put the original MP4 beside this project.", loaded.Source);
            return loaded;
        }

        public void Save()
        {
            if (Start < 0 || End < 0 || (End != 0 && End <= Start)) throw new ArgumentException("Invalid trim range.");
            Style.Check();
            string staging = FileName + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var output = File.Open(staging, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    Serializer().WriteObject(output, this);
                    output.Flush(true);
                }
                if (File.Exists(FileName)) File.Replace(staging, FileName, null);
                else File.Move(staging, FileName);
            }
            finally { if (File.Exists(staging)) File.Delete(staging); }
        }
    }

    internal static class Recovery
    {
        public const string Suffix = ".partial.mp4";
        public static string Destination(string file)
        {
            if (!file.EndsWith(Suffix, StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Choose a partial MP4.");
            return file.Substring(0, file.Length - Suffix.Length) + " (recovered).mp4";
        }

        private static ulong Number(BinaryReader reader, int count)
        {
            ulong value = 0;
            for (int i = 0; i < count; ++i) value = (value << 8) | reader.ReadByte();
            return value;
        }

        internal static long CompleteBytes(Stream file)
        {
            long valid = 0;
            bool metadata = false, media = false, fragment = false;
            file.Position = 0;
            using (var reader = new BinaryReader(file, Encoding.ASCII, true))
            {
                while (file.Length - file.Position >= 8)
                {
                    long start = file.Position;
                    ulong size = Number(reader, 4);
                    string kind = Encoding.ASCII.GetString(reader.ReadBytes(4));
                    if (size == 1)
                    {
                        if (file.Length - file.Position < 8) break;
                        size = Number(reader, 8);
                    }
                    if (size == 0) size = (ulong)(file.Length - start);
                    if (size < (ulong)(file.Position - start) || size > (ulong)(file.Length - start)) break;
                    file.Position = start + (long)size;
                    if (kind == "moov") metadata = true;
                    if (kind == "moof") fragment = true;
                    if (kind == "mdat") { media = true; fragment = false; }
                    if (metadata && media && !fragment) valid = file.Position;
                }
            }
            return valid;
        }

        public static async Task<string> Restore(string path, CancellationToken token)
        {
            var final = Destination(path);
            if (Media.Reserved(final)) throw new IOException("A recovered video or matching project already exists.");
            string temp = final + "." + Guid.NewGuid().ToString("N") + ".mp4";
            try
            {
                await Task.Run(() =>
                {
                    using (var source = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.None))
                    {
                        long remaining = CompleteBytes(source);
                        if (remaining == 0) throw new InvalidDataException("No complete video fragment with MP4 metadata was found. The original was kept.");
                        source.Position = 0;
                        using (var destination = File.Open(temp, FileMode.CreateNew, FileAccess.Write))
                        {
                            var buffer = new byte[1024 * 512];
                            while (remaining > 0)
                            {
                                token.ThrowIfCancellationRequested();
                                int n = source.Read(buffer, 0, (int)Math.Min(remaining, buffer.Length));
                                if (n == 0) throw new EndOfStreamException();
                                destination.Write(buffer, 0, n);
                                remaining -= n;
                            }
                        }
                    }
                }, token);
                await Engine.Verify(await Task.Run(Engine.Prepare, token), temp);
                try { await Media.Duration(temp); }
                catch (IOException)
                {
                    var rebuilt = temp + ".rebuilt.mp4";
                    try
                    {
                        await Media.Remux(temp, rebuilt, token);
                        await Engine.Verify(await Task.Run(Engine.Prepare, token), rebuilt);
                        await Media.Duration(rebuilt);
                        token.ThrowIfCancellationRequested();
                        File.Move(rebuilt, final);
                        return final;
                    }
                    finally { if (File.Exists(rebuilt)) File.Delete(rebuilt); }
                }
                token.ThrowIfCancellationRequested();
                File.Move(temp, final);
                return final;
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
}
