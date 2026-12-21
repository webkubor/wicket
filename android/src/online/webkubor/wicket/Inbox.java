package online.webkubor.wicket;

import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.text.*;
import android.text.format.DateUtils;
import android.view.*;
import android.widget.*;
import java.util.List;
import java.util.Locale;
import java.text.SimpleDateFormat;
import java.util.Date;

final class Inbox {
    private final MainActivity a;
    private final int bg, paper, ink, subtle, accent, line;
    private int filter;
    private final boolean dark;

    static View create(MainActivity a, List<Mail.Item> items, String email, boolean demo, boolean loading) {
        return new Inbox(a).build(items, email, demo, loading);
    }

    private Inbox(MainActivity activity) {
        a = activity;
        dark = (a.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        bg = dark ? 0xff202b33 : 0xfff1f5f8;
        paper = dark ? 0xff2b3842 : Color.WHITE;
        ink = dark ? 0xffeef4f8 : 0xff192831;
        subtle = dark ? 0xffafc1cc : 0xff546976;
        accent = dark ? 0xff82c3ee : 0xff336787;
        line = dark ? 0x20ffffff : 0x14192831;
    }

    private int dp(int n) {
        return Math.round(a.getResources().getDisplayMetrics().density * n);
    }

    private LinearLayout stack(boolean vertical) {
        LinearLayout v = new LinearLayout(a);
        v.setOrientation(vertical ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        v.setGravity(vertical ? Gravity.START : Gravity.CENTER_VERTICAL);
        return v;
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView v = new TextView(a);
        v.setText(value);
        v.setTextColor(color);
        v.setTextSize(size);
        v.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setSingleLine();
        v.setEllipsize(TextUtils.TruncateAt.END);
        v.setGravity(Gravity.CENTER_VERTICAL);
        return v;
    }

    private GradientDrawable shape(int color, int radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radius));
        return g;
    }

