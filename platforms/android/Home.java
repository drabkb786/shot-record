package my.noway.shot;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.view.*;
import android.widget.*;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Typeface;

public class Home extends Activity {
    private Button record, pause, play;
    private TextView time, status;
    private boolean requesting;
    private Switch mic;
    private boolean withMic;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private GradientDrawable bg(int color) {
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(18));
        shape.setColor(color);
        return shape;
    }

    private <T extends TextView> T item(LinearLayout group, T v, String text, int size, int color) {
        v.setText(text);
        v.setTextColor(color);
        v.setTextSize(size);
        v.setGravity(Gravity.CENTER);
        v.setPadding(dp(12), dp(14), dp(12), dp(14));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(12);
        group.addView(v, params);
        return v;
    }

    private Button action(LinearLayout group, String label, int color, View.OnClickListener fn) {
        Button button = item(group, new Button(this), label, 16, 0xffffffff);
        button.setAllCaps(false);
        button.setBackground(bg(color));
        button.setOnClickListener(fn);
        return button;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView page = new ScrollView(this);
        page.setFillViewport(true);
        page.setBackgroundColor(0xfff4f5fa);
        page.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                         insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        LinearLayout group = new LinearLayout(this);
        group.setOrientation(LinearLayout.VERTICAL);
        group.setGravity(Gravity.CENTER_VERTICAL);
        group.setPadding(dp(22),dp(24),dp(22),dp(24));
        page.addView(group);
        item(group,new TextView(this),"Noway Shot",28,0xff171c35).setTypeface(null, Typeface.BOLD);
        time = item(group,new TextView(this),"00:00:00",38,0xffffffff);
        time.setTypeface(Typeface.MONOSPACE);
        time.setBackground(bg(0xff171c35));
        time.setPadding(0,dp(40),0,dp(40));
        status = item(group,new TextView(this),"Ready",15,0xff383d62);
        mic = item(group,new Switch(this),"Microphone",16,0xff171c35);
        mic.setId(101);
        mic.setShowText(false);
        if (state != null) withMic = state.getBoolean("withMic");
        record = action(group,"Start recording",0xffd93550,v -> {
            if (Capture.active) command("stop"); else request();
        });
        pause = action(group,"Pause",0xff524edf,v -> command("pause"));
        play = action(group,"Watch last recording",0xff282e54,v -> {
            try {
                String url = getSharedPreferences("clips",0).getString("last",null);
                if (url != null) startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(android.net.Uri.parse(url),"video/mp4")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (RuntimeException ex) { explain("Open Movies / Noway Shot in your gallery."); }
        });
        item(group,new TextView(this),"H.264 video  ·  30 fps\nMovies / Noway Shot\nKeep the same orientation during recording.",14,0xff626982);
        setContentView(page);
    }

    private void explain(String message) { Toast.makeText(this,message,Toast.LENGTH_LONG).show(); }

    private void command(String action) {
        startService(new Intent(this,Capture.class).setAction(action));
    }

    private void request() {
        if (requesting) return;
        if (Build.VERSION.SDK_INT == 28 && checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {android.Manifest.permission.WRITE_EXTERNAL_STORAGE},1);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                !getPreferences(0).getBoolean("asked",false)) {
            getPreferences(0).edit().putBoolean("asked",true).apply();
            requestPermissions(new String[] {android.Manifest.permission.POST_NOTIFICATIONS},2);
            return;
        }
        withMic = mic.isChecked();
        if (withMic && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {android.Manifest.permission.RECORD_AUDIO},3);
            return;
        }
        requesting = true;
        startActivityForResult(getSystemService(MediaProjectionManager.class).createScreenCaptureIntent(),30);
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        if (request == 2 || (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)) request();
        else if (request == 3) {
            mic.setChecked(false);
            explain("Microphone disabled. Tap Start to record without audio.");
        }
        else explain("File access is required on Android 9 to save video.");
    }

    @Override protected void onSaveInstanceState(Bundle data) {
        data.putBoolean("withMic",withMic);
        super.onSaveInstanceState(data);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        requesting=false;
        if (request == 30 && result == RESULT_OK && data != null && !Capture.active) {
            try {
                startForegroundService(new Intent(this,Capture.class).setAction("start").putExtra("consent",data).putExtra("mic",withMic));
            } catch (RuntimeException ex) { explain("Keep the app open and grant screen recording access again."); }
        }
    }

    private final Runnable update = new Runnable() {
        @Override public void run() {
            long sec = Capture.total()/1000;
            time.setText(String.format(java.util.Locale.ROOT,"%02d:%02d:%02d",sec/3600,sec/60%60,sec%60));
            status.setText(Capture.state);
            mic.setEnabled(!Capture.active && !requesting);
            if (Capture.active) mic.setChecked(Capture.microphone);
            record.setText(Capture.active ? "Stop and save" : "Start recording");
            pause.setVisibility(Capture.active ? View.VISIBLE : View.GONE);
            pause.setText(Capture.paused ? "Resume" : "Pause");
            play.setVisibility(!Capture.active && getSharedPreferences("clips",0).contains("last") ? View.VISIBLE : View.GONE);
            ui.postDelayed(this,350);
        }
    };

    @Override protected void onResume() { super.onResume(); update.run(); }
    @Override protected void onPause() { ui.removeCallbacks(update); super.onPause(); }
}
