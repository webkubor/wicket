package online.webkubor.wicket;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements TextureView.SurfaceTextureListener {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Camera camera;
    private TextureView preview;
    private View guides;
    private TextView hint;
    private boolean active, requesting;
    private int size;

    private int dp(int d) { return Math.round(d * getResources().getDisplayMetrics().density); }

    private TextView label(String text, int font, int color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setGravity(Gravity.CENTER);
        t.setTextSize(font);
        t.setTextColor(color);
        t.setPadding(dp(12),dp(10),dp(12),dp(10));
        return t;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        Window window=getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                |View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(0xff193343);
        preview=new TextureView(this);
        preview.setSurfaceTextureListener(this);
        root.addView(preview,-1,-1);
        guides=new View(this){
            final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
            final Path shade=new Path();
            final Path corner=new Path();
            @Override protected void onDraw(Canvas canvas){
                float x=getWidth()/2f,y=getHeight()/2f,s=size/2f,r=Math.min(dp(26),s/3);
                shade.rewind();
                shade.setFillType(Path.FillType.EVEN_ODD);
                shade.addRect(0,0,getWidth(),getHeight(),Path.Direction.CW);
                shade.addRoundRect(x-s,y-s,x+s,y+s,r,r,Path.Direction.CW);
                pen.setStyle(Paint.Style.FILL);
                pen.setColor(0xc3071725);
                canvas.drawPath(shade,pen);
                pen.setStyle(Paint.Style.STROKE);
                pen.setStrokeCap(Paint.Cap.ROUND);
                pen.setStrokeWidth(dp(1));
                pen.setColor(0x50ffffff);
                canvas.drawRoundRect(x-s,y-s,x+s,y+s,r,r,pen);
                pen.setColor(0xfff5fbff);
                pen.setStrokeWidth(dp(3));
                corner.rewind();
                corner.moveTo(x-s,y-s+r*1.6f);
                corner.lineTo(x-s,y-s+r);
                corner.arcTo(x-s,y-s,x-s+r*2,y-s+r*2,180,90,false);
                corner.lineTo(x-s+r*1.6f,y-s);
                for(int i=0;i<4;i++){
                    canvas.drawPath(corner,pen);
                    canvas.rotate(90,x,y);
                }
            }
        };
        root.addView(guides,-1,-1);
        FrameLayout safe=new FrameLayout(this);
        safe.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                    i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i;
        });
        root.addView(safe,-1,-1);
        View back=new View(this){
            final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(Canvas c){
                p.setColor(Color.WHITE);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeWidth(dp(2));
                c.drawLine(dp(30),dp(16),dp(21),dp(25),p);
                c.drawLine(dp(21),dp(25),dp(30),dp(34),p);
            }
        };
        back.setContentDescription("返回");
        back.setOnClickListener(v->finish());
        back.setFocusable(true);
        safe.addView(back,new FrameLayout.LayoutParams(dp(52),dp(52),Gravity.LEFT|Gravity.TOP));
        TextView title=label("扫码同步",18,Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        safe.addView(title,new FrameLayout.LayoutParams(-2,dp(52),Gravity.TOP|Gravity.LEFT));
        ((FrameLayout.LayoutParams)title.getLayoutParams()).leftMargin=dp(44);
        hint=label("请对准自己 Mac 上的 Wicket 配对码",14,0xffeff8ff);
        hint.setMinHeight(dp(48));
        android.graphics.drawable.GradientDrawable chip=new android.graphics.drawable.GradientDrawable();
        chip.setColor(0x80091825);
        chip.setCornerRadius(dp(22));
        hint.setBackground(chip);
        safe.addView(hint,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
        LinearLayout card=new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(14),dp(13),dp(14),dp(13));
        android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();
        shape.setCornerRadius(dp(18));
        shape.setColor(0xe51b3143);
        shape.setStroke(dp(1),0x30c0e5ff);
        card.setBackground(shape);
        TextView heading=label("连接同一局域网",15,0xffdef3ff);
        heading.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        heading.setPadding(0,0,0,dp(6));
        heading.setGravity(Gravity.START);
        card.addView(heading);
        TextView detail=label("在 Mac 的 Wicket 侧栏，点「账号」旁的手机图标，选择邮箱并生成配对码。",13,0xffb4cede);
        detail.setPadding(0,0,0,0);
        detail.setGravity(Gravity.START);
        detail.setLineSpacing(dp(3),1);
        card.addView(detail);
        ScrollView notes=new ScrollView(this);
        notes.addView(card,-1,-2);
        safe.addView(notes);
        safe.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int w=r-l,h=b-t;
            boolean wide=w>h;
            int dx=Math.max(v.getPaddingLeft(),v.getPaddingRight());
            int dy=Math.max(v.getPaddingTop(),v.getPaddingBottom());
            int free=w-dx*2;
            int height=h-dy*2;
            size=Math.max(dp(80),Math.min(dp(340),wide?
                Math.min(height-dp(32),free-dp(350)):
                Math.min(free-dp(56),height-dp(316))));
            int width=wide?Math.min(dp(240),(free-size)/2-dp(24)):Math.min(free-dp(40),dp(388));
            int available=Math.max(dp(48),wide?height-dp(24):(height-size)/2-dp(68));
            FrameLayout.LayoutParams n=new FrameLayout.LayoutParams(width,available,
                    wide?Gravity.CENTER_VERTICAL|Gravity.RIGHT:Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
            n.rightMargin=wide?dp(12):0;
            n.bottomMargin=wide?0:dp(4);
            notes.setLayoutParams(n);
            FrameLayout.LayoutParams tip=new FrameLayout.LayoutParams(wide?width:-2,-2,Gravity.CENTER);
            if(wide){
                tip.gravity=Gravity.CENTER_VERTICAL|Gravity.LEFT;
                tip.leftMargin=dp(12);
            }else tip.topMargin=size/2+dp(28);
            hint.setLayoutParams(tip);
            guides.invalidate();
        });
        setContentView(root);
        requesting=state!=null && state.getBoolean("requesting");
        if(state==null && !allowed()){
            requesting=true;
            requestPermissions(new String[]{Manifest.permission.CAMERA},1);
        }
    }

    @Override protected void onSaveInstanceState(Bundle state){
        state.putBoolean("requesting",requesting);
        super.onSaveInstanceState(state);
    }

    private boolean allowed(){
        return checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int request,String[] names,int[] grants){
        super.onRequestPermissionsResult(request,names,grants);
        requesting=false;
        if(allowed()) start(); else denied();
    }

    private void denied(){
        hint.setText("点此在设置中允许相机权限");
        hint.setOnClickListener(v->startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                android.net.Uri.parse("package:"+getPackageName()))));
    }

    @Override protected void onResume(){
        super.onResume();
        active=true;
        if(allowed())start();else if(!requesting)denied();
    }
    @Override protected void onPause(){active=false;release();super.onPause();}
    @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
    @Override public void onSurfaceTextureAvailable(SurfaceTexture s,int w,int h){start();}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){release();start();}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s){release();return true;}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s){}

    private void release(){
        if(camera!=null){camera.release();camera=null;}
    }

    private void start(){
        if(!active || camera!=null || !preview.isAvailable() || !allowed() || preview.getWidth()<2)return;
        hint.setOnClickListener(null);
        hint.setText("请对准自己 Mac 上的 Wicket 配对码");
        try{
            int id=0;
            Camera.CameraInfo info=new Camera.CameraInfo();
            for(;id<Camera.getNumberOfCameras();id++){
                Camera.getCameraInfo(id,info);
                if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK)break;
            }
            camera=Camera.open(id);
            int angle=(info.orientation-getWindowManager().getDefaultDisplay().getRotation()*90+360)%360;
            camera.setDisplayOrientation(angle);
            Camera.Parameters p=camera.getParameters();
            Camera.Size mode=p.getPreviewSize();
            for(Camera.Size candidate:p.getSupportedPreviewSizes()){
                if(Math.abs(candidate.width-1280)<Math.abs(mode.width-1280))mode=candidate;
            }
            p.setPreviewSize(mode.width,mode.height);
            p.setPreviewFormat(ImageFormat.NV21);
            String focus=Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE;
            if(p.getSupportedFocusModes().contains(focus))p.setFocusMode(focus);
            camera.setParameters(p);
            Matrix matrix=new Matrix();
            float ratio=angle%180==0?(float)mode.width/mode.height:(float)mode.height/mode.width;
            float w=preview.getWidth(),h=preview.getHeight();
            float fit=ratio*h/w;
            matrix.setScale(Math.max(1,fit),Math.max(1,1/fit),w/2f,h/2f);
            preview.setTransform(matrix);
            camera.setPreviewTexture(preview.getSurfaceTexture());
            camera.startPreview();
            guides.invalidate();
            next(camera);
        }catch(Exception e){failed();}
    }

    private void failed(){
        release();
        hint.setText("相机不可用，点此重试");
        hint.setOnClickListener(v->start());
    }

    private void next(Camera c){
        if(c!=camera||!active)return;
        try{
            Camera.Size mode=c.getParameters().getPreviewSize();
            c.setOneShotPreviewCallback((data,source)->{
                if(source!=camera||!active)return;
                worker.execute(()->{
                    String text=decode(data,mode.width,mode.height);
                    runOnUiThread(()->{
                        if(source!=camera||!active)return;
                        if(text==null){preview.postDelayed(()->next(source),100);return;}
                        release();
                        setResult(RESULT_OK,new Intent().putExtra("qr",text));
                        finish();
                    });
                });
            });
        }catch(RuntimeException e){failed();}
    }

    static String decode(byte[] data,int width,int height){
        try{
            int edge=Math.min(width,height);
            LuminanceSource src=new PlanarYUVLuminanceSource(data,width,height,
                    (width-edge)/2,(height-edge)/2,edge,edge,false);
            String text=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src))).getText();
            if(text.length()<=1024 && "wicket-pair-1".equals(new JSONObject(text).optString("v")))return text;
        }catch(Exception ignored){ /* No pairing code in this frame. */ }
        return null;
    }
}
