using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.IO;
using System.Runtime.Serialization.Json;
using System.Windows.Forms;

namespace NowayShot
{
    internal sealed class CaptureTarget
    {
        public string Title { get; }
        public IntPtr Handle { get; }
        private readonly uint pid;
        private readonly string device;
        private readonly Rectangle bounds;
        public Rectangle Bounds => bounds;
        public Rectangle Area { get; private set; }
        public CaptureTarget WithArea(Rectangle area)
        {
            if (area.X < 0 || area.Y < 0 || area.Width < 16 || area.Height < 16 ||
                (area.Width & 1) != 0 || (area.Height & 1) != 0 ||
                (!IsWindow && (area.X > bounds.Width - area.Width || area.Y > bounds.Height - area.Height)))
                throw new ArgumentOutOfRangeException(nameof(area), "Select an area inside one display.");
            return new CaptureTarget(Title, Handle, pid, device, bounds) { Area = area };
        }

        public bool IsWindow => Handle != IntPtr.Zero;
        public override string ToString() => Title;

        private CaptureTarget(string title, IntPtr handle, uint process, string display, Rectangle rect)
        {
            Title = title;
            Handle = handle;
            pid = process;
            device = display;
            bounds = rect;
        }

        public static CaptureTarget FromWindow(IntPtr handle, string name)
        {
            if (handle == IntPtr.Zero || GetWindowThreadProcessId(handle, out uint process) == 0)
                throw new InvalidOperationException("That window is no longer available.");
            return new CaptureTarget(name, handle, process, null, Rectangle.Empty);
        }

        public static List<CaptureTarget> List(bool windows)
        {
            var targets = new List<CaptureTarget>();
            if (!windows)
            {
                int i = 0;
                foreach (var screen in Screen.AllScreens.OrderByDescending(s => s.Primary))
                {
                    var rect = screen.Bounds;
                    var label = $"Display {++i}   ·   {rect.Width} × {rect.Height}" + (screen.Primary ? "   ·   Main" : "");
                    targets.Add(new CaptureTarget(label, IntPtr.Zero, 0, screen.DeviceName, rect));
                }
                return targets;
            }
            int self = Process.GetCurrentProcess().Id;
            EnumWindows((h, unused) =>
            {
                if (!IsWindowVisible(h) || IsIconic(h) || h == GetShellWindow() ||
                    GetWindowThreadProcessId(h, out uint owner) == 0 || owner == self) return true;
                if (DwmGetWindowAttribute(h, 14, out int cloaked, 4) == 0 && cloaked != 0) return true;
                var buffer = new StringBuilder(512);
                if (GetWindowText(h, buffer, buffer.Capacity) > 0 && !string.IsNullOrWhiteSpace(buffer.ToString()))
                    targets.Add(new CaptureTarget(buffer.ToString(), h, owner, null, Rectangle.Empty));
                return true;
            }, IntPtr.Zero);
            return targets;
        }

        public bool Available()
        {
            if (IsWindow)
                return GetWindowThreadProcessId(Handle, out uint current) != 0 && pid == current &&
                    IsWindowVisible(Handle) && !IsIconic(Handle);
            return Screen.AllScreens.Any(s => s.DeviceName == device && s.Bounds == bounds);
        }

        public string Request(int fps, bool mic, bool sound, bool cursor, string microphone = "", string speaker = "", int camera = -1, bool setupTest = false, string webcamPath = "", RecordingPlan plan = null)
        {
            if (!Available()) throw new InvalidOperationException(IsWindow
                ? "Restore the selected window and refresh the list."
                : "Your display layout changed. Refresh the source list.");
            var request = new Dictionary<string, object>
            {
                ["stems"] = plan?.Stems == true && (mic || sound),
                ["replaySeconds"] = plan?.Replay ?? 0, ["backdrop"] = plan?.Background ?? 0,
                ["presenter"] = plan?.Pointer == true || plan?.Keys == true,
                ["schemaVersion"] = 3, ["setupTest"] = setupTest,
                ["webcamEnabled"] = camera >= 0, ["webcamPath"] = webcamPath, ["cameraCorner"] = Math.Max(camera,0),
                ["isArea"] = !Area.IsEmpty, ["areaX"] = Area.X, ["areaY"] = Area.Y,
                ["areaWidth"] = Area.Width, ["areaHeight"] = Area.Height,
                ["microphoneDeviceId"] = mic ? microphone : "",
                ["speakerDeviceId"] = sound ? speaker : "",
                ["sourceType"] = IsWindow ? "window" : "display",
                ["windowHandle"] = Handle.ToInt64().ToString(CultureInfo.InvariantCulture),
                ["ownerPid"] = pid,
                ["hasDisplayBounds"] = !IsWindow,
                ["displayX"] = bounds.X, ["displayY"] = bounds.Y,
                ["displayW"] = bounds.Width, ["displayH"] = bounds.Height,
                ["fps"] = fps,
                ["captureMic"] = mic, ["captureSystemAudio"] = sound, ["captureCursor"] = cursor
            };
            using (var bytes = new MemoryStream())
            {
                var json = new DataContractJsonSerializer(request.GetType(), new DataContractJsonSerializerSettings { UseSimpleDictionaryFormat = true });
                json.WriteObject(bytes, request);
                return Encoding.UTF8.GetString(bytes.ToArray());
            }
        }

        private delegate bool Visitor(IntPtr handle, IntPtr data);
        [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor callback, IntPtr data);
        [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr handle);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr handle);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr handle, StringBuilder text, int limit);
        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr handle, int attribute, out int value, int size);
    }
}
