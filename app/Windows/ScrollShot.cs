using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;

namespace NowayShot
{
    internal sealed class ScrollCanvas : IDisposable
    {
        private Bitmap page, previous;
        internal int Height => page?.Height ?? 0;

        private static int Distance(Bitmap old, Bitmap next)
        {
            int h=old.Height,w=old.Width;
            if (h!=next.Height || w!=next.Width || h<64 || w<64) throw new IOException("Select a larger, fixed area.");
            int cols=Math.Min(48,w/2);
            int[] Sample(Bitmap bitmap)
            {
                var pixels=new int[cols*h];
                for(int y=0;y<h;y++) for(int x=0;x<cols;x++)
                {
                    Color c=bitmap.GetPixel((2*x+1)*w/(cols*2),y);
                    pixels[y*cols+x]=(3*c.R+5*c.G+2*c.B)/10;
                }
                return pixels;
            }
            int[] a=Sample(old), b=Sample(next);
            double best=256, second=256;
            int shift=0;
            for (int delta=0;delta<=h*4/5;delta++)
            {
                int sum=0, count=0, lo=255, hi=0;
                for(int y=0;y<h-delta;y+=Math.Max(1,(h-delta)/80))
                    for(int x=0;x<cols;x++)
                    {
                        int value=b[y*cols+x];
                        sum+=Math.Abs(a[(delta+y)*cols+x]-value);
                        lo=Math.Min(lo,value);
                        hi=Math.Max(hi,value);
                        ++count;
                    }
                if (hi-lo<20) continue;
                double score=(double)sum/count;
                if (score<best) { second=best; best=score; shift=delta; }
                else if (score<second) second=score;
            }
            if (shift==0 || best>6 || second<=best+0.03)
                throw new IOException("No unique overlap. Scroll down a little, leave at least 20% in view and retry.");
            return shift;
        }

        public void Append(Bitmap frame)
        {
            int add=previous==null ? frame.Height : Distance(previous,frame);
            if (Height+add>30000 || (long)(Height+add)*frame.Width>40000000) throw new IOException("Image limit reached. Save this page first.");
            var result=new Bitmap(frame.Width,Height+add,PixelFormat.Format24bppRgb);
            try
            {
                using (var g=Graphics.FromImage(result))
                {
                    if (page!=null) g.DrawImageUnscaled(page,0,0);
                    g.DrawImageUnscaled(frame,0,result.Height-frame.Height);
                }
                var copy=(Bitmap)frame.Clone();
                previous?.Dispose();
                previous=copy;
            }
            catch { result.Dispose(); throw; }
            page?.Dispose();
            page=result;
        }

        public void Save(string file)
        {
            if (page==null) throw new InvalidOperationException("Capture an area first.");
            string tmp=file+".tmp";
            using (var output=File.Open(tmp,FileMode.CreateNew,FileAccess.Write))
            {
                try { page.Save(output,ImageFormat.Png); }
                catch { output.Close(); File.Delete(tmp); throw; }
            }
            try { File.Move(tmp,file); }
            finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }

        public void Dispose() { previous?.Dispose(); page?.Dispose(); }
    }

    public partial class MainWindow
    {
        private void StartScroll(object sender,RoutedEventArgs args)
        {
            if (busy || counting || session!=null) return;
            if (AreaMode.IsChecked!=true || selectedArea==null)
            {
                Report("Choose Area and select the scrolling content first. Leave out fixed headers and scroll bars.");
                return;
            }
            StopPreview();
            var target=selectedArea;
            var rect=target.Area;
            rect.Offset(target.Bounds.Location);
            if (rect.Width<64 || rect.Height<64 || (long)rect.Width*rect.Height>12000000)
            {
                Report("Select at least 64 × 64 pixels and at most 12 megapixels.");
                return;
            }
            busy=true;
            using(var page=new ScrollCanvas())
            {
                var note=new TextBlock { Text="Capture the area, scroll down with overlap, then capture again.",TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,0,0,8) };
                var row=new StackPanel { Orientation=Orientation.Horizontal };
                var snap=new Button { Content="Capture area" };
                var save=new Button { Content="Save PNG",IsEnabled=false,Margin=new Thickness(6,0,0,0) };
                var cancel=new Button { Content="Cancel",IsCancel=true,Margin=new Thickness(6,0,0,0) };
                row.Children.Add(snap); row.Children.Add(save); row.Children.Add(cancel);
                var box=new StackPanel { Margin=new Thickness(14) };
                box.Children.Add(note); box.Children.Add(row);
                var dialog=new Window { Title="Scroll shot · Noway Shot",Topmost=true,Content=box,Width=416,SizeToContent=SizeToContent.Height,ResizeMode=ResizeMode.NoResize };
                bool working=false;
                dialog.Closing+=(s,e)=>e.Cancel=working;
                snap.Click+=async (s,e)=>{
                    if (working) return;
                    working=true;
                    row.IsEnabled=false;
                    dialog.Opacity=0;
                    try
                    {
                        await Task.Delay(220);
                        if (!target.Available()) throw new IOException("Display changed. Cancel and select the area again.");
                        using (var frame=new Bitmap(rect.Width,rect.Height))
                        {
                            using (var g=Graphics.FromImage(frame)) g.CopyFromScreen(rect.Location,System.Drawing.Point.Empty,rect.Size);
                            await Task.Run(()=>page.Append(frame));
                        }
                        note.Text=$"{rect.Width} × {page.Height} pixels · Scroll down and capture again.";
                        save.IsEnabled=true;
                    }
                    catch(Exception ex) { note.Text=ex.Message; }
                    finally { working=false; dialog.Opacity=1; row.IsEnabled=true; }
                };
                save.Click+=(s,e)=>{
                    try
                    {
                        Directory.CreateDirectory(folder);
                        if (Storage.Check(folder)==SpaceStatus.Blocked) throw new IOException("Free more disk space first.");
                        string name="Noway Scroll "+DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss")+" "+Guid.NewGuid().ToString("N").Substring(0,6)+".png";
                        page.Save(Path.Combine(folder,name));
                        Hint.Text="Saved in your recording folder · "+name;
                        dialog.Close();
                    }
                    catch(Exception ex) { note.Text=ex.Message; }
                };
                try { WindowState=WindowState.Minimized; dialog.ShowDialog(); }
                finally { WindowState=WindowState.Normal; Activate(); busy=false; }
            }
        }
    }
}
