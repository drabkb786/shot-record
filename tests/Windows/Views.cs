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
        var root = (FrameworkElement)window.Content;
        var image = new RenderTargetBitmap((int)root.ActualWidth, (int)root.ActualHeight, 96, 96, PixelFormats.Pbgra32);
        image.Render(root);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(image));
        using (var output = File.Create(Path.Combine("build", "package", name))) encoder.Save(output);
    }

    private static void Click(Button button) => button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));

    public static int Run(string video)
    {
        int result = 1;
        var app = new App();
        app.InitializeComponent();
        app.StartupUri = null;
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
                Snapshot(main, "NowayShot.png");
                main.AreaMode.IsChecked = true;
                Require(!main.Record.IsEnabled && !main.PreviewButton.IsEnabled && main.AreaButton.IsVisible,
                    "Area mode cannot silently capture a full screen");
                main.Display.IsChecked = true;
                Require(main.Record.IsEnabled, "Return to display mode");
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
                await Task.Delay(700);
                Console.WriteLine("Playback ready=" + editor.Playback.IsEnabled + " " + editor.PlayerStatus.Text);
                Snapshot(editor, "NowayShot-Editor.png");
                var export = Path.Combine(Path.GetDirectoryName(video), "Output.mp4");
                if (File.Exists(export)) File.Delete(export);
                Require(await editor.ExportTo(export), "Editor export " + editor.Note.Text);
                Require(Math.Abs(await Media.Duration(export) - 1200) <= 200, "Editor selection written to disk");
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
