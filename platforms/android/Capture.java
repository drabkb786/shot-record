package my.noway.shot;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import java.io.*;
import java.util.UUID;

public class Capture extends Service {
    static boolean active, paused, microphone;
    static String state = "Ready to record";
    private static long recorded, began;
    private MediaProjection projection;
    private MediaRecorder recorder;
    private VirtualDisplay display;
    private ParcelFileDescriptor handle;
    private Uri uri;
    private File legacy;
    private boolean ending;
    private String name;

    static long total() { return recorded + (active && !paused ? SystemClock.elapsedRealtime()-began : 0); }

    @Override public IBinder onBind(Intent intent) { return null; }

    private Notification notification() {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this,0,new Intent(this,Home.class),flags);
        PendingIntent stop = PendingIntent.getService(this,1,new Intent(this,Capture.class).setAction("stop"),flags);
        PendingIntent toggle = PendingIntent.getService(this,2,new Intent(this,Capture.class).setAction("pause"),flags);
        return new Notification.Builder(this,"capture")
            .setContentTitle("Noway Shot").setContentText(paused ? "Paused" : microphone ? "Recording screen and microphone" : "Recording your screen")
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .setSmallIcon(android.R.drawable.presence_video_online)
            .addAction(new Notification.Action.Builder(null,paused ? "Resume" : "Pause",toggle).build())
            .addAction(new Notification.Action.Builder(null,"Stop and save",stop).build()).build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent == null || ending) { stopSelf(); return START_NOT_STICKY; }
        try {
            if ("start".equals(intent.getAction()) && !active) {
                microphone=intent.getBooleanExtra("mic",false);
                start(intent.getParcelableExtra("consent"));
            } else if ("pause".equals(intent.getAction()) && active) {
                if (paused) {
                    recorder.resume();
                    began=SystemClock.elapsedRealtime();
                } else {
                    recorder.pause();
                    recorded=total();
                }
                paused=!paused;
                state=paused ? "Paused" : "Recording";
                getSystemService(NotificationManager.class).notify(48,notification());
            } else if ("stop".equals(intent.getAction()) || !active) finish();
        } catch (Exception error) {
            finish();
            if (!state.startsWith("Saved")) state="Could not record. Check screen capture access and available storage.";
        }
        return START_NOT_STICKY;
    }

    private void start(Intent consent) throws Exception {
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("capture","Recording controls",NotificationManager.IMPORTANCE_LOW));
        if (Build.VERSION.SDK_INT >= 29) {
            int type=ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            if (Build.VERSION.SDK_INT >= 30 && microphone) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            startForeground(48,notification(),type);
        }
        else startForeground(48,notification());
        projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,consent);
        projection.registerCallback(new MediaProjection.Callback() {
            @Override public void onStop() { finish(); }
        },new Handler(Looper.getMainLooper()));
        DisplayMetrics metrics=new DisplayMetrics();
        getSystemService(WindowManager.class).getDefaultDisplay().getRealMetrics(metrics);
        double scale=Math.min(1.0,Math.min(1920.0/Math.max(metrics.widthPixels,metrics.heightPixels),
                                          1080.0/Math.min(metrics.widthPixels,metrics.heightPixels)));
        int width=(int)(metrics.widthPixels*scale) & ~15, height=(int)(metrics.heightPixels*scale) & ~15;
        name="Noway Shot " + new java.text.SimpleDateFormat("yyyyMMdd HHmmss",java.util.Locale.ROOT)
            .format(new java.util.Date()) + "-" + UUID.randomUUID().toString().substring(0,6) + ".mp4";
        recorder=Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        if (microphone) recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
        recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE);
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        if (microphone) {
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioChannels(1);
            recorder.setAudioSamplingRate(44100);
            recorder.setAudioEncodingBitRate(96000);
        }
        recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
        recorder.setVideoSize(width,height);
        recorder.setVideoFrameRate(30);
        recorder.setVideoEncodingBitRate(Math.max(1500000,width*height*4));
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Video.Media.DISPLAY_NAME,name);
            values.put(MediaStore.Video.Media.MIME_TYPE,"video/mp4");
            values.put(MediaStore.Video.Media.RELATIVE_PATH,"Movies/Noway Shot");
            values.put(MediaStore.Video.Media.IS_PENDING,1);
            uri = getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI,values);
            if (uri == null) throw new IOException();
            handle=getContentResolver().openFileDescriptor(uri,"rw");
            recorder.setOutputFile(handle.getFileDescriptor());
        } else {
            File dir=new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),"Noway Shot");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
            legacy=new File(dir,name);
            recorder.setOutputFile(legacy.getAbsolutePath());
        }
        long free = Environment.getExternalStorageDirectory().getUsableSpace();
        if (free > 0 && free < 200L*1024*1024) throw new IOException("Not enough free space.");
        if (free > 0) recorder.setMaxFileSize(free - 128L*1024*1024);
        recorder.setOnInfoListener((r,what,extra) -> {
            if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED) finish();
        });
        recorder.setOnErrorListener((r,what,extra) -> finish());
        recorder.prepare();
        display=projection.createVirtualDisplay("Noway Shot",width,height,metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,recorder.getSurface(),null,null);
        if (display == null) throw new IOException();
        recorder.start();
        began=SystemClock.elapsedRealtime();
        recorded=0;
        active=true;
        paused=false;
        state="Recording";
    }

    private void remember(Uri result) {
        if (result != null) getSharedPreferences("clips",0).edit().putString("last",result.toString()).apply();
    }

    private boolean validClip() {
        MediaMetadataRetriever reader=new MediaMetadataRetriever();
        try {
            if (handle != null) reader.setDataSource(handle.getFileDescriptor());
            else reader.setDataSource(legacy.getAbsolutePath());
            return "yes".equals(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO))
                && Long.parseLong(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION))>0
                && (!microphone || "yes".equals(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)));
        } catch (RuntimeException failure) { return false; }
        finally { try { reader.release(); } catch (Exception ignored) {} }
    }

    private void finish() {
        if (ending) return;
        ending=true;
        recorded=total();
        boolean saved=false;
        if (active) {
            try { recorder.stop(); saved=true; } catch (RuntimeException ignored) { }
        }
        active=paused=false;
        if (display != null) display.release();
        if (recorder != null) recorder.release();
        if (projection != null) projection.stop();
        boolean verified = saved && validClip();
        if (handle != null) try { handle.close(); } catch (IOException ignored) { }
        try {
            if (uri != null) {
                if (saved) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Video.Media.IS_PENDING,0);
                    saved=getContentResolver().update(uri,values,null,null)>0;
                    if (saved) remember(uri);
                } else getContentResolver().delete(uri,null,null);
            }
            if (legacy != null) {
                if (saved) MediaScannerConnection.scanFile(this,new String[]{legacy.getAbsolutePath()},
                    new String[]{"video/mp4"},(path,result)->remember(result));
                else legacy.delete();
            }
        } catch (RuntimeException ignored) { saved=false; }
        state=!saved ? "No video saved. Try a longer recording." :
            verified ? "Saved " + name : "Video kept, but it could not be verified. Check your gallery.";
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() { if (!ending) finish(); super.onDestroy(); }
}
