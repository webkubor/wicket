package online.webkubor.wicket;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Activity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private List<Mail.Account> saved = new ArrayList<>();
    private final Set<String> pending = new LinkedHashSet<>();
    private List<Mail.Item> items = new ArrayList<>();
    private Mail.Account active;
    private boolean preview, locked, loading;
    private int version, bg, paper, ink, muted, blue;
    private FrameLayout root;
    private Runnable back;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        boolean night = (getResources().getConfiguration().uiMode & 48)==32;
        bg=night?0xff202b33:0xfff1f5f8;
        paper=night?0xff2b3842:Color.WHITE;
        ink=night?0xffeef4f8:0xff192831;
        muted=night?0xffafc1cc:0xff546976;
        blue=night?0xff82c3ee:0xff336787;
        root=new FrameLayout(this);
        root.setBackgroundColor(bg);
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        root.setSystemUiVisibility(night?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if(Build.VERSION.SDK_INT>=35) root.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets b=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
            v.setPadding(b.left,b.top,b.right,b.bottom);
            return i;
        });
        setContentView(root);
        try { saved=new ArrayList<>(Vault.load(this)); }
        catch(Exception e){ locked=true; }
        if(saved.isEmpty()) start();
        else switchTo(saved.get(0));
        if(locked) notice("设备密钥不可用，已保护原数据。请先检查系统安全设置。");
    }

    @Override public void onDestroy(){stopPair();version++;io.shutdownNow();super.onDestroy();}
    @Override public void onBackPressed(){if(back!=null)back.run();else super.onBackPressed();}
    private void notice(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private void show(View screen,Runnable previous){
        version++;
        back=previous;
        root.removeAllViews();
        root.addView(screen);
        screen.setTranslationY(dp(7));screen.setAlpha(.5f);
        screen.animate().translationY(0).alpha(1).setDuration(170).start();
    }
    private void start(){preview=false;active=null;items.clear();show(Setup.create(this),null);}
    private void home(){
        if(active==null&&!preview){start();return;}
        show(Inbox.create(this,items,preview?"示例邮箱":active.email,preview,loading),preview?this::start:null);
    }
    private LinearLayout page(String title,Runnable previous){
        ScrollView scroll=new ScrollView(this);
        LinearLayout l=new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(22),dp(8),dp(22),dp(34));
        scroll.addView(l);
        TextView nav=text(l,"‹   返回",16,blue);
        nav.setOnClickListener(v->previous.run());
        text(l,title,27,ink).setTypeface(Typeface.DEFAULT_BOLD);
        show(scroll,previous);
        return l;
    }
    private TextView text(LinearLayout l,String value,int size,int color){
        TextView t=new TextView(this);
        t.setText(value);t.setTextColor(color);t.setTextSize(size);
        t.setPadding(0,dp(12),0,dp(12));t.setLineSpacing(0,1.18f);
        l.addView(t);return t;
    }
    static android.graphics.drawable.RippleDrawable feedback(int radius){
        GradientDrawable mask=new GradientDrawable();
        mask.setCornerRadius(radius);
        mask.setColor(Color.WHITE);
        return new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x398bbfe1),null,mask);
    }
    static GradientDrawable surface(boolean dark,boolean primary,int radius){
        int[] palette=primary?new int[]{0xff5285a6,0xff356a8d,0xff2b5e80}
            :dark?new int[]{0xff30414e,0xff293844}:new int[]{0xffffffff,0xfff8fafc};
        GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,palette);
        g.setCornerRadius(radius);
        g.setStroke(1,primary?0x40305268:dark?0x26ffffff:0x242d4b66);
        return g;
    }
    private void card(View v,int color){
        boolean primary=color==blue;
        v.setBackground(surface(paper!=Color.WHITE,primary,dp(14)));
        v.setElevation(dp(primary?3:1));
        if(v instanceof EditText){
            v.setOnFocusChangeListener((view,focus)->{
                GradientDrawable panel=surface(paper!=Color.WHITE,false,dp(14));
                if(focus)panel.setStroke(dp(1),blue);
                view.setBackground(panel);
            });
        }
        v.setPadding(dp(16),dp(15),dp(16),dp(15));
        ((LinearLayout.LayoutParams)v.getLayoutParams()).topMargin=dp(10);
    }
    private TextView button(LinearLayout l,String name,boolean primary,Runnable action){
        TextView b=text(l,name,16,primary?Color.WHITE:blue);
        b.setGravity(Gravity.CENTER);b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setOnClickListener(v->action.run());
        b.setFocusable(true);b.setForeground(feedback(dp(14)));
        card(b,primary?blue:paper);return b;
    }
    private EditText field(LinearLayout l,String hint,String value,int type){
        EditText e=new EditText(this);
        e.setHint(hint);e.setText(value);e.setTextSize(16);e.setTextColor(ink);
        e.setHintTextColor(muted);e.setInputType(type);e.setSaveEnabled(false);
        l.addView(e);card(e,paper);return e;
    }
    static String host(String email){
        if(!android.util.Patterns.EMAIL_ADDRESS.matcher(email).matches())return null;
        String domain=email.substring(email.lastIndexOf('@')+1).toLowerCase(Locale.ROOT);
        switch(domain){
            case "gmail.com":case "163.com":case "126.com":case "qq.com":return domain;
            default:return null;
        }
    }
    void add(String email){
        LinearLayout l=page("连接邮箱",pending.isEmpty()&&active==null&&!preview?this::home:this::accounts);
        text(l,"邮箱地址",14,muted);
        EditText address=field(l,"输入完整邮箱地址",email,33);
        if(email.isEmpty()){
            LinearLayout domains=new LinearLayout(this);
            l.addView(domains);
            String[] suffixes={"gmail.com","qq.com","163.com","126.com"};
            String[] labels={"Gmail","QQ","163","126"};
            for(int index=0;index<suffixes.length;index++){
                String d=suffixes[index];
                TextView choice=text(domains,labels[index],13,ink);
                choice.setLayoutParams(new LinearLayout.LayoutParams(0,dp(60),1));
                choice.setGravity(Gravity.CENTER);
                choice.setPadding(0,dp(6),0,0);
                android.graphics.drawable.Drawable logo=getDrawable(providerIcon(d));
                logo.setBounds(0,0,dp(23),dp(23));
                choice.setCompoundDrawables(null,logo,null,null);
                choice.setCompoundDrawablePadding(dp(3));
                choice.setForeground(feedback(dp(14)));
                choice.setOnClickListener(v->{
                    String user=address.getText().toString().split("@",-1)[0];
                    address.setText(user+"@"+d);
                    address.requestFocus();address.setSelection(user.length());
                });
            }
        }
        EditText secret=field(l,"授权码或应用专用密码","",129);
        secret.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        TextView help=text(l,"请在邮箱设置里开启 IMAP 服务，生成授权码。",14,muted);
        address.addTextChangedListener(new android.text.TextWatcher(){
            public void afterTextChanged(android.text.Editable value){
                String domain=host(value.toString().trim());
                help.setText("gmail.com".equals(domain)?"在 Google 账号中启用两步验证，生成应用专用密码。":
                    "请在邮箱设置里开启 IMAP 服务，生成授权码。");
            }
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
        });
        address.setText(email);
        if(!email.isEmpty())secret.requestFocus();
        TextView connect=button(l,"连接并收取邮件",true,()->{});
        connect.setOnClickListener(v->{
            String mail=address.getText().toString().trim(), domain=host(mail);
            String code=secret.getText().toString().trim();
            if(domain==null){address.setError("请输入支持的邮箱地址");return;}
            if(code.isEmpty()){secret.setError("请填写授权码");return;}
            if(locked){notice("设备密钥不可用，无法保存");return;}
            Mail.Account candidate=new Mail.Account(mail,code,"imap."+domain,"smtp."+domain);
            connect.setEnabled(false);connect.setText("正在验证…");
            run(()->Mail.list(candidate),result->{
                connect.setEnabled(true);connect.setText("连接并收取邮件");
                if(!remember(candidate))return;
                pending.removeIf(s->s.equalsIgnoreCase(mail));
                active=candidate;items=result;loading=false;preview=false;
                if(pending.isEmpty())home();else accounts();
            },error->{connect.setEnabled(true);connect.setText("重新连接");help.setText(reason(error));});
        });
        text(l,"仅连接邮箱服务商。授权码使用本机密钥加密保存。",13,muted);
    }

    private boolean remember(Mail.Account account){
        List<Mail.Account> next=new ArrayList<>(saved);
        next.removeIf(a->a.email.equalsIgnoreCase(account.email));next.add(0,account);
        return persist(next);
    }
    private boolean persist(List<Mail.Account> next){
        try{Vault.save(this,next);saved=next;return true;}
        catch(Exception e){notice("未能安全保存账号");return false;}
    }
    private void switchTo(Mail.Account a){
        if(saved.get(0)!=a&&!remember(a))return;
        active=a;preview=false;items=new ArrayList<>();refresh();
    }
    private int providerIcon(String domain){
        switch(domain){
            case "gmail.com":return R.drawable.mail_gmail;
            case "qq.com":return R.drawable.mail_qq;
            case "163.com":return R.drawable.mail_163;
            case "126.com":return R.drawable.mail_126;
            default:return R.drawable.logo;
        }
    }
    private TextView accountRow(LinearLayout parent,String email,String suffix,Runnable action){
        LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);
        parent.addView(row,-1,-2);card(row,paper);
        row.setPadding(dp(14),dp(5),dp(8),dp(5));
        ImageView icon=new ImageView(this);
        icon.setImageResource(providerIcon(email.substring(email.lastIndexOf('@')+1)));
        row.addView(icon,dp(29),dp(29));
        TextView label=text(row,email,15,ink);
        label.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        label.setPadding(dp(10),dp(12),dp(5),dp(12));
        TextView right=text(row,suffix,14,blue);
        right.setGravity(Gravity.CENTER);right.setMinWidth(dp(44));
        if(action!=null){
            row.setForeground(feedback(dp(14)));
            row.setOnClickListener(v->action.run());
        }
        return right;
    }
    void accounts(){
        loading=false;
        LinearLayout l=page("邮箱账号",this::home);
        for(Mail.Account a:saved){
            TextView manage=accountRow(l,a.email,"管理",()->switchTo(a));
            if(a==active){
                GradientDrawable current=surface(paper!=Color.WHITE,false,dp(14));
                current.setStroke(dp(1),blue);
                ((View)manage.getParent()).setBackground(current);
            }
            manage.setContentDescription("管理 "+a.email);
            manage.setOnClickListener(v->new AlertDialog.Builder(this).setTitle(a.email)
                .setItems(new String[]{"更新授权码","从手机移除"},(d,i)->{
                    if(i==0){add(a.email);return;}
                    new AlertDialog.Builder(this).setMessage("从手机移除 "+a.email+"？邮箱内的邮件会保留。")
                    .setNegativeButton("取消",null).setPositiveButton("移除",(dialog,which)->{
                        List<Mail.Account> next=new ArrayList<>(saved);next.remove(a);
                        if(!persist(next))return;
                        if(active!=a)accounts();else if(next.isEmpty())start();else switchTo(next.get(0));
                    }).show();
                }).show());
        }
        if(!pending.isEmpty()){
            text(l,"待连接  ·  "+pending.size(),15,muted);
            for(String s:pending)accountRow(l,s,"连接",()->add(s));
        }
        if(preview)text(l,"正在体验示例邮箱。连接自己的邮箱后，即可收发真实邮件。",15,muted);
        l.addView(new Space(this),-1,dp(22));
        Setup.actions(this,l);
        TextView file=text(l,"从文件导入邮箱地址",14,blue);
        file.setGravity(Gravity.CENTER);file.setOnClickListener(v->importFile());
    }
    private Pairing pairing;
    private final Handler pairTimer = new Handler(Looper.getMainLooper());

    void scan(){
        if(locked){notice("设备密钥不可用，无法保存账号");return;}
        startActivityForResult(new Intent(this,ScanActivity.class),9);
    }

    private void stopPair(){
        pairTimer.removeCallbacksAndMessages(null);
        if(pairing!=null)pairing.close();
        pairing=null;
    }

    private void cancelPair(){
        stopPair();
        if(saved.isEmpty()&&!preview)start();else accounts();
    }

    private void pairError(String message){
        stopPair();
        LinearLayout l=page("未完成同步",this::cancelPair);
        text(l,message,16,muted);
        button(l,"重新扫码",true,this::scan);
        button(l,"手动添加邮箱",false,()->add(""));
    }

    private void pairWith(String qr){
        stopPair();
        Pairing session = new Pairing();
        pairing=session;
        LinearLayout l=page("在 Mac 上确认",this::cancelPair);
        text(l,"核对两台设备上的数字。只有完全一致时，才在 Mac 上允许同步。",16,muted);
        TextView digits=text(l,session.code,34,blue);
        digits.setTypeface(Typeface.MONOSPACE,Typeface.BOLD);
        digits.setGravity(Gravity.CENTER);
        digits.setLetterSpacing(.16f);
        card(digits,paper);
        TextView status=text(l,"正在连接 Mac…",15,muted);
        button(l,"取消同步",false,this::cancelPair);
        pairTimer.postDelayed(()->pairError("配对已过期，请在 Mac 上生成新的二维码。"),120000);
        Thread worker=new Thread(()->{
            try {
                List<Mail.Account> incoming=session.receive(qr,()->runOnUiThread(()->{
                    if(pairing==session)status.setText("已连接，等待 Mac 确认…");
                }));
                runOnUiThread(()->{if(pairing==session)reviewPair(session,incoming);});
            } catch(Exception e){
                runOnUiThread(()->{
                    if(pairing!=session)return;
                    pairError(e instanceof SecurityException?"Mac 未授权此次同步，手机上的账号没有改变。":
                        "请确认两台设备在同一局域网，Mac 允许 Wicket 接收连接，且二维码未过期。");
                });
            }
        },"Wicket pairing");
        worker.start();
    }

    private void reviewPair(Pairing session,List<Mail.Account> incoming){
        pairTimer.postDelayed(()->pairError("确认超时，账号没有改变。请重新扫码。"),55000);
        LinearLayout l=page("确认邮箱",this::cancelPair);
        Set<String> names=new HashSet<>();
        for(Mail.Account a:incoming){
            names.add(a.email);
            boolean update=saved.stream().anyMatch(old->old.email.equalsIgnoreCase(a.email));
            accountRow(l,a.email,update?"更新授权":"新增",null);
        }
        text(l,"仅连接你认识的邮箱。授权码将在这台手机上加密保存，其他账号不受影响。",15,muted);
        button(l,"连接 "+incoming.size()+" 个邮箱",true,()->{
            if(pairing!=session)return;
            List<Mail.Account> next=new ArrayList<>(incoming);
            for(Mail.Account old:saved)if(!names.contains(old.email.toLowerCase(Locale.ROOT)))next.add(old);
            if(!persist(next)){pairError("本机无法安全保存授权，请检查设备存储。");return;}
            pending.removeIf(s->names.contains(s.toLowerCase(Locale.ROOT)));
            pairing=null;
            pairTimer.removeCallbacksAndMessages(null);
            new Thread(()->{
                try{session.acknowledge();}
                catch(IOException ignored){runOnUiThread(()->notice("已保存到手机，Mac 未收到回执。"));}
                finally{session.close();}
            },"Wicket receipt").start();
            notice("已保存 "+incoming.size()+" 个邮箱，正在收取邮件");
            switchTo(next.get(0));
        });
        button(l,"取消",false,this::cancelPair);
    }

    void importFile(){
        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*"),8);
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==9){
            if(result==RESULT_OK&&data!=null)pairWith(data.getStringExtra("qr"));
            return;
        }
        if(request!=8||result!=RESULT_OK||data==null||data.getData()==null)return;
        run(()->{
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            try(InputStream stream=getContentResolver().openInputStream(data.getData())){
                byte[] buf=new byte[4096];int n;
                while((n=stream.read(buf))!=-1){
                    if(bytes.size()+n>65536)throw new IOException();
                    bytes.write(buf,0,n);
                }
            }
            JSONObject obj=new JSONObject(bytes.toString("UTF-8"));
            if(!"wicket-accounts-v1".equals(obj.getString("format")))throw new IOException();
            JSONArray entries=obj.getJSONArray("accounts");
            if(entries.length()>100)throw new IOException();
            Set<String> accepted=new LinkedHashSet<>();
            for(int i=0;i<entries.length();i++){
                String email=entries.getString(i).trim().toLowerCase(Locale.ROOT);
                if(host(email)!=null)accepted.add(email);
            }
            return accepted;
        },addresses->{
            if(addresses.isEmpty()){notice("没有支持的邮箱地址");return;}
            addresses.removeIf(s->saved.stream().anyMatch(a->a.email.equalsIgnoreCase(s)));
            if(addresses.isEmpty()){notice("这些邮箱已连接");accounts();return;}
            pending.addAll(addresses);
            if(pending.size()==1)add(pending.iterator().next());else accounts();
        },e->notice("请选择 Wicket 导出的账号配置文件"));
    }
    private <T> void run(Callable<T> job,java.util.function.Consumer<T> success,java.util.function.Consumer<Exception> failure){
        int id=version;
        io.execute(()->{
            try{
                T result=job.call();
                runOnUiThread(()->{if(id==version)success.accept(result);});
            }catch(Exception e){runOnUiThread(()->{if(id==version)failure.accept(e);});}
        });
    }
    private String reason(Exception e){
        return e instanceof javax.mail.AuthenticationFailedException?"认证失败，请检查授权码和 IMAP 开关。":"连接失败，请检查网络或邮箱服务设置。";
    }
    void refresh(){
        if(preview){demo();return;}
        Mail.Account account=active;
        loading=true;home();
        run(()->Mail.list(account),list->{items=list;loading=false;home();},
            e->{loading=false;home();notice(reason(e));});
    }
    void demo(){
        preview=true;active=null;loading=false;items=new ArrayList<>();
        for(int i=0;i<SAMPLES.length;i++){
            String[] s=SAMPLES[i];
            items.add(new Mail.Item(i,System.currentTimeMillis()-(4+i*i*6)*60000L,s[0],"demo@example.invalid",s[1],i<3));
        }
        home();
    }
    private static final String[][] SAMPLES={
        {"GitHub","登录验证码 482913","这是一封演示邮件。验证码仅用于体验复制操作。"},
        {"支付宝","验证码 317605","请勿向他人提供验证码。"},
        {"Cloudflare","网站部署成功","新版本已经部署完成。"},
        {"设计周刊","本周灵感 · 城市与留白","今天的灵感来自清晨的街道。"},
        {"北岛工作室","周五的评审调整到下午三点","会议室不变，周五见。"},
        {"阅读清单","你收藏的三篇文章","阅读清单已经整理好了。"},
        {"小林","胶片冲洗好了","这周末一起去取照片吧。"},
        {"日历","明天的日程提醒","上午十点，产品例会。"}
    };
    private static final java.util.regex.Pattern CODE=java.util.regex.Pattern.compile(
        "(?i)(?:验证码|校验码|verification code|security code|one.time password|OTP)[^0-9]{0,32}([0-9]{4,8})(?![0-9])"
    );
    static String otp(String value){
        java.util.regex.Matcher matcher=CODE.matcher(value);
        return matcher.find()?matcher.group(1):"";
    }
    void copyCode(String code){
        ClipData clip=ClipData.newPlainText("Wicket",code);
        PersistableBundle extras=new PersistableBundle();
        extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
        clip.getDescription().setExtras(extras);
        getSystemService(ClipboardManager.class).setPrimaryClip(clip);
    }
    private LinearLayout toolbarPage(String title,TextView action,Runnable previous){
        LinearLayout page=new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar=new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(12),dp(7),dp(14),dp(7));
        TextView nav=text(bar,"‹  返回",16,blue);
        nav.setGravity(Gravity.CENTER);
        nav.setOnClickListener(v->{if(back!=null)back.run();});
        nav.setLayoutParams(new LinearLayout.LayoutParams(dp(68),dp(48)));
        TextView name=text(bar,title,17,ink);
        name.setGravity(Gravity.CENTER);name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        action.setTextColor(Color.WHITE);action.setTextSize(15);
        action.setGravity(Gravity.CENTER);action.setBackground(surface(paper!=Color.WHITE,true,dp(12)));
        action.setElevation(dp(2));action.setForeground(feedback(dp(14)));
        bar.addView(action,dp(68),dp(40));page.addView(bar,-1,-2);
        ScrollView scroll=new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout content=new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(18),dp(2),dp(18),dp(24));
        scroll.addView(content,-1,-2);
        page.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        show(page,previous);
        return content;
    }
    private EditText composeLine(LinearLayout box,String label,String initial,int type){
        LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);
        box.addView(row,-1,-2);
        TextView prefix=text(row,label,14,muted);
        prefix.setMinWidth(dp(62));
        EditText input=new EditText(this);
        input.setInputType(type);input.setSingleLine(true);input.setText(initial);
        input.setContentDescription(label);input.setBackground(null);
        input.setSaveEnabled(false);input.setTextColor(ink);input.setTextSize(16);
        row.addView(input,new LinearLayout.LayoutParams(0,dp(54),1));
        View divider=new View(this);divider.setBackgroundColor(paper==Color.WHITE?0x172d4b66:0x27ffffff);
        box.addView(divider,-1,1);
        return input;
    }
    void open(Mail.Item item){
        loading=false;
        String title=item.subject.isEmpty()?"无主题":item.subject;
        String code=otp(title);
        TextView reply=new TextView(this);reply.setText("回复");
        reply.setVisibility(item.address.isEmpty()?View.INVISIBLE:View.VISIBLE);
        reply.setOnClickListener(v->write(item.address,"Re: "+item.subject));
        LinearLayout l=toolbarPage("邮件",reply,this::home);
        String heading=code.isEmpty()?title:title.replace(code,"").trim();
        text(l,heading.isEmpty()?"验证码":heading,24,ink).setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout sender=new LinearLayout(this);
        sender.setGravity(Gravity.CENTER_VERTICAL);
        l.addView(sender,-1,-2);
        String name=item.from.isEmpty()?item.address:item.from;
        TextView icon=text(sender,name.isEmpty()?"?":name.substring(0,name.offsetByCodePoints(0,1)),18,Color.WHITE);
        icon.setPadding(0,0,0,0);icon.setGravity(Gravity.CENTER);
        GradientDrawable circle=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0xff999fac,0xff616978});
        circle.setShape(GradientDrawable.OVAL);
        icon.setBackground(circle);icon.setLayoutParams(new LinearLayout.LayoutParams(dp(42),dp(42)));
        LinearLayout contact=new LinearLayout(this);contact.setOrientation(LinearLayout.VERTICAL);
        contact.setPadding(dp(10),0,dp(6),0);
        sender.addView(contact,new LinearLayout.LayoutParams(0,-2,1));
        TextView from=text(contact,name,16,ink);
        from.setTypeface(Typeface.DEFAULT_BOLD);from.setSingleLine();from.setPadding(0,0,0,0);
        TextView address=text(contact,item.address,12,muted);
        address.setPadding(0,dp(3),0,0);address.setSingleLine();
        text(sender,new java.text.SimpleDateFormat("MM/dd  HH:mm",Locale.ROOT).format(new Date(item.time)),12,muted);
        sender.setPadding(0,dp(4),0,dp(10));
        TextView copy=button(l,"复制验证码",false,()->{});
        copy.setVisibility(View.GONE);
        TextView body=text(l,"正在读取…",17,ink);card(body,paper);body.setTextIsSelectable(true);
        body.setMinHeight(dp(160));body.setLineSpacing(0,1.4f);
        java.util.function.Consumer<String> display=value->{
            body.setText(value.isEmpty()?"没有可显示的文本":value);
            String found=otp(title+" "+value);
            if(found.isEmpty())return;
            copy.setVisibility(View.VISIBLE);
            copy.setText(found+"     复制验证码");
            copy.setOnClickListener(v->{copyCode(found);copy.setText(found+"     已复制");});
        };
        if(preview)display.accept(SAMPLES[(int)item.uid][2]);
        else{
            Mail.Account account=active;
            run(()->Mail.read(account,item.uid),display,
                e->body.setText("无法读取正文，请返回刷新后重试。"));
        }

    }
    void compose(){loading=false;write("","");}
    private void write(String to,String subject){
        TextView send=new TextView(this);send.setText("发送");
        LinearLayout l=toolbarPage(to.isEmpty()?"写邮件":"回复",send,this::home);
        text(l,preview?"示例邮箱  ·  体验模式不会发信":"发件人  "+active.email,14,muted);
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
        l.addView(box,new LinearLayout.LayoutParams(-1,-2,1));card(box,paper);
        box.setPadding(dp(16),0,dp(16),dp(12));
        EditText recipient=composeLine(box,"收件人",to,33);
        EditText title=composeLine(box,"主题",subject,1);
        EditText content=new EditText(this);
        content.setHint("写下邮件内容…");content.setTextColor(ink);content.setHintTextColor(muted);
        content.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        content.setMinLines(5);content.setTextSize(16);content.setGravity(Gravity.TOP);
        content.setPadding(0,dp(18),0,0);content.setBackground(null);content.setSaveEnabled(false);
        box.addView(content,new LinearLayout.LayoutParams(-1,-2,1));
        back=()->{
            if(!send.isEnabled()){notice("正在发送，请稍候");return;}
            if(recipient.getText().toString().equals(to)&&content.length()==0&&title.getText().toString().equals(subject)){home();return;}
            new AlertDialog.Builder(this).setMessage("放弃这封邮件？").setNegativeButton("继续编辑",null)
                .setPositiveButton("放弃",(d,i)->home()).show();
        };

        send.setOnClickListener(v->{
            if(preview){notice("体验模式不会发信");return;}
            String dest=recipient.getText().toString().trim(),sub=title.getText().toString(),msg=content.getText().toString();
            if(!android.util.Patterns.EMAIL_ADDRESS.matcher(dest).matches()){recipient.setError("请填写一个收件邮箱");return;}
            if(msg.trim().isEmpty()){content.setError("请填写正文");return;}
            Mail.Account account=active;
            new AlertDialog.Builder(this).setMessage("发送给 "+dest+"？").setNegativeButton("取消",null)
                .setPositiveButton("发送",(dialog,i)->{
                    send.setEnabled(false);send.setText("正在发送…");
                    run(()->{Mail.send(account,dest,sub,msg);return true;},ok->{home();notice("邮件已发送");},
                        e->{send.setEnabled(true);send.setText("发送");notice("未确认发送成功，请核实后再试。");});
                }).show();
        });
    }
}