    private void action(View v, int color, int radius, Runnable run) {
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(line), shape(color, radius),
                shape(Color.WHITE, radius)));
        v.setOnClickListener(t -> run.run());
        v.setFocusable(true);
    }

    private View icon(String name, int tint) {
        View v = new View(a) {
            @Override protected void onDraw(Canvas c) {
                c.scale(getWidth()/24f, getHeight()/24f);
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setColor(tint);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(1.8f);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeJoin(Paint.Join.ROUND);
                if (name.equals("search")) {
                    c.drawCircle(10,10,7,p);
                    c.drawLine(15,15,21,21,p);
                } else if (name.equals("refresh")) {
                    c.drawArc(4,4,20,20,-16,308,false,p);
                    c.drawLines(new float[]{14,8,20,8,20,8,20,2},p);
                } else if (name.equals("lock")) {
                    c.drawArc(7,3,17,15,180,180,false,p);
                    c.drawRoundRect(4,10,20,21,3,3,p);
                    c.drawLine(12,14,12,17,p);
                } else if (name.equals("down")) {
                    c.drawLines(new float[]{6,9,12,15,12,15,18,9},p);
                } else {
                    Path pen = new Path();
                    pen.moveTo(3,21); pen.lineTo(4,16); pen.lineTo(17,3);
                    pen.lineTo(21,7); pen.lineTo(8,20); pen.close();
                    c.drawPath(pen,p);
                    c.drawLine(14,6,18,10,p);
                    c.drawLine(14,21,21,21,p);
                }
            }
        };
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return v;
    }

    private GradientDrawable surface(int top,int bottom,int radius,int stroke) {
        GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,new int[]{top,bottom});
        g.setCornerRadius(dp(radius));
        g.setStroke(1,stroke);
        return g;
    }

    private View build(List<Mail.Item> items, String email, boolean demo, boolean loading) {
        int count=0, codes=0;
        for(Mail.Item item:items){
            if(item.unread)count++;
            if(!MainActivity.otp(item.subject).isEmpty())codes++;
        }
        LinearLayout root = stack(true);
        root.setBackground(surface(dark?0xff25343e:0xffe5edf2,bg,0,0));
        root.setPadding(dp(12),dp(5),dp(12),0);
        LinearLayout top = stack(false);
        LinearLayout account = stack(false);
        ImageView logo = new ImageView(a);
        logo.setImageResource(R.drawable.logo);
        account.addView(logo,dp(38),dp(38));
        LinearLayout info = stack(true);
        info.setPadding(dp(7),0,dp(4),0);
        LinearLayout title=stack(false);
        title.addView(text("收件箱",20,ink,true));
        title.addView(icon("down",subtle),dp(19),dp(19));
        info.addView(title);
        info.addView(text(demo?"示例邮箱  ·  "+count+" 封未读":email,12,subtle,false));
        account.addView(info,new LinearLayout.LayoutParams(0,-2,1));
        action(account,0,12,a::accounts);
        account.setContentDescription("切换账号，" + email + (demo ? "，演示" : ""));
        top.addView(account,new LinearLayout.LayoutParams(0,-1,1));
        LinearLayout refresh = stack(false);
        refresh.setGravity(Gravity.CENTER);
        refresh.addView(loading ? new ProgressBar(a) : icon("refresh",subtle),dp(20),dp(20));
        if (!loading) action(refresh,0,24,a::refresh);
        refresh.setContentDescription(loading ? "正在同步" : "刷新邮件");
        top.addView(refresh,dp(48),dp(48));
        LinearLayout compose = stack(false);
        int contrast = dark ? bg : paper;
        compose.addView(icon("compose",contrast),dp(17),dp(17));
        compose.addView(text("  写信",14,contrast,true));
        compose.setPadding(dp(13),0,dp(13),0);
        action(compose,accent,10,a::compose);
        compose.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33ffffff),
            surface(dark?0xffa8d8f6:0xff5386a4,dark?accent:0xff2c5c7d,10,0x33102239),null));
        compose.setElevation(dp(4));
        top.addView(compose,-2,dp(40));
        root.addView(top,-1,dp(67));

        LinearLayout search = stack(false);
        search.setBackground(surface(dark?0x40121f29:0x66ffffff,dark?0x30121f29:0xaaffffff,12,line));
        search.setPadding(dp(13),0,dp(4),0);
        search.addView(icon("search",subtle),dp(19),dp(19));
        EditText query = new EditText(a);
        query.setHint("搜索发件人、主题");
        query.setSingleLine();
        query.setTextSize(15);
        query.setTextColor(ink);
        query.setHintTextColor(subtle);
        query.setBackground(null);
        query.setPadding(dp(10),0,0,0);
        query.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        search.addView(query,new LinearLayout.LayoutParams(0,-1,1));
        TextView clear=text("×",21,subtle,false);
        clear.setContentDescription("清除搜索");
        clear.setGravity(Gravity.CENTER);
        action(clear,0,18,()->query.setText(""));
        search.addView(clear,dp(40),dp(40));
        root.addView(search,-1,dp(44));

        LinearLayout tabs = stack(false);
        TextView[] options={text("全部  "+items.size(),13,ink,true),text("未读  "+count,13,ink,true),
            text("验证码  "+codes,13,ink,true)};
        for(TextView tab:options){
            tab.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,dp(37),1);
            lp.setMargins(dp(2),0,dp(2),0);
            tabs.addView(tab,lp);
        }
        root.addView(tabs,-1,dp(55));
        ScrollView scroll = new ScrollView(a);
        LinearLayout list = stack(true);
        list.setBackground(surface(dark?0xee2b3943:0xd9ffffff,dark?0xcc26333e:0xaaffffff,16,line));
        list.setClipToOutline(true);
        scroll.addView(list,-1,-2);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setPadding(0,0,0,dp(16));
        root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        Runnable render = () -> {
            clear.setVisibility(query.length()==0?View.GONE:View.VISIBLE);
            for(int i=0;i<options.length;i++){
                TextView tab=options[i];
                tab.setSelected(filter==i);
                tab.setTextColor(filter==i?accent:subtle);
                tab.setBackground(filter==i?surface(dark?0xff364c5c:Color.WHITE,dark?0xff314553:0xfff7fafc,10,line):null);
                tab.setElevation(filter==i?dp(2):0);
            }
            list.removeAllViews();
            String q = query.getText().toString().trim().toLowerCase(Locale.ROOT);
            int index=0;
            for (Mail.Item item : items) {
                int provider=demo?new int[]{R.drawable.mail_gmail,R.drawable.mail_163,R.drawable.mail_qq}[index++%3]:
                    email.endsWith("@gmail.com")?R.drawable.mail_gmail:email.endsWith("@qq.com")?R.drawable.mail_qq:
                    email.endsWith("@163.com")?R.drawable.mail_163:email.endsWith("@126.com")?R.drawable.mail_126:0;
                String code=MainActivity.otp(item.subject);
                if (filter==1 && !item.unread || filter==2 && code.isEmpty()) continue;
                if (!(item.from+" "+item.address+" "+item.subject).toLowerCase(Locale.ROOT).contains(q)) continue;
                if (list.getChildCount()>0) {
                    View rule = new View(a);
                    rule.setBackgroundColor(line);
                    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1,1);
                    lp.setMarginStart(dp(73));
                    list.addView(rule,lp);
                }
                list.addView(row(item,provider,code),-1,-2);
            }
            if (list.getChildCount()==0) {
                TextView empty = text(loading ? "正在同步…" : !q.isEmpty() ? "没有匹配的邮件" :
                        filter==1 ? "没有未读邮件" : filter==2?"主题中暂无验证码":"暂无邮件",15,subtle,false);
                empty.setGravity(Gravity.CENTER);
                list.addView(empty,-1,dp(120));
            }
            scroll.scrollTo(0,0);
        };
        for(int i=0;i<options.length;i++){
            final int selected=i;
            options[i].setOnClickListener(v->{
                filter=selected;
                render.run();
                list.setAlpha(.6f);
                list.animate().alpha(1).setDuration(140).start();
            });
        }
        query.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable s) { render.run(); }
        });
        render.run();
        root.setFocusableInTouchMode(true);
        root.requestFocus();
        return root;
    }

    private View row(Mail.Item item,int provider,String code) {
        LinearLayout row = stack(false);
        row.setPadding(dp(7),dp(12),dp(13),dp(12));
        String name = TextUtils.isEmpty(item.from) ? item.address : item.from;
        if (TextUtils.isEmpty(name)) name = "未知发件人";
        LinearLayout marker=stack(false);
        marker.setGravity(Gravity.CENTER);
        View dot=new View(a);
        dot.setBackground(shape(item.unread?accent:0,4));
        marker.addView(dot,dp(7),dp(7));
        row.addView(marker,dp(12),dp(44));
        FrameLayout portrait=new FrameLayout(a);
        TextView avatar=text(name.substring(0,name.offsetByCodePoints(0,1)).toUpperCase(Locale.ROOT),17,Color.WHITE,true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(surface(0xff9699a4,0xff666976,21,0x28ffffff));
        avatar.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        portrait.addView(avatar,dp(41),dp(41));
        if(provider!=0){
            ImageView badge=new ImageView(a);
            badge.setImageResource(provider);
            badge.setPadding(dp(2),dp(2),dp(2),dp(2));
            badge.setBackground(shape(Color.WHITE,6));
            portrait.addView(badge,new FrameLayout.LayoutParams(dp(19),dp(19),Gravity.END|Gravity.BOTTOM));
        }
        row.addView(portrait,dp(45),dp(45));
        LinearLayout details = stack(true);
        details.setPadding(dp(9),0,0,0);
        LinearLayout sender = stack(false);
        TextView author = text(name,16,ink,item.unread);
        author.setPadding(0,0,dp(7),0);
        sender.addView(author,new LinearLayout.LayoutParams(0,-2,1));
        String pattern = DateUtils.isToday(item.time) ? "HH:mm" : "M月d日";
        String when = new SimpleDateFormat(pattern,Locale.CHINA).format(new Date(item.time));
        sender.addView(text(when,12,subtle,false));
        details.addView(sender,-1,-2);
        String title=TextUtils.isEmpty(item.subject)?"（无主题）":item.subject;
        TextView subject=text(code.isEmpty()?title:title.replace(code,"••••••"),14,item.unread?ink:subtle,item.unread);
        subject.setPadding(0,dp(3),0,0);
        details.addView(subject,-1,-2);
        if(!code.isEmpty()){
            LinearLayout chip=stack(false);
            chip.setPadding(dp(10),0,dp(11),0);
            chip.addView(icon("lock",accent),dp(14),dp(14));
            TextView label=text("  ••••••    复制",13,accent,true);
            chip.addView(label);
            action(chip,dark?0xff354d5e:0xffe4eef4,9,()->{
                a.copyCode(code);
                label.setText("  ••••••    已复制");
                label.postDelayed(()->label.setText("  ••••••    复制"),1800);
            });
            chip.setContentDescription("复制验证码");
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-2,dp(34));
            lp.topMargin=dp(7);
            details.addView(chip,lp);
        }
        row.addView(details,new LinearLayout.LayoutParams(0,-2,1));
        action(row,0,0,()->a.open(item));
        return row;
    }
}
