using System;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;

namespace NowayShot
{
    public partial class RecordingOptions : Window
    {
        internal RecordingPlan Plan { get; private set; }
        private static readonly int[] Rates = {15,30,60,120};
        private static readonly int[] Seconds = {0,5,15,30};

        internal RecordingOptions(RecordingPlan plan)
        {
            InitializeComponent();
            Height = Math.Min(Height,SystemParameters.WorkArea.Height);
            foreach (int rate in Rates) Fps.Items.Add(rate+" fps");
            foreach (int n in Seconds) Buffer.Items.Add(n==0 ? "Replay off" : "Replay · "+n+"s");
            Extra.Items.Add("Off  ·  Record one source");
            Extra.SelectedIndex = 0;
            if (plan.Second != null) Extra.SelectedIndex = Extra.Items.Add(plan.Second);
            foreach (var source in CaptureTarget.List(false).Concat(CaptureTarget.List(true)))
                if (plan.Second == null || !Same(plan.Second,source)) Extra.Items.Add(source);
            var when = plan.Start ?? DateTime.Now.AddMinutes(5);
            StartDate.SelectedDate=when.Date;
            StartTime.Text=when.ToString("HH:mm",CultureInfo.InvariantCulture);
            Schedule.IsChecked=plan.Start.HasValue;
            Keys.IsChecked=plan.Keys;
            Pointer.IsChecked=plan.Pointer;
            Preset.SelectedIndex=0;
            Fill(plan);
        }

        internal static bool Same(CaptureTarget a,CaptureTarget b) =>
            a.Handle==b.Handle && (a.IsWindow || a.Bounds==b.Bounds && a.Area==b.Area);

        private void Fill(RecordingPlan plan)
        {
            Fps.SelectedIndex=Array.IndexOf(Rates,plan.Rate);
            Buffer.SelectedIndex=Array.IndexOf(Seconds,plan.Replay);
            Bar.IsChecked=plan.Controls;
            Audio.IsChecked=plan.Stems;
            Backdrop.SelectedIndex=plan.Background;
            StopAt.Text=$"{plan.StopSeconds/3600}:{plan.StopSeconds/60%60:00}:{plan.StopSeconds%60:00}";
            Parts.Text=(plan.PartSeconds/60).ToString();
        }

        private void Pick(object sender,SelectionChangedEventArgs e)
        {
            if (Preset.SelectedIndex==1) Fill(new RecordingPlan { Replay=15 });
            if (Preset.SelectedIndex==2) Fill(new RecordingPlan { Rate=60, Replay=30 });
            if (Preset.SelectedIndex==3) Fill(new RecordingPlan { Rate=15, Controls=false, Stems=false });
            if (Preset.SelectedIndex==4) Fill(new RecordingPlan { PartSeconds=1200 });
        }

        internal RecordingPlan Values(bool session)
        {
            var hms=StopAt.Text.Trim().Split(':');
            if (hms.Length!=3 || !int.TryParse(hms[0],out int h) || h<0 || h>24 ||
                !int.TryParse(hms[1],out int m) || m<0 || m>59 || !int.TryParse(hms[2],out int s) || s<0 || s>59 ||
                !int.TryParse(Parts.Text,out int minutes) || minutes<0 || minutes>1440)
                throw new FormatException("Use h:mm:ss for the timer and whole minutes for split files. Maximum 24 hours.");
            var plan = new RecordingPlan { Rate=Rates[Fps.SelectedIndex], Replay=Seconds[Buffer.SelectedIndex],
                StopSeconds=h*3600+m*60+s, PartSeconds=minutes*60, Controls=Bar.IsChecked==true,
                Background=Backdrop.SelectedIndex, Stems=Audio.IsChecked==true };
            plan.Validate();
            if (!session) return plan;
            plan.Second=Extra.SelectedItem as CaptureTarget;
            plan.Pointer=Pointer.IsChecked==true;
            plan.Keys=Keys.IsChecked==true;
            if (Schedule.IsChecked==true)
            {
                if (!StartDate.SelectedDate.HasValue || !DateTime.TryParseExact(StartTime.Text.Trim(),"HH:mm",
                    CultureInfo.InvariantCulture,DateTimeStyles.None,out var time))
                    throw new FormatException("Select a date and enter a local start time such as 14:30.");
                var when=StartDate.SelectedDate.Value.Date+time.TimeOfDay;
                if (when <= DateTime.Now || TimeZoneInfo.Local.IsInvalidTime(when) || TimeZoneInfo.Local.IsAmbiguousTime(when))
                    throw new FormatException("Choose a future start time outside a clock change.");
                plan.Start=when;
            }
            return plan;
        }

        private void Apply(object sender,RoutedEventArgs e)
        {
            try { Plan=Values(true); DialogResult=true; }
            catch(Exception ex) { MessageBox.Show(this,ex.Message,Title); }
        }

        private void LoadPlan(object sender,RoutedEventArgs e)
        {
            var picker=new OpenFileDialog { Filter="Recording profile|*.nprofile" };
            try
            {
                if (picker.ShowDialog(this)!=true) return;
                Preset.SelectedIndex=0;
                Fill(RecordingPlan.Load(picker.FileName));
            }
            catch(Exception ex) { MessageBox.Show(this,ex.Message,Title); }
        }

        private void SavePlan(object sender,RoutedEventArgs e)
        {
            var picker=new SaveFileDialog { FileName="My recording", DefaultExt=".nprofile", Filter="Recording profile|*.nprofile" };
            try
            {
                var plan=Values(false);
                if (picker.ShowDialog(this)==true) plan.Save(picker.FileName);
            }
            catch(Exception ex) { MessageBox.Show(this,ex.Message,Title); }
        }
    }
}
