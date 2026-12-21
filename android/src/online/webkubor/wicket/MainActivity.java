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

    @Override public void onDestroy(){version++;io.shutdownNow();super.onDestroy();}
    @Override public void onBackPressed(){if(back!=null)back.run();else super.onBackPressed();}
    private void notice(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private void show(View screen,Runnable previous){
        version++;
        back=previous;
        root.removeAllViews();
        root.addView(screen);
        screen.setAlpha(.6f);
        screen.animate().alpha(1).setDuration(170).start();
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
    private void card(View v,int color){
        GradientDrawable g=new GradientDrawable();
        g.setColor(color);g.setCornerRadius(dp(15));
        v.setBackground(g);
        v.setPadding(dp(16),dp(15),dp(16),dp(15));
        ((LinearLayout.LayoutParams)v.getLayoutParams()).topMargin=dp(10);
    }
    private TextView button(LinearLayout l,String name,boolean primary,Runnable action){
        TextView b=text(l,name,16,primary?bg:blue);
        b.setGravity(Gravity.CENTER);b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setOnClickListener(v->action.run());
        b.setFocusable(true);b.setForeground(getDrawable(android.R.drawable.list_selector_background));
        card(b,primary?blue:paper);return b;
    }
    private EditText field(LinearLayout l,String hint,String value,int type){
        EditText e=new EditText(this);
        e.setHint(hint);e.setText(value);e.setTextSize(16);e.setTextColor(ink);
        e.setHintTextColor(muted);e.setInputType(type);e.setSaveEnabled(false);
        l.addView(e);card(e,paper);return e;
    }
    private static String host(String email){
        if(!android.util.Patterns.EMAIL_ADDRESS.matcher(email).matches())return null;
        String domain=email.substring(email.lastIndexOf('@')+1).toLowerCase(Locale.ROOT);
        switch(domain){
            case "gmail.com":case "163.com":case "126.com":case "qq.com":return domain;
            default:return null;
        }
    }
    void add(String email){
        LinearLayout l=page("连接邮箱",pending.isEmpty()?this::home:this::accounts);
        text(l,"支持 Gmail、QQ、163 和 126 邮箱。",15,muted);
        EditText address=field(l,"邮箱地址",email,33);
        if(email.isEmpty()){
            LinearLayout domains=new LinearLayout(this);
            l.addView(domains);
            for(String d:new String[]{"gmail.com","qq.com","163.com","126.com"}){
                TextView choice=text(domains,d.substring(0,d.indexOf('.')),15,blue);
                choice.setLayoutParams(new LinearLayout.LayoutParams(0,dp(48),1));
                choice.setGravity(Gravity.CENTER);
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
    void accounts(){
        loading=false;
        LinearLayout l=page("邮箱账号",this::home);
        for(Mail.Account a:saved){
            button(l,(a==active?"✓  ":"")+a.email,false,()->switchTo(a));
            TextView manage=text(l,"更新授权码    ·    移除账号",14,muted);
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
            for(String s:pending)button(l,s+"  ›",false,()->add(s));
        }
        button(l,"添加邮箱",true,()->add(""));
        button(l,"从 Mac 导入",false,this::importFile);
    }
    void importFile(){
        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*"),8);
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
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
            items.add(new Mail.Item(i,System.currentTimeMillis()-(5+i*i*60)*60000L,s[0],"demo@example.invalid",s[1],i<2));
        }
        home();
    }
    private static final String[][] SAMPLES={
        {"Wicket","欢迎使用 Wicket","这是一封示例邮件。点击左上角的账号入口，即可连接自己的邮箱。"},
        {"设计周刊","本周灵感 · 城市与留白","今天的灵感来自清晨的街道。"},
        {"北岛工作室","周五的评审调整到下午三点","会议室不变，周五见。"},
        {"阅读清单","你收藏的三篇文章","阅读清单已经整理好了。"},
        {"小林","胶片冲洗好了","这周末一起去取照片吧。"},
        {"日历","明天的日程提醒","上午十点，产品例会。"}
    };
    void open(Mail.Item item){
        loading=false;
        LinearLayout l=page(item.subject.isEmpty()?"无主题":item.subject,this::home);
        text(l,item.from+"\n"+item.address+"\n"+java.text.DateFormat.getDateTimeInstance().format(new Date(item.time)),14,muted);
        TextView body=text(l,"正在读取…",17,ink);card(body,paper);body.setTextIsSelectable(true);
        TextView copy=button(l,"复制验证码",false,()->{});
        copy.setVisibility(View.GONE);
        if(preview)body.setText(SAMPLES[(int)item.uid][2]);
        else{
            Mail.Account account=active;
            run(()->Mail.read(account,item.uid),s->{
                body.setText(s.isEmpty()?"没有可显示的文本":s);
                java.util.regex.Matcher match=java.util.regex.Pattern.compile(
                    "(?i)(?:验证码|校验码|verification code|security code|one.time password|OTP)[^0-9]{0,32}([0-9]{4,8})(?![0-9])"
                ).matcher(item.subject+" "+s);
                if(match.find()){
                    String code=match.group(1);
                    copy.setVisibility(View.VISIBLE);
                    copy.setOnClickListener(v->{
                        ClipData clip=ClipData.newPlainText("Wicket",code);
                        PersistableBundle extras=new PersistableBundle();
                        extras.putBoolean("android.content.extra.IS_SENSITIVE",true);
                        clip.getDescription().setExtras(extras);
                        getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                        copy.setText("已复制");
                    });
                }
            },
                e->body.setText("无法读取正文，请返回刷新后重试。"));
        }
        if(!item.address.isEmpty())button(l,"回复",true,()->write(item.address,"Re: "+item.subject));
    }
    void compose(){loading=false;write("","");}
    private void write(String to,String subject){
        LinearLayout l=page("写邮件",this::home);
        text(l,preview?"体验模式 · 不会发送邮件":"发件人  "+active.email,14,muted);
        EditText recipient=field(l,"收件人",to,33);
        EditText title=field(l,"主题",subject,1);
        EditText content=field(l,"正文","",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        content.setMinLines(7);content.setGravity(Gravity.TOP);
        TextView send=button(l,"发送",true,()->{});
        back=()->{
            if(!send.isEnabled()){notice("正在发送，请稍候");return;}
            if(content.length()==0&&title.getText().toString().equals(subject)){home();return;}
            new AlertDialog.Builder(this).setMessage("放弃这封邮件？").setNegativeButton("继续编辑",null)
                .setPositiveButton("放弃",(d,i)->home()).show();
        };
        ((TextView)l.getChildAt(0)).setOnClickListener(v->back.run());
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
