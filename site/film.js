// Wicket 官网的「影片」：首页是一支产品短片，滚动 = 拖进度。分镜表和设计见 site/DESIGN.md。
//
// 一切画面都由一个 t（0→1）算出来：render(scene, t) 只写 transform / opacity（和极少量文字），
// 不读布局。t 来自滚动位置（rAF 节流），进度条、键盘、播放键、录屏脚本都只是改 t 的不同方式。
//
//   ?record=1[&scheme=dark]   录屏模式：舞台铺满视口，隐藏导航和进度条，window.__film.seek(t) 逐帧设进度
//   window.__film.go(t)       普通模式下跳到某个进度（测试用）
//
// 系统开了「减少动态效果」时不播片：每章渲染一张静态关键帧，配上字幕，排成分镜卡片。
(() => {
  const root = document.documentElement;
  const film = document.querySelector(".film");
  if (!film) return;
  const stage = film.querySelector(".stage");
  const en = root.lang.startsWith("en");
  const qs = new URLSearchParams(location.search);
  const RECORD = qs.has("record");
  if (RECORD) {
    root.classList.add("rec");
    const s = qs.get("scheme");
    if (s === "light" || s === "dark") root.dataset.scheme = s;
  }
  const reduce = !RECORD && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- 时间轴小工具 ----------
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const ease = {
    io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    out: (x) => 1 - Math.pow(1 - x, 3),
    in: (x) => x * x * x,
    back: (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2),
  };
  const lerp = (a, b, x) => a + (b - a) * x;
  // keyframes(t, [[t0, v0], [t1, v1], …])：v 可以是数字或数组，段内按 easing 插值
  function keyframes(t, stops, e = ease.io) {
    if (t <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      const [t1, v1] = stops[i];
      if (t <= t1) {
        const [t0, v0] = stops[i - 1];
        const x = e((t - t0) / (t1 - t0));
        return Array.isArray(v0) ? v0.map((v, k) => lerp(v, v1[k], x)) : lerp(v0, v1, x);
      }
    }
    return stops[stops.length - 1][1];
  }
  // a→b 淡入，c→d 淡出
  const fade = (t, a, b, c, d) => Math.min(seg(t, a, b), 1 - seg(t, c, d));
  // 在 c 点前后 w 内鼓一下（按下按钮）
  const bump = (t, c, w) => clamp(1 - Math.abs(t - c) / w);
  const r1 = (v) => Math.round(v * 10) / 10;
  const r3 = (v) => Math.round(v * 1000) / 1000;

  // 只在值变了的时候写样式，省掉重复的样式计算
  const memo = new WeakMap();
  function st(el, k, v) {
    let m = memo.get(el);
    if (!m) memo.set(el, (m = {}));
    if (m[k] === v) return;
    m[k] = v;
    if (k.startsWith("--")) el.style.setProperty(k, v);
    else el.style[k] = v;
  }
  const texts = new WeakMap();
  const txt = (el, v) => { v = String(v); if (texts.get(el) !== v) { texts.set(el, v); el.textContent = v; } };
  // 只改 opacity，不切 visibility：图层一直在、内容提前栅格化，出场时不用重绘
  const show = (el, o) => st(el, "opacity", r3(o));
  // 把元素中心放到舞台坐标 (x, y)
  const place = (el, x, y, extra = "") => st(el, "transform", `translate(${r1(x - el._w / 2)}px,${r1(y - el._h / 2)}px)${extra ? " " + extra : ""}`);

  // ---------- 文案（App 界面本身只有中文，所以窗口里的字两种语言都用中文；窗口外的画面跟页面语言） ----------
  const T = en
    ? {
        hint: "Scroll to play — or press ▶", play: "Play", pause: "Pause", progress: "Film progress",
        knock: "knock knock", wait: "waiting for you", stamp: "Waiting for you to send", draft: "DRAFT",
        sign: "wicket · MCP", vault: "Keychain", vaultSub: "macOS login keychain",
        vaultFoot: "The config file only keeps references · mode 600", audit: "Audit log", auditSub: "audit.jsonl · append-only",
        ok: "allowed", no: "blocked", pend: "pending", scope: "out of scope", nogrant: "no grant",
        inkName: "Black & white", inkPoem: "Back to the site's own colors",
      }
    : {
        hint: "往下滚，就是往后播 · 也可以点 ▶", play: "播放", pause: "暂停", progress: "影片进度",
        knock: "咚咚", wait: "等你批", stamp: "等你发送", draft: "草稿",
        sign: "小门 · MCP", vault: "钥匙串", vaultSub: "macOS 登录钥匙串",
        vaultFoot: "配置文件只存引用，权限 600", audit: "审计日志", auditSub: "audit.jsonl · 只追加",
        ok: "放行", no: "拦下", pend: "等你批", scope: "超出范围", nogrant: "未授权",
        inkName: "黑白", inkPoem: "回到官网的黑白",
      };

  // Bloom 色板 15 个变体（dsh-bloom-theme/src/palette.ts 的 PALETTE + VARIANT_LABELS）
  // [accentL, accentD, morandi, bgL, bgD, txL, txD, sfL, sfD, sf2L, sf2D, 中文名, 英文名, 印记, 诗, 英文诗]
  const PAL = [
    ["oklch(55% 0.18 25)", "oklch(72% 0.12 25)", "215 75 75", "oklch(97% 0.005 25)", "oklch(28% 0.02 25)", "oklch(25% 0.02 25)", "oklch(96% 0.01 25)", "oklch(95% 0.005 25)", "oklch(34% 0.02 25)", "oklch(92% 0.005 25)", "oklch(40% 0.02 25)", "朱砂", "Cinnabar", "朱", "日出江花红胜火", "Blooms redder than fire"],
    ["oklch(51% 0.15 8)", "oklch(78% 0.13 8)", "219 147 151", "oklch(98% 0.006 8)", "oklch(24% 0.012 8)", "oklch(24% 0.013 8)", "oklch(96% 0.007 8)", "oklch(95.8% 0.009 8)", "oklch(30% 0.017 8)", "oklch(93% 0.011 8)", "oklch(36% 0.021 8)", "粉霞", "Dawn", "晓", "晓看红湿处", "At dawn, blossoms glow"],
    ["oklch(55% 0.16 47)", "oklch(73% 0.17 50)", "226 128 64", "oklch(97.8% 0.005 60)", "oklch(24% 0.01 50)", "oklch(24% 0.014 50)", "oklch(96% 0.006 60)", "oklch(95.8% 0.006 60)", "oklch(30% 0.012 50)", "oklch(93% 0.008 58)", "oklch(36% 0.015 50)", "橙黄", "Tangerine", "橙", "最是橙黄橘绿时", "Best when oranges turn gold"],
    ["oklch(55% 0.145 72)", "oklch(80% 0.13 72)", "218 158 72", "oklch(98% 0.004 72)", "oklch(24.5% 0.008 70)", "oklch(24% 0.012 72)", "oklch(95% 0.005 72)", "oklch(96.2% 0.005 72)", "oklch(30.5% 0.01 70)", "oklch(93.4% 0.007 72)", "oklch(36.5% 0.012 70)", "落霞", "Afterglow", "霞", "落霞与孤鹜齐飞", "Sunset and a lonely flight"],
    ["oklch(49.9% 0.06 29)", "oklch(75% 0.12 30)", "180 160 155", "oklch(95.9% 0.01 25)", "oklch(20.1% 0.019 30)", "oklch(25% 0.02 29)", "oklch(95.9% 0.01 25)", "oklch(94.1% 0.01 33)", "oklch(27.9% 0.02 28)", "oklch(91% 0.01 33)", "oklch(33.9% 0.03 28)", "赭石", "Stone", "赭", "秋山敛余照", "Hills gather the last light"],
    ["oklch(55.5% 0.12 70)", "oklch(78% 0.11 70)", "159 100 1", "oklch(97.5% 0.008 74)", "oklch(26% 0.018 60)", "oklch(24% 0.02 74)", "oklch(95% 0.008 70)", "oklch(95.6% 0.01 82)", "oklch(32% 0.020 60)", "oklch(93% 0.014 78)", "oklch(38% 0.022 60)", "琥珀", "Amber", "琥", "玉碗盛来琥珀光", "A jade bowl of amber light"],
    ["oklch(50% 0.12 98)", "oklch(86% 0.14 98)", "214 186 92", "oklch(97.8% 0.006 95)", "oklch(24% 0.008 95)", "oklch(24% 0.014 95)", "oklch(96% 0.008 95)", "oklch(95.8% 0.008 95)", "oklch(30% 0.012 95)", "oklch(93% 0.01 95)", "oklch(36% 0.015 95)", "轻黄", "Osmanthus", "桂", "暗淡轻黄体性柔", "Pale gold, gentle by nature"],
    ["oklch(51% 0.10 160)", "oklch(82% 0.12 160)", "128 196 166", "oklch(97.6% 0.006 160)", "oklch(24% 0.012 165)", "oklch(24% 0.015 165)", "oklch(96% 0.008 160)", "oklch(95.6% 0.008 160)", "oklch(30% 0.015 165)", "oklch(92.8% 0.01 160)", "oklch(36% 0.018 165)", "草色", "Mint", "草", "草色遥看近却无", "Green from afar, gone up close"],
    ["oklch(54.1% 0.111 115)", "oklch(71.9% 0.120 115)", "138 154 91", "oklch(97% 0.011 112)", "oklch(20% 0.019 113)", "oklch(25% 0.02 116)", "oklch(96% 0.011 118)", "oklch(94.9% 0.009 113)", "oklch(27.9% 0.02 116)", "oklch(91.9% 0.009 113)", "oklch(34% 0.03 116)", "竹青", "Sage", "竹", "绿竹猗猗", "Bamboo green, growing tall"],
    ["oklch(51% 0.12 195)", "oklch(75% 0.12 195)", "95 168 178", "oklch(96% 0.01 195)", "oklch(20% 0.02 195)", "oklch(25% 0.02 195)", "oklch(96% 0.01 195)", "oklch(94% 0.01 195)", "oklch(28% 0.02 195)", "oklch(92% 0.01 195)", "oklch(38% 0.02 195)", "天青", "Ripple", "天", "雨过天青云破处", "After rain, sky breaks blue"],
    ["oklch(50% 0.08 240)", "oklch(72% 0.12 240)", "146 168 179", "oklch(96% 0.01 240)", "oklch(28% 0.02 240)", "oklch(25% 0.02 240)", "oklch(96% 0.01 240)", "oklch(94% 0.01 240)", "oklch(34% 0.02 240)", "oklch(91% 0.01 240)", "oklch(40% 0.02 240)", "黛蓝", "Mist", "黛", "山色有无中", "Hills half there, half gone"],
    ["oklch(50% 0.13 258)", "oklch(74% 0.10 255)", "47 98 172", "oklch(97.4% 0.006 240)", "oklch(23.1% 0.019 249)", "oklch(23% 0.02 249)", "oklch(96.1% 0.008 237)", "oklch(95.6% 0.008 242)", "oklch(30.1% 0.022 251)", "oklch(92.4% 0.013 244)", "oklch(35.9% 0.025 251)", "青金", "Lapis", "金", "碧海青天夜夜心", "Sea, sky, a heart each night"],
    ["oklch(52% 0.11 295)", "oklch(75% 0.11 295)", "164 148 190", "oklch(97% 0.012 295)", "oklch(26% 0.02 295)", "oklch(25% 0.02 295)", "oklch(96% 0.012 295)", "oklch(95% 0.014 295)", "oklch(32% 0.022 295)", "oklch(92.5% 0.016 295)", "oklch(38% 0.024 295)", "青莲", "Lavender", "莲", "清水出芙蓉", "A lotus from clear water"],
    ["oklch(50% 0.10 320)", "oklch(78% 0.10 320)", "168 145 170", "oklch(97.5% 0.004 320)", "oklch(23% 0.010 320)", "oklch(24% 0.012 320)", "oklch(96% 0.006 320)", "oklch(95.3% 0.006 320)", "oklch(30% 0.015 320)", "oklch(92% 0.008 320)", "oklch(36% 0.018 320)", "银红", "Silver Rose", "银", "银烛秋光冷画屏", "Silver candle, autumn glow"],
    ["oklch(58% 0.22 350)", "oklch(75% 0.18 350)", "232 133 155", "oklch(98% 0.01 350)", "oklch(28% 0.02 350)", "oklch(25% 0.02 354)", "oklch(98% 0.01 350)", "oklch(96% 0.015 350)", "oklch(34% 0.02 350)", "oklch(94% 0.015 350)", "oklch(40% 0.02 350)", "桃夭", "Petal", "桃", "灼灼其华", "Its blossoms ablaze"],
  ];

  // ---------- 画面素材 ----------
  const DOME = "M128 44C194 44 216 96 216 150V216H40V150C40 96 62 44 128 44Z";
  const HOLE = "M122 216V179A19 19 0 0 1 160 179V216Z";
  const VB = 'viewBox="40 44 176 172"';
  const logo = (cls = "") => `<svg class="${cls}" ${VB} aria-hidden="true"><path d="${DOME}${HOLE}" fill-rule="evenodd" fill="currentColor"/></svg>`;
  const leaf = (side) => `<div class="g-leaf ${side}"><svg ${VB}><path class="g-fill" d="${DOME}${HOLE}" fill-rule="evenodd"/><path class="g-rim" d="${DOME}${HOLE}" pathLength="1"/></svg></div>`;
  const I = {
    inbox: '<svg viewBox="0 0 24 24"><path d="M4 13.5 6.2 6h11.6l2.2 7.5V18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 13.5h4.5l1 2h5l1-2H20"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
    pen: '<svg viewBox="0 0 24 24"><path d="M5 19l1-4 9.5-9.5 3 3L9 18zM13.5 7.5l3 3"/></svg>',
    key: '<svg viewBox="0 0 24 24"><circle cx="8.5" cy="12" r="3.5"/><path d="M12 12h8m-3 0v3m-3-3v2"/></svg>',
    log: '<svg viewBox="0 0 24 24"><path d="M6 4.5h12v15H6zM9 9h6M9 12.5h6M9 16h3.5"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></svg>',
  };
  const ACCT = { g1: ["G", "me@gmail.com"], g2: ["G", "work@gmail.com"], n: ["163", "me@163.com"] };
  // 最终从上到下的顺序：[发件人, 头像字, 账号, 时间, 主题, 验证码]
  const MAILS = [
    ["GitHub", "G", "g1", "刚刚", "[GitHub] 你的登录验证码", "482913"],
    ["支付宝", "支", "n", "9 分钟前", "【支付宝】验证码", "205817"],
    ["Cloudflare", "C", "g2", "15 分钟前", "Cloudflare 验证码", "731604"],
    ["李雷", "李", "g1", "1 小时前", "周五技术分享的议题确认", ""],
    ["Vercel", "V", "g1", "2 小时前", "部署成功：wicket-site", ""],
    ["12306", "1", "n", "3 小时前", "网上购票系统-用户支付通知", ""],
    ["npm", "N", "g2", "4 小时前", "Successfully published @kubor/wicket", ""],
    ["Google", "G", "g1", "昨天", "安全提醒：新设备登录了你的账号", ""],
  ];
  const N = MAILS.length;
  const RH = 84; // 列表行高，和 style.css 的 .w-row 一致
  // 信件到达时刻（按到达顺序：最旧的先到）。前 7 封在第 2 章落进来，GitHub 验证码在第 3 章到
  const ARR = [0.18, 0.1935, 0.207, 0.2205, 0.234, 0.2475, 0.261, 0.305];
  const arrival = (j) => ARR[N - 1 - j];
  const prov = (a) => `<i class="pv ${a === "n" ? "n" : "g"}${a === "g2" ? " alt" : ""}">${ACCT[a][0]}</i>`;
  const AUDIT = [
    ["12:48:02", "claude-code", "request_access", "", "pend"],
    ["12:48:09", "claude-code", "list_messages", "gmail", "ok"],
    ["12:48:10", "claude-code", "read_message", "gmail · uid 8812", "ok"],
    ["12:48:31", "claude-code", "create_draft", "gmail", "ok"],
    ["12:48:40", "claude-code", "read_message", "163 · uid 5120", "scope"],
    ["12:49:02", "codex", "list_messages", "", "nogrant"],
  ];
  const res = (k) => (k === "ok" ? `<em class="ok">${T.ok}</em>` : k === "pend" ? `<em class="pend">${T.pend}</em>` : `<em class="no">${T.no} · ${k === "scope" ? T.scope : T.nogrant}</em>`);

  const TPL = `
<div class="el gate">
  <div class="g-dome">
    <div class="g-glow"></div>
    <div class="g-inner"><svg ${VB}><path d="${DOME}"/></svg></div>
    <div class="g-hole"></div>
    ${leaf("lf")}${leaf("rt")}
    <div class="g-door"></div>
    <div class="g-beam"></div>
    <div class="g-floor"></div>
  </div>
  <div class="g-word">Wicket</div>
</div>
<div class="el floor"></div>
<div class="el house">
  <div class="h-light"></div>
  <div class="h-hole"></div>
  ${logo("h-dome")}
  <div class="h-door"></div>
  <div class="h-spill"></div>
  <span class="h-sign">${T.sign}</span>
</div>
<div class="el win">
  <div class="w-bar">
    <span class="lights"><i></i><i></i><i></i></span>
    <div class="w-title"><b>全部收件箱</b><small>3 个账号 · <span class="n-unread">0</span> 封未读</small></div>
    <span class="w-compose">${I.pen}写信</span>
    <span class="w-search">搜索</span>
    <span class="w-redact"><span class="sw"><b></b><i></i></span>打码</span>
  </div>
  <div class="w-body">
    <div class="w-side">
      <div class="w-lab">邮箱</div>
      <div class="w-item on">${I.inbox}<span>全部收件箱</span><b class="n-all">0</b></div>
      <div class="w-item">${I.lock}<span>验证码</span><b>3</b></div>
      <div class="w-item">${I.shield}<span>Agent 授权</span><b class="w-badge">1</b></div>
      <div class="w-item">${I.clock}<span>身份验证器</span><b>4</b></div>
      <div class="w-item">${I.pen}<span>待发草稿</span><b class="w-badge d">1</b></div>
      <div class="w-lab">账号</div>
      ${Object.keys(ACCT).map((a) => `<div class="w-acct" data-a="${a}"><i class="fl"></i>${prov(a)}<span class="rd">${ACCT[a][1]}</span><b class="n-${a}">0</b></div>`).join("")}
    </div>
    <div class="w-list">
      <div class="w-sel"></div>
      ${MAILS.map(([who, av, a, time, subj, code], j) => `
      <div class="w-row" data-j="${j}">
        <i class="dot"></i><i class="av">${av}</i>${prov(a)}
        <div class="l1"><b>${who}</b><time>${time}</time></div>
        <div class="l2"><span>${subj}</span>${code ? `<em class="w-code"><span class="rd">${code}</span><u>复制</u>${j === 0 ? '<i class="w-hl"></i>' : ""}</em>` : ""}</div>
        ${j === 3 ? '<span class="w-bot"><i></i>Claude Code 在读</span><i class="w-scan"></i>' : ""}
      </div>`).join("")}
    </div>
    <div class="w-read">
      <div class="r r0">${logo()}<p>选一封信来读</p><small>3 个账号 · 全部收件箱</small></div>
      <div class="r r1">
        <div class="r-tools"><span>回复</span><span>转发</span><span>标为已读</span><span class="r-copy">${I.copy}复制验证码 <b class="rd">482913</b></span></div>
        <h3>[GitHub] 你的登录验证码</h3>
        <div class="r-from"><i class="av">G</i><div><b>GitHub</b> <span>noreply@github.com</span><small>收件账号 <span class="rd">me@gmail.com</span></small></div><time>12:48</time></div>
        <div class="r-codebox"><small>邮件里的验证码，点一下复制</small><div><b class="rd">482913</b><u>复制</u></div></div>
        <div class="r-lines"><i></i><i></i><i></i></div>
      </div>
      <div class="r r2">
        <div class="r-agent"><i></i>Claude Code 正在读这封 · 在你批准的范围内</div>
        <h3>周五技术分享的议题确认</h3>
        <div class="r-from"><i class="av">李</i><div><b>李雷</b> <span class="rd">li.lei@example.com</span><small>收件账号 <span class="rd">me@gmail.com</span></small></div><time>11:20</time></div>
        <div class="r-body"><p>周五下午的技术分享，想请你讲讲「让 Agent 读邮件」这件事。</p><p>题目你来定，周三前回我一下就行。</p><i class="r-scan"></i></div>
      </div>
    </div>
  </div>
  <div class="w-toast">${I.copy}已复制验证码 482913</div>
</div>
<div class="el totp">
  <div class="t-head"><i class="av">G</i><div><b>GitHub</b><small class="rd">me@gmail.com</small></div>
    <span class="t-ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="fg" cx="18" cy="18" r="15" pathLength="1"/></svg><b class="t-sec">13</b></span></div>
  <div class="t-code">${["59", "30", "62", "", "84", "01", "57"].map((p) => (p ? `<span class="reel"><span class="strip"><b>${p[0]}</b><b>${p[1]}</b></span></span>` : '<span class="gap"></span>')).join("")}</div>
  <div class="t-next">下一个 <b>902 417</b></div>
</div>
<div class="el agent a1"><span class="a-name">Claude Code</span><span class="a-body"><i></i><i></i></span></div>
<div class="el agent a2"><span class="a-name">Codex<span class="a-wait">${T.wait}</span></span><span class="a-body"><i></i><i></i></span></div>
<div class="el wire"></div>
<div class="el pulse"></div>
<div class="el knock"><i></i><i></i><span>${T.knock}</span></div>
<div class="el draft"><b>${T.draft}</b><p>Re: 周五技术分享的议题确认</p><i></i><i></i><i></i><span class="stamp">${T.stamp}</span></div>
<div class="el dlg">
  <div class="d-h"><b>有 Agent 想读写你的邮件</b><small>后面还有 1 条</small></div>
  <p class="d-who"><b>Claude Code</b> 想要<u>读邮件、写草稿</u>，涉及这些账号：</p>
  <span class="d-acct">${prov("g1")}<span class="rd">me@gmail.com</span></span>
  <dl><dt>范围</dt><dd>只看发件人「李雷」的邮件</dd><dt>理由</dt><dd>读周五分享的议题，起草一封回复</dd><dt>时长</dt><dd>1 小时</dd></dl>
  <div class="d-f"><span class="d-sel">按申请：1 小时</span><span class="d-later">稍后处理</span><span class="d-no">拒绝</span><span class="d-ok">批准</span></div>
</div>
<div class="el card2 vault">
  <div class="c-h">${I.key}${T.vault}<small>${T.vaultSub}</small></div>
  <ul>
    <li><span>Wicket</span><span class="rd">me@gmail.com</span><span class="dots">••••••••</span></li>
    <li><span>Wicket</span><span class="rd">me@163.com</span><span class="dots">••••••••</span></li>
    <li><span>wicket-totp</span><span>GitHub</span><span class="dots">••••••••</span></li>
  </ul>
  <p>${T.vaultFoot}</p>
</div>
<div class="el card2 audit">
  <div class="c-h">${I.log}${T.audit}<small>${T.auditSub}</small></div>
  <ol>${AUDIT.map(([tm, who, tool, acc, k]) => `<li><time>${tm}</time><b>${who}</b><span>${tool}${acc ? ` <small>${acc}</small>` : ""}</span>${res(k)}</li>`).join("")}</ol>
</div>
<div class="el paltag"><span class="p-glyph">墨</span><span><b class="p-name"></b><small class="p-poem"></small></span></div>
<div class="el cur"><i></i><svg viewBox="0 0 24 24"><path d="M5 3.5v15.2l4.1-3.9 2.6 5.9 2.7-1.2-2.6-5.8 5.7-.4z"/></svg></div>`;

  // ---------- 两种构图（舞台坐标；画面按 contain 缩放进视口） ----------
  // win: [t, 中心 x, 中心 y, 缩放]（缩放相对窗口原生尺寸：横屏 1240×776，竖屏 400×640）
  const GEO = {
    land: {
      BW: 1600, BH: 1000, top: 46, bottom: 72, recTop: 0, recBottom: 30,
      gate: [800, 430],
      win: [[0.115, 800, 470, 0.42], [0.19, 800, 470, 1], [0.3, 800, 470, 1.04], [0.318, 800, 470, 1.04], [0.348, 950, 700, 1.25], [0.372, 950, 700, 1.25], [0.398, 730, 470, 1], [0.452, 730, 470, 1], [0.492, 540, 440, 0.72], [0.7, 540, 440, 0.72], [0.73, 540, 470, 0.68], [0.783, 540, 470, 0.68], [0.802, 704, 636, 1.2], [0.85, 704, 636, 1.2], [0.872, 800, 500, 0.82], [0.936, 800, 500, 0.9], [0.975, 800, 460, 0.6]],
      totp: [1335, 650], totpFrom: [70, 0],
      house: [1300, 534], queue: 1535, enterFrom: 1760,
      dlg: null, dlgScale: 1.12, draft: [1120, 812], draftScale: 1,
      vault: [1255, 300], audit: [1255, 612], cardFrom: [70, 0],
      pal: [800, 66], floorW: 1100,
    },
    port: {
      BW: 600, BH: 1000, top: 132, bottom: 66, recTop: 230, recBottom: 30,
      gate: [300, 470],
      win: [[0.115, 300, 500, 0.5], [0.19, 300, 500, 1.3], [0.3, 300, 500, 1.34], [0.318, 300, 500, 1.34], [0.348, 204, 756, 1.6], [0.372, 204, 756, 1.6], [0.398, 300, 500, 1.3], [0.45, 300, 500, 1.3], [0.492, 300, 300, 0.82], [0.7, 300, 300, 0.82], [0.73, 300, 250, 0.72], [0.783, 300, 250, 0.72], [0.802, 227, 674, 1.45], [0.85, 227, 674, 1.45], [0.872, 300, 560, 1.15], [0.936, 300, 560, 1.22], [0.975, 300, 500, 0.85]],
      totp: [300, 850], totpFrom: [0, 70],
      house: [190, 760], queue: 470, enterFrom: 700,
      dlg: [300, 330], dlgScale: 1, draft: [300, 915], draftScale: 0.8,
      vault: [300, 600], audit: [300, 760], cardFrom: [0, 70],
      pal: [300, 70], floorW: 640,
    },
  };

  const sysDark = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => (root.dataset.scheme ? root.dataset.scheme === "dark" : sysDark.matches);
  let DARK = isDark();

  // ---------- 绑定一份画面（主舞台或分镜卡片里的克隆） ----------
  function bind(host) {
    const $ = (s) => host.querySelector(s);
    const $$ = (s) => [...host.querySelectorAll(s)];
    const q = {
      night: $(".night"), box: $(".box"),
      gate: $(".gate"), rims: $$(".g-rim"), fills: $$(".g-fill"), leafL: $(".g-leaf.lf"), leafR: $(".g-leaf.rt"),
      gDoor: $(".g-door"), gHole: $(".g-hole"), gGlow: $(".g-glow"), gBeam: $(".g-beam"), gInner: $(".g-inner"), gWord: $(".g-word"),
      win: $(".win"), rows: $$(".w-row"), sel: $(".w-sel"), unread: $(".n-unread"), nAll: $(".n-all"),
      accts: $$(".w-acct").map((el) => ({ el, a: el.dataset.a, fl: el.querySelector(".fl"), n: el.querySelector("b") })),
      badges: $$(".w-badge"), r0: $(".r0"), r1: $(".r1"), r2: $(".r2"),
      hl: $(".w-hl"), chip: $('.w-row[data-j="0"] .w-code'), copyBtn: $('.w-row[data-j="0"] .w-code u'), toast: $(".w-toast"),
      bot: $(".w-bot"), scan: $(".w-scan"), rAgent: $(".r-agent"), rScan: $(".r-scan"),
      rdToggle: $(".w-redact .sw"), rdOn: $(".w-redact .sw b"), rdKnob: $(".w-redact .sw i"),
      totp: $(".totp"), strips: $$(".strip"), tSec: $(".t-sec"), tRing: $(".t-ring .fg"), tNext: $(".t-next"),
      house: $(".house"), floor: $(".floor"), hDoor: $(".h-door"), hLight: $(".h-light"), hSpill: $(".h-spill"),
      a1: $(".a1"), a2: $(".a2"), wait: $(".a-wait"), knock: $(".knock"), rings: $$(".knock i"), knockTxt: $(".knock span"),
      draft: $(".draft"), stamp: $(".stamp"), wire: $(".wire"), pulse: $(".pulse"),
      dlg: $(".dlg"), ok: $(".d-ok"),
      vault: $(".vault"), audit: $(".audit"), lines: $$(".audit li"),
      paltag: $(".paltag"), pGlyph: $(".p-glyph"), pName: $(".p-name"), pPoem: $(".p-poem"),
      cur: $(".cur"), ripple: $(".cur i"),
      pal: undefined, rd: undefined,
    };
    return q;
  }

  // 偏移量（不受 transform 影响），只在初始化和尺寸变化时读一次
  function offsetIn(el, anc) {
    let x = 0, y = 0;
    for (let n = el; n && n !== anc; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return [x + el.offsetWidth / 2, y + el.offsetHeight / 2];
  }
  function measure(q, port) {
    q.port = port;
    q.L = port ? GEO.port : GEO.land;
    q.box.dataset.layout = port ? "portrait" : "landscape";
    for (const el of q.box.querySelectorAll(".el")) { el._w = el.offsetWidth; el._h = el.offsetHeight; }
    q.chipPt = offsetIn(q.copyBtn, q.win);
    q.rdPt = offsetIn(q.rdToggle, q.win);
    q.okPt = offsetIn(q.ok, q.dlg);
    const [hx, hy] = q.L.house, hw = q.house._w, hh = q.house._h;
    q.doorX = hx - hw / 2 + hw * 0.5739; // 小门中心在 logo 宽度的 57.4%
    q.floorY = hy + hh / 2;
    q.doorTop = q.floorY - hh * 0.3256;
    q.winKF = q.L.win.map(([t, x, y, s]) => [t, [x, y, s]]);
    for (const k in q) if (q[k] instanceof Element) memo.delete(q[k]);
    q.pal = undefined;
  }
  // 窗口里的点 → 舞台坐标
  const wpt = (q, [lx, ly]) => [q.ws[0] + (lx - q.win._w / 2) * q.ws[2], q.ws[1] + (ly - q.win._h / 2) * q.ws[2]];

  function applyPalette(q, idx) {
    q.pal = idx;
    q.palDark = DARK;
    const v = idx >= 0 ? PAL[idx] : null;
    const ix = DARK ? [1, 4, 6, 8, 10] : [0, 3, 5, 7, 9];
    ["--wa", "--wbg", "--wtx", "--wsf", "--wsf2"].forEach((p, i) => (v ? q.win.style.setProperty(p, v[ix[i]]) : q.win.style.removeProperty(p)));
    if (v) q.paltag.style.setProperty("--pc", v[DARK ? 1 : 0]); else q.paltag.style.removeProperty("--pc");
    q.pGlyph.textContent = v ? v[13] : "墨";
    q.pName.textContent = v ? (en ? v[12] : v[11]) : T.inkName;
    q.pPoem.textContent = v ? (en ? v[15] : v[14]) : T.inkPoem;
  }

  // ---------- 一帧画面 ----------
  function render(q, t) {
    const L = q.L;
    show(q.night, 1 - seg(t, 0.13, 0.185));

    // 第 1、2 章：圆顶小门亮起 → 小门开缝透光 → 大门打开、镜头推进
    const gOn = t < 0.19 ? 1 - seg(t, 0.162, 0.188) : 0;
    show(q.gate, gOn);
    if (gOn > 0) {
      const draw = ease.out(seg(t, 0, 0.045));
      for (const p of q.rims) st(p, "strokeDashoffset", String(r3(1 - draw)));
      for (const p of q.fills) st(p, "opacity", r3(seg(t, 0.028, 0.065)));
      const crack = ease.io(seg(t, 0.045, 0.088));
      const open = ease.io(seg(t, 0.102, 0.165));
      st(q.gDoor, "transform", `perspective(320px) rotateY(${r1(-50 * crack)}deg)`);
      st(q.gDoor, "opacity", r3(1 - seg(t, 0.1, 0.112)));
      st(q.gHole, "opacity", r3(crack));
      st(q.gGlow, "opacity", r3(Math.max(crack * 0.9, open)));
      st(q.gBeam, "opacity", r3(crack * (1 - open)));
      st(q.gBeam, "transform", `scaleY(${r3(0.15 + 0.85 * crack)})`);
      st(q.leafL, "opacity", r3(1 - seg(t, 0.138, 0.162)));
      st(q.leafR, "opacity", r3(1 - seg(t, 0.138, 0.162)));
      st(q.leafL, "transform", `rotateY(${r1(100 * open)}deg)`);
      st(q.leafR, "transform", `rotateY(${r1(-100 * open)}deg)`);
      st(q.gInner, "opacity", r3(seg(t, 0.098, 0.118)));
      st(q.gWord, "opacity", r3(fade(t, 0.022, 0.05, 0.092, 0.106)));
      const push = ease.in(seg(t, 0.105, 0.186));
      place(q.gate, L.gate[0], L.gate[1] + push * 60, `scale(${r3(1 + 4.2 * push)})`);
    }

    // 窗口
    const ws = (q.ws = keyframes(t, q.winKF));
    const wOn = seg(t, 0.15, 0.178) * (1 - seg(t, 0.948, 0.975));
    show(q.win, wOn);
    if (wOn > 0) place(q.win, ws[0], ws[1], `scale(${r3(ws[2])})`);

    // 第 2 章：各个邮箱的信依次落进全部收件箱（新信从顶上插进来，旧的往下挤）
    let c = 0;
    for (const a of ARR) c += ease.out(seg(t, a, a + 0.011));
    q.rows.forEach((row, j) => {
      const v = clamp(c - (N - 1 - j));
      st(row, "opacity", r3(v));
      st(row, "transform", `translateY(${r1((j - N + c) * RH)}px)`);
    });
    const n = Math.round(c);
    txt(q.unread, n);
    txt(q.nAll, n);
    for (const ac of q.accts) {
      let k = 0, flash = 0;
      MAILS.forEach((m, j) => {
        if (m[2] !== ac.a) return;
        const a = arrival(j);
        if (t >= a + 0.006) k++;
        flash = Math.max(flash, fade(t, a, a + 0.003, a + 0.01, a + 0.02));
      });
      txt(ac.n, k);
      st(ac.fl, "opacity", r3(flash));
    }
    st(q.sel, "opacity", r3(seg(t, 0.318, 0.33)));
    st(q.sel, "transform", `translateY(${r1(keyframes(t, [[0.6, 0], [0.615, 3 * RH], [0.7, 3 * RH], [0.715, 0]]))}px)`);

    // 阅读区：空 → GitHub 验证码信 → Agent 在读的信 → 回到验证码信
    st(q.r0, "opacity", r3(1 - seg(t, 0.305, 0.318)));
    st(q.r1, "opacity", r3(Math.max(fade(t, 0.305, 0.318, 0.605, 0.618), seg(t, 0.7, 0.715))));
    st(q.r2, "opacity", r3(fade(t, 0.605, 0.618, 0.7, 0.715)));

    // 第 3 章：验证码高亮 → 按「复制」→ 弹提示
    st(q.hl, "opacity", r3(fade(t, 0.322, 0.332, 0.372, 0.384)));
    st(q.hl, "transform", `scale(${r3(1 + 0.3 * (1 - ease.out(seg(t, 0.322, 0.342))))})`);
    st(q.chip, "transform", `scale(${r3(1 - 0.1 * bump(t, 0.357, 0.005))})`);
    const to = fade(t, 0.359, 0.366, 0.404, 0.414);
    st(q.toast, "opacity", r3(to));
    st(q.toast, "transform", `translate(-50%,${r1((1 - to) * 16)}px)`);

    // 身份验证器：倒计时走完，提前露出下一个码，然后数字滚动换码
    const tOn = fade(t, 0.378, 0.395, 0.452, 0.468);
    show(q.totp, tOn);
    if (tOn > 0) {
      place(q.totp, L.totp[0] + (1 - tOn) * L.totpFrom[0], L.totp[1] + (1 - tOn) * L.totpFrom[1]);
      q.strips.forEach((s, d) => st(s, "transform", `translateY(${r1(-50 * ease.io(seg(t, 0.416 + d * 0.0015, 0.424 + d * 0.0015)))}%)`));
      const sec = t < 0.418 ? 13 - Math.floor(seg(t, 0.378, 0.418) * 12.99) : 30 - Math.floor(seg(t, 0.418, 0.468) * 5);
      txt(q.tSec, sec);
      st(q.tRing, "strokeDashoffset", String(r3(1 - sec / 30)));
      st(q.tNext, "opacity", r3(fade(t, 0.396, 0.403, 0.418, 0.425)));
    }

    // 第 4 章：Agent 走到小门前敲门 → 审批 → 小门开 → 读信 → 草稿放在门口
    const hOn = fade(t, 0.455, 0.482, 0.7, 0.725);
    show(q.house, hOn);
    show(q.floor, hOn);
    if (hOn > 0) {
      place(q.house, L.house[0], L.house[1] + (1 - hOn) * 30);
      place(q.floor, L.house[0] + (q.port ? 80 : -40), q.floorY);
      const dOpen = ease.io(seg(t, 0.596, 0.614)) * (1 - ease.io(seg(t, 0.69, 0.7)));
      st(q.hDoor, "transform", `perspective(260px) rotateY(${r1(-105 * dOpen)}deg)`);
      st(q.hLight, "opacity", r3(dOpen));
      st(q.hSpill, "opacity", r3(dOpen * 0.9));
    }
    // Claude Code：走过来（一颠一颠）、敲两下、门开后走进去
    const a1On = seg(t, 0.465, 0.474) * (1 - seg(t, 0.624, 0.638));
    show(q.a1, a1On);
    if (a1On > 0) {
      const x = keyframes(t, [[0.465, L.enterFrom], [0.515, q.doorX]], ease.out);
      const bob = -Math.abs(Math.sin((x - q.doorX) / 24)) * 10;
      const kn = bump(t, 0.522, 0.004) + bump(t, 0.531, 0.004);
      const go = ease.in(seg(t, 0.612, 0.636));
      place(q.a1, x, q.floorY - q.a1._h / 2 + bob - go * 10, `rotate(${r1(-12 * kn)}deg) scale(${r3(1 - 0.5 * go)})`);
    }
    // Codex：排在后面，等你批
    const a2On = seg(t, 0.478, 0.49) * (1 - seg(t, 0.7, 0.72));
    show(q.a2, a2On);
    if (a2On > 0) {
      const x = keyframes(t, [[0.478, L.enterFrom + 90], [0.535, L.queue]], ease.out);
      place(q.a2, x, q.floorY - q.a2._h / 2 - Math.abs(Math.sin((x - L.queue) / 24)) * 10);
      st(q.wait, "opacity", r3(fade(t, 0.565, 0.575, 0.7, 0.72)));
    }
    const kOn = fade(t, 0.518, 0.522, 0.544, 0.55);
    show(q.knock, kOn);
    if (kOn > 0) {
      place(q.knock, q.doorX, q.doorTop + 30);
      q.rings.forEach((ring, i) => {
        const p = seg(t, 0.521 + i * 0.009, 0.538 + i * 0.009);
        st(ring, "opacity", r3(p > 0 && p < 1 ? 1 - p : 0));
        st(ring, "transform", `scale(${r3(0.5 + p)})`);
      });
      st(q.knockTxt, "opacity", r3(fade(t, 0.521, 0.526, 0.54, 0.548)));
    }
    // 小门和窗口之间的那根线（MCP）：批准后亮起，读信时光点从窗口流向小门，写完草稿再流回来
    const wOn2 = fade(t, 0.59, 0.612, 0.7, 0.72);
    show(q.wire, wOn2);
    show(q.pulse, 0);
    if (wOn2 > 0) {
      const [ax, ay] = q.port ? [L.house[0], q.floorY - q.house._h + 4] : [L.house[0] - q.house._w / 2 + 14, q.floorY - 70];
      const [bx, by] = q.port ? wpt(q, [q.win._w / 2, q.win._h]) : wpt(q, [q.win._w, 52 + 3 * RH + RH / 2]);
      const len = Math.hypot(bx - ax, by - ay), ang = Math.atan2(by - ay, bx - ax);
      st(q.wire, "transform", `translate(${r1(ax)}px,${r1(ay - 1)}px) rotate(${r3(ang)}rad) scaleX(${r3((len / 1000) * ease.out(seg(t, 0.59, 0.614)))})`);
      // 光点：两次去（读信），一次回（草稿）
      let p = -1;
      for (const [a0, a1, dir] of [[0.622, 0.638, 1], [0.636, 0.652, 1], [0.658, 0.678, -1]]) if (t >= a0 && t <= a1) p = dir > 0 ? 1 - seg(t, a0, a1) : seg(t, a0, a1);
      if (p >= 0) {
        show(q.pulse, 1);
        place(q.pulse, lerp(ax, bx, p), lerp(ay, by, p));
      }
    }
    // 审批框
    const dOn = fade(t, 0.545, 0.556, 0.596, 0.606);
    show(q.dlg, dOn);
    if (dOn > 0) {
      const [dx, dy] = L.dlg || [ws[0], ws[1]];
      place(q.dlg, dx, dy, `scale(${r3((0.94 + 0.06 * ease.back(seg(t, 0.545, 0.558)) - 0.04 * seg(t, 0.596, 0.606)) * L.dlgScale)})`);
      st(q.ok, "transform", `scale(${r3(1 - 0.08 * bump(t, 0.585, 0.005))})`);
    }
    st(q.badges[0], "opacity", r3(fade(t, 0.546, 0.556, 0.7, 0.71)));
    st(q.badges[1], "opacity", r3(seg(t, 0.686, 0.694)));
    // Agent 在读：列表行和阅读区都标出来
    const reading = fade(t, 0.62, 0.63, 0.7, 0.712);
    st(q.bot, "opacity", r3(reading));
    const sp = seg(t, 0.628, 0.66);
    st(q.scan, "opacity", r3(fade(t, 0.628, 0.632, 0.656, 0.662)));
    st(q.scan, "transform", `translateX(${r1(-100 + 200 * sp)}%)`);
    st(q.rAgent, "opacity", r3(reading));
    st(q.rScan, "opacity", r3(fade(t, 0.628, 0.632, 0.656, 0.662)));
    st(q.rScan, "transform", `translateY(${r1(sp * 100)}%)`);
    // 草稿从小门里出来，落在门口，盖上「等你发送」
    const dfOn = seg(t, 0.655, 0.662) * (1 - seg(t, 0.7, 0.722));
    show(q.draft, dfOn);
    if (dfOn > 0) {
      const df = ease.out(seg(t, 0.655, 0.684));
      const fx = lerp(q.doorX, L.draft[0], df), fy = lerp(q.floorY - 40, L.draft[1], df);
      place(q.draft, fx, fy, `rotate(${r1(-5 * df)}deg) scale(${r3((0.25 + 0.75 * df) * L.draftScale)})`);
      const sp2 = seg(t, 0.684, 0.692);
      st(q.stamp, "opacity", r3(sp2));
      st(q.stamp, "transform", `rotate(8deg) scale(${r3(1.6 - 0.6 * ease.out(sp2))})`);
    }

    // 第 5 章：钥匙串、审计日志，一键打码
    const vOn = fade(t, 0.712, 0.73, 0.783, 0.797);
    show(q.vault, vOn);
    if (vOn > 0) place(q.vault, L.vault[0] + (1 - vOn) * L.cardFrom[0], L.vault[1] + (1 - vOn) * L.cardFrom[1]);
    const aOn = fade(t, 0.722, 0.742, 0.783, 0.797);
    show(q.audit, aOn);
    if (aOn > 0) {
      place(q.audit, L.audit[0] + (1 - aOn) * L.cardFrom[0], L.audit[1] + (1 - aOn) * L.cardFrom[1]);
      q.lines.forEach((li, i) => {
        const o = seg(t, 0.746 + i * 0.0085, 0.752 + i * 0.0085);
        st(li, "opacity", r3(o));
        st(li, "transform", `translateX(${r1((1 - o) * -12)}px)`);
      });
    }
    // 打码只分三档（0 / 半糊 / 全糊），模糊滤镜每次变化都要重绘，档位少才不掉帧；镜头拉回之前先去掉
    const rd = ease.io(seg(t, 0.814, 0.827)) * (1 - seg(t, 0.842, 0.85));
    const rdStep = rd < 0.2 ? 0 : rd < 0.75 ? 0.5 : 1;
    if ((rdStep > 0) !== q.rd) { q.rd = rdStep > 0; q.box.toggleAttribute("data-rd", q.rd); }
    st(q.box, "--rd", String(rdStep));
    st(q.rdOn, "opacity", r3(rd));
    st(q.rdKnob, "transform", `translateX(${r1(rd * 12)}px)`);

    // 第 6 章：15 套配色快速轮换，最后回到黑白
    const idx = t >= 0.866 && t < 0.936 ? Math.min(14, Math.floor(seg(t, 0.866, 0.936) * 15)) : -1;
    if (idx !== q.pal || q.palDark !== DARK) applyPalette(q, idx);
    const pOn = fade(t, 0.862, 0.87, 0.94, 0.95);
    show(q.paltag, pOn);
    if (pOn > 0) place(q.paltag, L.pal[0], L.pal[1]);

    // 光标：三次点击（复制、批准、打码）
    let cur = null;
    if (t > 0.335 && t < 0.386) cur = [0.335, 0.354, 0.357, 0.386, wpt(q, q.chipPt)];
    else if (t > 0.552 && t < 0.606) cur = [0.552, 0.579, 0.585, 0.606, [(L.dlg || ws)[0] + (q.okPt[0] - q.dlg._w / 2) * L.dlgScale, (L.dlg || ws)[1] + (q.okPt[1] - q.dlg._h / 2) * L.dlgScale]];
    else if (t > 0.79 && t < 0.84) cur = [0.79, 0.81, 0.814, 0.84, wpt(q, q.rdPt)];
    show(q.cur, cur ? fade(t, cur[0], cur[0] + 0.006, cur[3] - 0.008, cur[3]) : 0);
    if (cur) {
      const m = ease.io(seg(t, cur[0], cur[1]));
      const p = bump(t, cur[2], 0.005);
      st(q.cur, "transform", `translate(${r1(cur[4][0] - 6 + (1 - m) * 170)}px,${r1(cur[4][1] - 4 + (1 - m) * 120)}px) scale(${r3(1 - 0.12 * p)})`);
      st(q.ripple, "opacity", r3(p * 0.9));
      st(q.ripple, "transform", `scale(${r3(0.4 + 0.8 * p)})`);
    }
  }

  // ---------- 章节、字幕 ----------
  const CH = [...film.querySelectorAll(".ch")].map((el, i) => ({
    el, i, start: +el.dataset.start, key: +el.dataset.key, name: el.dataset.short,
    jump: i === 0 ? 0 : +el.dataset.start + 0.012,
  }));
  const SUBS = [...film.querySelectorAll(".sub")].map((el) => ({ el, a: +el.dataset.in, b: +el.dataset.out }));
  const chAt = (t) => { let i = 0; CH.forEach((c, k) => { if (t + 1e-4 >= c.start) i = k; }); return i; };
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ---------- 减少动态效果：分镜卡片 ----------
  if (reduce) {
    film.classList.add("static");
    const frames = CH.map((c) => {
      const fig = document.createElement("div");
      fig.className = "kf";
      fig.setAttribute("aria-hidden", "true");
      fig.innerHTML = `<div class="night"></div><div class="box">${TPL}</div>`;
      c.el.prepend(fig);
      return [fig, bind(fig), c.key];
    });
    const fit = () => {
      const port = innerWidth < 640;
      const L = port ? GEO.port : GEO.land;
      for (const [fig, q, k] of frames) {
        fig.style.aspectRatio = `${L.BW} / ${L.BH}`;
        measure(q, port);
        st(q.box, "transform", `scale(${r3(fig.offsetWidth / L.BW)})`);
        render(q, k);
      }
    };
    fit();
    addEventListener("resize", fit);
    new MutationObserver(() => { DARK = isDark(); fit(); }).observe(root, { attributes: true, attributeFilter: ["data-scheme"] });
    return;
  }

  // ---------- 正常播片 ----------
  film.classList.add("live");
  const box = stage.querySelector(".box");
  box.innerHTML = TPL;
  const main = bind(stage);
  const nav = document.querySelector(".nav");
  const hint = stage.querySelector(".hint");
  const endCard = film.querySelector(".end");
  const endLogo = endCard?.querySelector(".end-logo");

  // 进度条
  const sc = document.createElement("div");
  sc.className = "scrub";
  sc.innerHTML = `
<button class="play" type="button" aria-label="${T.play}"><svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.8v12.4L18.5 12z"/></svg><svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z"/></svg></button>
<span class="tc"><b class="tc-now">00:00</b><span class="tc-dur"> / ${fmt(60)}</span><span class="tc-ch"></span></span>
<div class="track" role="slider" tabindex="0" aria-label="${T.progress}" aria-valuemin="0" aria-valuemax="60" aria-valuenow="0">
  <div class="rail"><i class="fill"></i></div>
  ${CH.map((c) => `<span class="tick" data-i="${c.i}" style="--at:${c.start}"><span>${c.name}</span></span>`).join("")}
  <i class="knob"></i>
</div>`;
  if (!RECORD) stage.append(sc);
  const playBtn = sc.querySelector(".play"), track = sc.querySelector(".track"), fill = sc.querySelector(".fill"), knob = sc.querySelector(".knob");
  const tcNow = sc.querySelector(".tc-now"), tcCh = sc.querySelector(".tc-ch"), ticks = [...sc.querySelectorAll(".tick")];

  let filmTop = 0, range = 1, trackW = 0, lastSec = -1, lastCh = -1;
  let target = 0, shown = 0, last = -1, raf = 0, playing = false, dragging = false, tween = null, prevNow = 0;
  function overlay(t) {
    for (const s of SUBS) {
      const o = fade(t, s.a, s.a + 0.006, s.b - 0.006, s.b);
      show(s.el, o);
      st(s.el, "transform", `translate(-50%,${r1((1 - o) * 10)}px)`);
    }
    const tone = t < 0.165 ? "dark" : "page";
    st(film, "--tone", tone);
    if (film.dataset.tone !== tone) film.dataset.tone = tone;
    if (nav) {
      const nt = tone === "dark" && scrollY < filmTop + range ? "dark" : "";
      if ((nav.dataset.tone || "") !== nt) nt ? (nav.dataset.tone = nt) : delete nav.dataset.tone;
    }
    if (hint) show(hint, 1 - seg(t, 0.002, 0.014));
    if (endCard) {
      const e = seg(t, 0.952, 0.978);
      show(endCard, e);
      st(endCard, "transform", `translate(-50%,calc(-50% + ${r1((1 - e) * 18)}px))`);
      endCard.classList.toggle("on", e > 0.5);
      if (endLogo) st(endLogo, "transform", `scale(${r3(1.35 - 0.35 * ease.out(e))})`);
    }
    if (RECORD) return;
    st(fill, "transform", `scaleX(${Math.round(t * 1e4) / 1e4})`);
    st(knob, "transform", `translateX(${r1(t * trackW)}px)`);
    const sec = Math.min(60, Math.floor(t * 60 + 1e-6));
    const ci = chAt(t);
    if (sec !== lastSec || ci !== lastCh) {
      tcNow.textContent = fmt(sec);
      track.setAttribute("aria-valuenow", sec);
      track.setAttribute("aria-valuetext", `${fmt(sec)} · ${CH[ci].name}`);
      lastSec = sec;
    }
    if (ci !== lastCh) {
      ticks.forEach((k, i) => k.classList.toggle("on", i === ci));
      tcCh.textContent = " · " + CH[ci].name;
      lastCh = ci;
    }
  }

  function layout() {
    const vw = innerWidth, vh = stage.offsetHeight || innerHeight;
    // 录 4:5 竖版视频时仍用横屏构图（能看到完整窗口），画面放上半部，字幕放下面
    const port = vw / vh < (RECORD ? 0.75 : 0.9);
    const tall = RECORD && !port && vh > vw;
    film.dataset.layout = port ? "portrait" : "landscape";
    film.classList.toggle("tall", tall);
    measure(main, port);
    const L = main.L;
    let top = RECORD ? L.recTop : L.top, bot = RECORD ? L.recBottom : L.bottom;
    if (tall) { top = 230; bot = vh - 230 - (vw / L.BW) * L.BH; }
    const avail = vh - top - bot;
    const s = Math.min(vw / L.BW, avail / L.BH);
    main.box.style.transform = `translate(${r1((vw - L.BW * s) / 2)}px,${r1(top + (avail - L.BH * s) / 2)}px) scale(${r3(s)})`;
    filmTop = film.offsetTop;
    range = Math.max(1, film.offsetHeight - vh);
    trackW = track.offsetWidth;
    for (const s2 of SUBS) memo.delete(s2.el);
    memo.delete(fill); memo.delete(knob);
    last = -1;
    if (!RECORD) kick();
  }

  // 录屏：舞台固定在视口里，外部逐帧调用 seek(t)
  if (RECORD) {
    layout();
    window.__film = { seek(t) { render(main, t); overlay(t); }, ready: true };
    addEventListener("resize", layout);
    return;
  }

  // 滚动 → t。显示的进度稍微追一下目标，滚轮一格一格时画面仍然是连续的
  const readT = () => clamp((scrollY - filmTop) / range);
  const scrollToT = (t) => { target = clamp(t); window.scrollTo({ top: filmTop + target * range, behavior: "instant" }); };
  function frame(now) {
    raf = 0;
    const dt = Math.min(64, now - (prevNow || now));
    prevNow = now;
    if (tween) {
      const p = clamp((now - tween.s) / tween.d);
      scrollToT(lerp(tween.a, tween.b, ease.io(p)));
      if (p >= 1) tween = null;
    } else if (playing) {
      scrollToT(target + dt / 60000);
      if (target >= 1) setPlaying(false);
    } else if (!dragging) target = readT();
    const direct = tween || playing || dragging;
    shown = direct ? target : shown + (target - shown) * (1 - Math.exp(-dt / 70));
    if (Math.abs(target - shown) < 0.00015) shown = target;
    if (shown !== last) { render(main, shown); overlay(shown); last = shown; }
    if (shown !== target || playing || tween) kick();
    else prevNow = 0;
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  function setPlaying(on) {
    playing = on;
    film.classList.toggle("playing", on);
    playBtn.setAttribute("aria-label", on ? T.pause : T.play);
    if (on) { tween = null; if (readT() >= 0.999) scrollToT(0); kick(); }
  }
  function tweenTo(t) {
    setPlaying(false);
    const a = readT();
    tween = { a, b: clamp(t), s: performance.now(), d: Math.min(1100, 380 + Math.abs(t - a) * 2600) };
    kick();
  }
  const inFilm = () => scrollY >= filmTop - 4 && scrollY <= filmTop + range + 4;

  playBtn.addEventListener("click", () => setPlaying(!playing));
  // 拖动、点击进度条；点章节名跳到那一章
  let rect = null;
  track.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    setPlaying(false);
    tween = null;
    const tick = e.target.closest(".tick");
    if (tick) { e.preventDefault(); tweenTo(CH[+tick.dataset.i].jump); return; }
    rect = track.getBoundingClientRect();
    dragging = true;
    film.classList.add("dragging");
    track.setPointerCapture(e.pointerId);
    scrollToT((e.clientX - rect.left) / rect.width);
    kick();
  });
  track.addEventListener("pointermove", (e) => { if (dragging) { scrollToT((e.clientX - rect.left) / rect.width); kick(); } });
  const endDrag = () => { if (!dragging) return; dragging = false; film.classList.remove("dragging"); };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  // 键盘：←/→ 逐章，空格下一章（Shift+空格上一章），K 播放/暂停
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !inFilm()) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const k = e.key, t = readT(), i = chAt(t);
    const onControl = e.target.closest?.("button, a, summary");
    if (k === "ArrowRight" || (k === " " && !e.shiftKey && !onControl)) {
      if (i < CH.length - 1) { e.preventDefault(); tweenTo(CH[i + 1].jump); }
      else if (k === "ArrowRight" && t < 0.999) { e.preventDefault(); tweenTo(1); }
    } else if (k === "ArrowLeft" || (k === " " && e.shiftKey && !onControl)) {
      e.preventDefault();
      tweenTo(t - CH[i].jump > 0.01 || i === 0 ? CH[i].jump : CH[i - 1].jump);
    } else if ((k === "k" || k === "K") && !onControl) {
      e.preventDefault();
      setPlaying(!playing);
    } else if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(k)) {
      setPlaying(false); tween = null;
    }
  });
  // 用户一动滚轮或手指就暂停
  const stop = () => { if (playing || tween) { setPlaying(false); tween = null; } };
  addEventListener("wheel", stop, { passive: true });
  addEventListener("touchstart", stop, { passive: true });
  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", layout);
  if (document.fonts?.ready) document.fonts.ready.then(layout);
  const rescheme = () => { DARK = isDark(); last = -1; kick(); };
  sysDark.addEventListener("change", rescheme);
  new MutationObserver(rescheme).observe(root, { attributes: true, attributeFilter: ["data-scheme"] });

  layout();
  shown = target = readT();
  render(main, shown);
  overlay(shown);
  window.__film = {
    go(t) { tween = null; setPlaying(false); scrollToT(t); shown = target; render(main, shown); overlay(shown); last = shown; },
    get t() { return shown; },
    chapters: CH.map((c) => ({ name: c.name, start: c.start, key: c.key })),
  };
})();
