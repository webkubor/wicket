package online.webkubor.wicket;

import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.*;

final class Setup {
    private final MainActivity a;
    private final int bg, paper, ink, subtle, accent;

    static View create(MainActivity a) {
        return new Setup(a).build();
    }

    private Setup(MainActivity activity) {
        a = activity;
        boolean dark = (a.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        bg = dark ? 0xff202b33 : 0xfff1f5f8;
        paper = dark ? 0xff2b3842 : Color.WHITE;
        ink = dark ? 0xffeef4f8 : 0xff192831;
        subtle = dark ? 0xffafc1cc : 0xff546976;
        accent = dark ? 0xff82c3ee : 0xff336787;
    }

    private int dp(int value) {
        return Math.round(value * a.getResources().getDisplayMetrics().density);
    }

    private TextView label(String s, int size, int color, boolean medium) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTypeface(Typeface.create(medium ? "sans-serif-medium" : "sans-serif",Typeface.NORMAL));
        t.setTextSize(size);
        t.setGravity(Gravity.CENTER);
        t.setTextColor(color);
        t.setLineSpacing(dp(3),1);
        return t;
    }

    private GradientDrawable rounded(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(18));
        return g;
    }

    private TextView button(String text, int color, int fill, Runnable run) {
        TextView t = label(text,16,color,true);
        t.setPadding(dp(12),dp(12),dp(12),dp(12));
        t.setMinHeight(dp(56));
        t.setBackground(new RippleDrawable(ColorStateList.valueOf(0x225c92bc),
                rounded(fill),rounded(Color.WHITE)));
        t.setOnClickListener(v -> run.run());
        t.setFocusable(true);
        return t;
    }

    private View build() {
        ScrollView scroll = new ScrollView(a);
        scroll.setBackgroundColor(bg);
        scroll.setFillViewport(true);
        LinearLayout root = new LinearLayout(a);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(24),dp(24),dp(24),dp(16));
        scroll.addView(root,-1,-2);
        LinearLayout content = new LinearLayout(a) {
            @Override protected void onMeasure(int w, int h) {
                super.onMeasure(MeasureSpec.makeMeasureSpec(Math.min(dp(416),MeasureSpec.getSize(w)),
                        MeasureSpec.EXACTLY),h);
            }
        };
        root.addView(content,-1,-2);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout brand = new LinearLayout(a);
        brand.setGravity(Gravity.CENTER);
        ImageView logo = new ImageView(a);
        logo.setImageResource(R.drawable.logo);
        brand.addView(logo,dp(38),dp(38));
        brand.addView(label("  Wicket",23,ink,true));
        content.addView(brand);
        content.addView(illustration(),-1,dp(192));
        content.addView(label("把邮箱带到手机上",25,ink,true));
        TextView info = label("从 Mac 只导入邮箱地址，自动匹配服务器。\n授权码在手机上输入。",14,subtle,false);
        info.setPadding(0,dp(12),0,dp(28));
        content.addView(info,-1,-2);
        content.addView(button("从 Mac 导入",bg,accent,a::importFile),-1,-2);
        content.addView(new Space(a),-1,dp(12));
        content.addView(button("手动添加邮箱",accent,paper,()->a.add("")),-1,-2);
        TextView providers = label("Gmail   ·   163   ·   126   ·   QQ",13,subtle,false);
        providers.setPadding(0,dp(16),0,dp(18));
        content.addView(providers);
        content.addView(button("免登录体验",accent,Color.TRANSPARENT,a::demo),-1,-2);
        return scroll;
    }

    private View illustration() {
        return new View(a) {
            final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            final Path route = new Path();
            @Override protected void onDraw(Canvas c) {
                float scale = Math.min(getWidth()/320f,getHeight()/192f);
                c.translate((getWidth()-320*scale)/2,(getHeight()-192*scale)/2);
                c.scale(scale,scale);
                p.setStyle(Paint.Style.FILL);
                p.setColor((accent & 0xffffff) | 0x0e000000);
                c.drawCircle(121,93,72,p);
                c.drawCircle(221,102,53,p);
                p.setColor(paper);
                c.drawRoundRect(45,66,167,143,9,9,p);
                c.drawRoundRect(212,60,268,157,11,11,p);
                p.setColor(subtle);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(2);
                p.setStrokeCap(Paint.Cap.ROUND);
                c.drawRoundRect(45,66,167,143,9,9,p);
                c.drawRoundRect(212,60,268,157,11,11,p);
                c.drawLine(233,66,247,66,p);
                c.drawLine(234,150,246,150,p);
                p.setStyle(Paint.Style.FILL);
                c.drawRoundRect(34,141,178,148,4,4,p);
                p.setStyle(Paint.Style.STROKE);
                p.setColor(accent);
                route.reset();
                route.moveTo(106,54);
                route.cubicTo(128,21,201,21,229,47);
                p.setPathEffect(new DashPathEffect(new float[]{2,6},0));
                c.drawPath(route,p);
                p.setPathEffect(null);
                c.drawLine(223,47,231,49,p);
                c.drawLine(231,49,229,41,p);
                c.drawRoundRect(83,88,129,119,5,5,p);
                c.drawLine(85,91,106,106,p);
                c.drawLine(106,106,127,91,p);
                p.setStyle(Paint.Style.FILL);
                c.drawCircle(240,108,15,p);
                p.setStyle(Paint.Style.STROKE);
                p.setColor(paper);
                p.setStrokeWidth(2.5f);
                c.drawLine(233,108,238,113,p);
                c.drawLine(238,113,247,103,p);
            }
        };
    }
}
