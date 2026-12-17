using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Threading;
using System.Threading.Tasks;

namespace NowayShot
{
    [DataContract]
    internal sealed class RecordingPlan
    {
        [DataMember] public int Rate = 30;
        [DataMember] public int Replay;
        [DataMember] public int StopSeconds;
        [DataMember] public int PartSeconds;
        [DataMember] public bool Controls = true;
        [DataMember] public bool Stems = true;
        [DataMember] public int Background;
        public bool Pointer, Keys;
        public DateTime? Start;
        public CaptureTarget Second;

        public void Validate()
        {
            if ((Rate != 15 && Rate != 30 && Rate != 60 && Rate != 120) ||
                (Replay != 0 && Replay != 5 && Replay != 15 && Replay != 30) ||
                StopSeconds < 0 || StopSeconds > 86400 ||
                PartSeconds < 0 || PartSeconds > 86400 || Background < 0 || Background > 2)
                throw new InvalidDataException("Check the recording profile values.");
        }

        public bool Due(TimeSpan active) => StopSeconds > 0 && active.TotalSeconds >= StopSeconds;
        public RecordingPlan Copy() => (RecordingPlan)MemberwiseClone();
        public static RecordingPlan Load(string file)
        {
            if (new FileInfo(file).Length > 16384) throw new InvalidDataException("Invalid recording preset.");
            using (var input = File.OpenRead(file))
            {
                var plan = (RecordingPlan)new DataContractJsonSerializer(typeof(RecordingPlan)).ReadObject(input);
                if (plan == null) throw new InvalidDataException("Empty preset.");
                plan.Validate();
                return plan;
            }
        }

        public void Save(string file)
        {
            Validate();
            var tmp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                using (var output = File.Open(tmp, FileMode.CreateNew, FileAccess.Write))
                    new DataContractJsonSerializer(typeof(RecordingPlan)).WriteObject(output, this);
                if (File.Exists(file)) File.Replace(tmp, file, null);
                else File.Move(tmp, file);
            }
            finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }

        public async Task Split(string video, CancellationToken token, Action<int> progress)
        {
            if (PartSeconds <= 0) return;
            long length = await Media.Duration(video), step = PartSeconds * 1000L;
            if (length <= step + 250) return;
            var prefix = Path.Combine(Path.GetDirectoryName(video), Path.GetFileNameWithoutExtension(video));
            int index = 0;
            for (long start=0; start<length; start+=step)
            {
                token.ThrowIfCancellationRequested();
                if (Storage.Check(Path.GetDirectoryName(video)) != SpaceStatus.Ok)
                    throw new IOException("Less than 2 GB free. Automatic parts stopped.");
                long end = start + step;
                if (end + 250 >= length) end = length;
                progress?.Invoke(++index);
                await Media.Export(video, prefix + $" Part {index:000}.mp4", start, end, token);
                if (end == length) break;
            }
        }
    }

    [DataContract]
    internal sealed class Take
    {
        [DataContract]
        internal sealed class Track
        {
            [DataMember] public string name, role;
            [DataMember] public long offsetMs;
        }
        [DataMember] public int version = 1, fps, width, height;
        [DataMember] public long frames, missedSlots, sourceUpdates, videoMs, audioMs, firstVideoMs, lastCameraMs, cameraUpdates;
        [DataMember] public string warning;
        [DataMember] public List<Track> tracks = new List<Track>();

        public void Add(string path, string role, long offset = 0)
        {
            if (!string.IsNullOrEmpty(path)) tracks.Add(new Track { name=Path.GetFileName(path), role=role, offsetMs=offset });
        }

        public static Take Build(Recorder main, string file, int fps, Recorder other, string extra, int expected, string warning)
        {
            var stats = main.Stats ?? new CaptureStats();
            long duration = Math.Max(0,stats.LastVideoMs - stats.FirstVideoMs);
            var take = new Take { fps=fps, width=main.Width, height=main.Height, frames=stats.Frames,
                sourceUpdates=stats.Updates, videoMs=duration, audioMs=stats.AudioMs,
                firstVideoMs=stats.FirstVideoMs, lastCameraMs=stats.LastCameraMs, cameraUpdates=stats.CameraUpdates,
                missedSlots=Math.Max(0, 1 + (duration * fps + 500)/1000 - stats.Frames), warning=warning };
            take.Add(file,"screen");
            take.Add(main.CameraFile,"camera",stats.CameraOffsetMs - stats.FirstVideoMs);
            if (other != null && extra != null)
            {
                long delta = (long)Math.Round((other.Clock - main.Clock) * 1000.0 / Stopwatch.Frequency);
                take.Add(extra,"second",delta + (other.Stats?.FirstVideoMs ?? 0) - stats.FirstVideoMs);
            }
            if (expected == (main.MicFile == null ? 0 : 1) + (main.PcFile == null ? 0 : 1)) {
                take.Add(main.MicFile,"mic",-stats.FirstVideoMs);
                take.Add(main.PcFile,"pc",-stats.FirstVideoMs);
            }
            return take;
        }

        public void Save(string file)
        {
            var tmp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var output = File.Open(tmp,FileMode.CreateNew,FileAccess.Write))
                    new DataContractJsonSerializer(typeof(Take)).WriteObject(output, this);
                File.Move(tmp, file);
            }
            finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }
    }
}
