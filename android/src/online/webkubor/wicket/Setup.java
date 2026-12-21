package online.webkubor.wicket;

import android.content.res.Configuration;
import android.graphics.*;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;

final class Setup extends LinearLayout {
    private final MainActivity a;
    private final boolean dark;
    private final int ink,muted,blue;
    private int dp(int px){return Math.round(px*getResources().getDisplayMetrics().density);}
    static View create(MainActivity a){
        ScrollView scroll=new ScrollView(a);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(new Setup(a),-1,-2);
        return scroll;
    }
    private TextView label(String s,int size,int color,boolean bold){
        TextView t=new TextView(a);
        t.setText(s);t.setTextColor(color);t.setTextSize(size);
        t.setGravity(Gravity.CENTER);
        t.setTypeface(Typeface.create(bold?"sans-serif-medium":"sans-serif",Typeface.NORMAL));
        return t;
    }
    private Setup(MainActivity activity){
        super(activity);a=activity;
        Configuration config=getResources().getConfiguration();
        dark=(config.uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
        ink=dark?0xffeef4f8:0xff192831;
        muted=dark?0xffafc1cc:0xff546976;
        blue=dark?0xff95d1f6:0xff336787;
        setOrientation(VERTICAL);setGravity(Gravity.CENTER_HORIZONTAL);
        int inset=dp(config.screenWidthDp<350?20:26);
        setPadding(inset,dp(10),inset,dp(14));
        setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            dark?new int[]{0xff202b33,0xff192936,0xff202b33}:new int[]{0xfff1f5f8,0xffe6eff6,0xfff6f8fa}));
        LinearLayout top=new LinearLayout(a);top.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo=new ImageView(a);logo.setImageResource(R.drawable.logo);
        top.addView(logo,dp(32),dp(32));
        TextView brand=label("Wicket",19,ink,true);
        brand.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        brand.setPadding(dp(9),0,0,0);top.addView(brand,new LayoutParams(0,-2,1));
        TextView demo=label("免登录体验  ›",14,blue,true);
        demo.setOnClickListener(v->a.demo());
        top.addView(demo,-2,dp(48));addView(top,-1,-2);
        addView(new Scene(),new LayoutParams(-1,dp(config.screenHeightDp<630?172:235),1));
        TextView title=label("把邮箱带到手机上",28,ink,true);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        addView(title);
        TextView note=label("和 Mac 连上同一 Wi-Fi，扫码接入已有邮箱。",14,muted,false);
        note.setPadding(0,dp(10),0,dp(23));addView(note);
        LinearLayout choices=new LinearLayout(a);choices.setOrientation(VERTICAL);
        addView(choices,Math.min(dp(390),dp(config.screenWidthDp)-2*inset),-2);
        actions(a,choices);
        TextView file=label("从文件导入邮箱地址",14,blue,false);
        file.setOnClickListener(v->a.importFile());
        addView(file,-2,dp(56));
    }
    static void actions(MainActivity a,LinearLayout box){
        Actions rows=new Actions(a);
        rows.option(box,"扫码同步","从 Mac 安全传输邮箱授权",true,a::scan);
        rows.option(box,"添加邮箱","手动连接新的邮箱账号",false,()->a.add(""));
    }
    private static final class Actions {
        final MainActivity a;
        final boolean dark;
        final int ink,muted,blue;
        Actions(MainActivity a){
            this.a=a;
            dark=(a.getResources().getConfiguration().uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
            ink=dark?0xffeef4f8:0xff192831;
            muted=dark?0xffafc1cc:0xff546976;
            blue=dark?0xff95d1f6:0xff336787;
        }
        int dp(int px){return Math.round(px*a.getResources().getDisplayMetrics().density);}
        TextView label(String value,int size,int color,boolean bold){
            TextView v=new TextView(a);v.setText(value);v.setTextColor(color);v.setTextSize(size);
            if(bold)v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
            return v;
        }
    private void option(LinearLayout box,String name,String caption,boolean primary,Runnable action){
        int fg=primary?Color.WHITE:ink;
        LinearLayout row=new LinearLayout(a);row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(18),dp(15),dp(18),dp(15));
        row.setOnClickListener(v->action.run());
        row.setBackground(MainActivity.surface(dark,primary,dp(17)));
        row.setElevation(dp(primary?4:1));
        row.setForeground(MainActivity.feedback(dp(17)));
        row.addView(new View(a){
            @Override protected void onDraw(Canvas c){
                c.scale(getWidth()/24f,getHeight()/24f);
                Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setColor(primary?fg:blue);
                p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(1.7f);p.setStrokeCap(Paint.Cap.ROUND);
                if(primary){
                    for(int i=0;i<4;i++){
                        c.drawLine(2,7,2,4,p);c.drawArc(2,2,6,6,180,90,false,p);
                        c.drawLine(4,2,7,2,p);c.rotate(90,12,12);
                    }
                    c.drawLine(5,12,19,12,p);
                }else{
                    c.drawRoundRect(2,4,22,20,3,3,p);
                    c.drawLine(3,6,12,13,p);c.drawLine(12,13,21,6,p);
                }
            }
        },dp(26),dp(26));
        LinearLayout copy=new LinearLayout(a);copy.setOrientation(VERTICAL);
        copy.setPadding(dp(16),0,dp(6),0);
        TextView t=label(name,17,fg,true);t.setGravity(Gravity.START);copy.addView(t);
        TextView small=label(caption,13,primary?0xffdfedf8:muted,false);
        small.setGravity(Gravity.START);small.setPadding(0,dp(3),0,0);copy.addView(small);
        row.addView(copy,new LayoutParams(0,-2,1));
        row.addView(label("›",24,primary?fg:muted,false));
        LayoutParams lp=new LayoutParams(-1,-2);lp.bottomMargin=dp(12);box.addView(row,lp);
    }

    }
    private final class Scene extends View {
        private final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int[] logos={R.drawable.mail_163,R.drawable.mail_qq,R.drawable.mail_gmail};
        Scene(){super(a);setLayerType(LAYER_TYPE_SOFTWARE,null);}
        private void gradient(float y,float end,int start,int finish){
            p.setShader(new LinearGradient(0,y,0,end,start,finish,Shader.TileMode.CLAMP));
        }
        private void panel(Canvas c,float x,float y,float w,float h,int r,int start,int end){
            gradient(y,y+h,start,end);c.drawRoundRect(x,y,x+w,y+h,r,r,p);p.setShader(null);
        }
        private void card(Canvas c,int i,float x,float y,float angle){
            c.save();c.translate(x,y);c.rotate(angle);
            p.setShadowLayer(8,0,3,0x34213e5a);
            panel(c,-34,-33,68,82,12,0xffffffff,0xffdbe8f3);p.clearShadowLayer();
            Drawable icon=a.getDrawable(logos[i]);icon.setBounds(-16,-22,16,10);icon.draw(c);
            p.setColor(0xffc0d1df);c.drawRoundRect(-19,19,19,22,2,2,p);
            c.restore();
        }
        @Override protected void onDraw(Canvas c){
            float scale=Math.min(Math.min(getWidth()/320f,getHeight()/293f),dp(12)/10f);
            c.translate(getWidth()/2f,getHeight()/2f);c.scale(scale,scale);
            p.setShader(new RadialGradient(0,0,148,dark?0x8839607a:0x9073b1d6,0x0073b1d6,Shader.TileMode.CLAMP));
            c.drawCircle(0,0,148,p);p.setShader(null);
            p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(.8f);p.setColor(dark?0x44699ab6:0x4082a5c0);
            c.drawCircle(0,0,109,p);c.drawCircle(0,0,132,p);
            p.setStyle(Paint.Style.FILL);p.setColor(0xff83acc7);
            c.drawCircle(-109,0,3,p);c.drawCircle(102,-84,3,p);
            c.drawCircle(123,48,2,p);c.drawCircle(-79,-77,2,p);
            p.setShadowLayer(17,0,12,0x50243e55);
            panel(c,-83,-22,166,109,14,0xff5688a9,0xff234763);p.clearShadowLayer();
            card(c,0,-49,-36,-20);card(c,1,49,-36,20);card(c,2,0,-61,0);
            Path fold=new Path();fold.moveTo(-83,-13);fold.lineTo(0,36);fold.lineTo(83,-13);
            fold.lineTo(83,73);fold.quadTo(83,87,69,87);fold.lineTo(-69,87);
            fold.quadTo(-83,87,-83,73);fold.close();
            gradient(-13,87,0xff8db8d6,0xff396e93);c.drawPath(fold,p);
            fold.reset();fold.moveTo(-81,80);fold.lineTo(-8,29);fold.quadTo(0,24,8,29);
            fold.lineTo(81,80);fold.quadTo(78,87,69,87);fold.lineTo(-69,87);fold.quadTo(-78,87,-81,80);
            p.setShadowLayer(7,0,-2,0x30385366);gradient(26,87,0xff98c6e0,0xff548bb2);c.drawPath(fold,p);
            p.setShader(null);p.clearShadowLayer();p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(1);
            p.setColor(0x90ffffff);c.drawPath(fold,p);p.setStyle(Paint.Style.FILL);
            p.setShadowLayer(5,0,3,0x34203c53);p.setColor(Color.WHITE);c.drawCircle(66,69,20,p);
            p.clearShadowLayer();p.setColor(0xff326789);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(3.3f);
            p.setStrokeCap(Paint.Cap.ROUND);c.drawLine(58,69,64,75,p);c.drawLine(64,75,75,63,p);
            p.setStyle(Paint.Style.FILL);
        }
    }
}
