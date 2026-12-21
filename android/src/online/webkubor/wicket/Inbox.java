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
    private boolean unread;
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

    private View build(List<Mail.Item> items, String email, boolean demo, boolean loading) {
        LinearLayout root = stack(true);
        root.setBackgroundColor(bg);
        root.setPadding(dp(16),dp(8),dp(16),0);
        LinearLayout top = stack(false);
        LinearLayout account = stack(false);
        ImageView logo = new ImageView(a);
        logo.setImageResource(R.drawable.logo);
        account.addView(logo,dp(34),dp(34));
        LinearLayout info = stack(true);
        info.setPadding(dp(9),0,dp(4),0);
        info.addView(text("Wicket",18,ink,true));
        info.addView(text(email,12,subtle,false));
        account.addView(info,new LinearLayout.LayoutParams(0,-2,1));
        account.addView(icon("down",subtle),dp(16),dp(16));
        if (demo) {
            TextView badge = text("演示",12,accent,true);
            badge.setPadding(dp(8),dp(3),dp(8),dp(3));
            badge.setBackground(shape(line,12));
            account.addView(badge);
        }
        action(account,0,12,a::accounts);
        account.setContentDescription("切换账号，" + email + (demo ? "，演示" : ""));
        top.addView(account,new LinearLayout.LayoutParams(0,-1,1));
        LinearLayout refresh = stack(false);
        refresh.setGravity(Gravity.CENTER);
        refresh.addView(loading ? new ProgressBar(a) : icon("refresh",accent),dp(23),dp(23));
        if (!loading) action(refresh,0,24,a::refresh);
        refresh.setContentDescription(loading ? "正在同步" : "刷新邮件");
        top.addView(refresh,dp(48),dp(48));
        root.addView(top,-1,dp(56));

        LinearLayout title = stack(false);
        title.addView(text("收件箱",26,ink,true),new LinearLayout.LayoutParams(0,-2,1));
        LinearLayout compose = stack(false);
        int contrast = dark ? bg : paper;
        compose.addView(icon("compose",contrast),dp(18),dp(18));
        compose.addView(text("  写信",15,contrast,true));
        compose.setPadding(dp(16),0,dp(16),0);
        action(compose,accent,24,a::compose);
        title.addView(compose,-2,dp(48));
        root.addView(title,-1,dp(76));

        LinearLayout search = stack(false);
        search.setBackground(shape(paper,16));
        search.setPadding(dp(15),0,dp(8),0);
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
        root.addView(search,-1,dp(48));

        LinearLayout tabs = stack(false);
        TextView all = text("全部  " + items.size(),14,ink,true);
        int count = 0;
        for (Mail.Item item : items) if (item.unread) count++;
        TextView fresh = text("未读  " + count,14,ink,true);
        for (TextView tab : new TextView[]{all,fresh}) {
            tab.setGravity(Gravity.CENTER);
            tab.setPadding(dp(12),0,dp(12),0);
            tabs.addView(tab,-2,dp(48));
        }
        root.addView(tabs,-1,dp(60));

        ScrollView scroll = new ScrollView(a);
        LinearLayout list = stack(true);
        list.setBackground(shape(paper,20));
        list.setClipToOutline(true);
        scroll.addView(list,-1,-2);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setPadding(0,0,0,dp(16));
        root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        Runnable render = () -> {
            all.setSelected(!unread);
            fresh.setSelected(unread);
            all.setTextColor(unread ? subtle : accent);
            fresh.setTextColor(unread ? accent : subtle);
            all.setBackground(shape(unread ? 0 : line,24));
            fresh.setBackground(shape(unread ? line : 0,24));
            list.removeAllViews();
            String q = query.getText().toString().trim().toLowerCase(Locale.ROOT);
            for (Mail.Item item : items) {
                if (unread && !item.unread) continue;
                if (!(item.from+" "+item.address+" "+item.subject).toLowerCase(Locale.ROOT).contains(q)) continue;
                if (list.getChildCount()>0) {
                    View rule = new View(a);
                    rule.setBackgroundColor(line);
                    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1,1);
                    lp.setMarginStart(dp(68));
                    list.addView(rule,lp);
                }
                list.addView(row(item),-1,-2);
            }
            if (list.getChildCount()==0) {
                TextView empty = text(loading ? "正在同步…" : !q.isEmpty() ? "没有匹配的邮件" :
                        unread ? "没有未读邮件" : "暂无邮件",15,subtle,false);
                empty.setGravity(Gravity.CENTER);
                list.addView(empty,-1,dp(120));
            }
            scroll.scrollTo(0,0);
        };
        all.setOnClickListener(v -> { unread=false; render.run(); });
        fresh.setOnClickListener(v -> { unread=true; render.run(); });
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

    private View row(Mail.Item item) {
        LinearLayout row = stack(false);
        row.setPadding(dp(14),dp(16),dp(14),dp(16));
        String name = TextUtils.isEmpty(item.from) ? item.address : item.from;
        if (TextUtils.isEmpty(name)) name = "未知发件人";
        int[] tones = dark ? new int[]{0xffa2cff1,0xff93d7c0,0xfff2bd98,0xffc8baf2}
                : new int[]{0xff305e83,0xff20644f,0xff864a23,0xff654d91};
        int color = tones[Math.floorMod(name.hashCode(),tones.length)];
        TextView avatar = text(name.substring(0,name.offsetByCodePoints(0,1)).toUpperCase(Locale.ROOT),18,color,true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(shape((color & 0xffffff) | 0x22000000,21));
        avatar.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        row.addView(avatar,dp(42),dp(42));
        LinearLayout details = stack(true);
        details.setPadding(dp(12),0,0,0);
        LinearLayout sender = stack(false);
        if (item.unread) {
            View dot = new View(a);
            dot.setBackground(shape(accent,4));
            sender.addView(dot,dp(7),dp(7));
        }
        TextView author = text(name,16,ink,item.unread);
        author.setPadding(item.unread ? dp(6) : 0,0,dp(8),0);
        sender.addView(author,new LinearLayout.LayoutParams(0,-2,1));
        String pattern = DateUtils.isToday(item.time) ? "HH:mm" : "M月d日";
        String when = new SimpleDateFormat(pattern,Locale.CHINA).format(new Date(item.time));
        sender.addView(text(when,12,item.unread ? accent : subtle,false));
        details.addView(sender,-1,-2);
        TextView subject = text(TextUtils.isEmpty(item.subject) ? "（无主题）" : item.subject,
                14,item.unread ? ink : subtle,false);
        subject.setPadding(0,dp(4),0,0);
        details.addView(subject,-1,-2);
        row.addView(details,new LinearLayout.LayoutParams(0,-2,1));
        action(row,0,0,()->a.open(item));
        return row;
    }
}
