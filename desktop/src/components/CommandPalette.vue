<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { gate, totp, type TestAddress } from "../api";
import { PALETTE_GROUPS, VARIANT_LABELS, FAMILY_LABELS, FAMILY_LABELS_EN, swatch, type PaletteId } from "../palettes";
import { variantName, variantPoem } from "../paletteLabels";
import { setTheme, theme, type Scheme } from "../theme";
import { notifySettings } from "../newMail";
import { play, soundSettings, toggleSound } from "../soundSettings";
import { setTelemetryEnabled, telemetryState } from "../telemetry";
import { isAgently, isLark, isTotpError, type Account, type Alias, type GateAgents, type MessageSummary, type TotpItem, type View } from "../types";
import { aliasName, copyText, msgKey, parseSender, providerLabel } from "../util";
import Icon, { type IconName } from "./Icon.vue";
import { hasAddr, redacted, toggleRedact } from "../redact";
import { KEYS } from "../shortcuts";
import { isEn, L, toggleLang } from "../i18n";
import { communityLinks, openCommunity } from "../community";
import { sidebar, toggleSidebar } from "../sidebarLayout";
import { listCollapsed, toggleList } from "../listLayout";

// ⌘K 命令面板：搜邮件、跳视图、找动态码（回车复制）、换色板和深浅色、接入 Agent、写信。
// 模糊匹配（按字符顺序命中，连续和词首命中加分），键盘全程可用；最近用过的排在最前（存本机，最多 6 条）。
const props = defineProps<{ accounts: Account[]; items: MessageSummary[]; agents: GateAgents | null; aliases: Alias[]; testAddresses: TestAddress[] }>();
const emit = defineEmits<{
  close: []; view: [View]; open: [MessageSummary]; search: [query: string]; compose: []; toast: [text: string];
  agentsChanged: [message: string]; manageAliases: []; agentMail: []; larkMail: []; testMail: []; toggleNotify: []; testNotify: [];
}>();

interface Cmd {
  id: string;
  group: string;
  label: string;
  sub?: string;
  /** 额外的搜索词（英文名、拼音缩写等），不显示 */
  keys?: string;
  icon?: IconName;
  /** 打码时糊掉 label / sub（邮箱地址、动态码账号） */
  redactLabel?: boolean;
  redactSub?: boolean;
  /** 右侧显示的快捷键 */
  kbd?: string;
  glyph?: string;
  swatch?: string[];
  run: () => void | Promise<void>;
}

const RECENT_KEY = "wicket.cmdk.recent";
/** 色板中文名的拼音，方便直接敲拼音找 */
const PINYIN: Record<string, string> = {
  mist: "dailan", cinnabar: "zhusha", petal: "taoyao", ripple: "tianqing", sage: "zhuqing", stone: "zheshi", lapis: "qingjin",
  amber: "hupo", aurora: "luoxia", lavender: "qinglian", mint: "caose", tangerine: "chenghuang", silverrose: "yinhong",
  dawn: "fenxia", osmanthus: "qinghuang",
};
const recent = ref<string[]>(JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"));

const query = ref("");
const active = ref(0);
const input = ref<HTMLInputElement>();
const dialog = ref<HTMLDialogElement>();
const listEl = ref<HTMLElement>();
const totpItems = ref<TotpItem[]>([]);

const darkNow = () =>
  theme.value.scheme === "dark" || (theme.value.scheme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);

/** 分组名：渲染时取，随语言切换；results 里按它判断组，所以两处要用同一份 */
const G = () => ({
  go: L("前往", "Go to"), action: L("动作", "Actions"), mail: L("邮件", "Mail"), totp: L("动态码", "Authenticator codes"),
  look: L("外观", "Appearance"), recent: L("最近使用", "Recent"), search: L("搜索", "Search"),
});

const commands = computed<Cmd[]>(() => {
  const out: Cmd[] = [];
  const g0 = G();
  const go = (v: View) => () => emit("view", v);
  out.push(
    { id: "view:all", group: g0.go, label: L("全部收件箱", "All inboxes"), keys: "inbox all quanbushoujianxiang", icon: "inbox", run: go({ kind: "all" }) },
    { id: "view:replies", group: g0.go, label: L("已发送", "Sent"), keys: "replies sent 我的回信 wodehuixin huifu yifasong", icon: "send", run: go({ kind: "replies" }) },
    { id: "view:favorites", group: g0.go, label: L("收藏", "Favorites"), keys: "star shoucang", icon: "star", run: go({ kind: "library", tab: "favorites" }) },
    { id: "view:files", group: g0.go, label: L("附件", "Attachments"), keys: "files downloads fujian", icon: "clip", run: go({ kind: "library", tab: "files" }) },
    { id: "view:codes", group: g0.go, label: L("验证码", "Codes"), keys: "codes yanzhengma", icon: "key", run: go({ kind: "codes" }) },
    { id: "view:totp", group: g0.go, label: L("身份验证器", "Authenticator"), keys: "totp 2fa authenticator shenfenyanzhengqi dongtaima", icon: "authenticator", run: go({ kind: "totp" }) },
    { id: "view:gate", group: g0.go, label: L("Agent 授权", "Agent access"), keys: "agent gate shouquan", icon: "shield", run: go({ kind: "gate" }) },
    { id: "view:digest", group: g0.go, label: L("邮件日报", "Mail digest"), keys: "digest daily report push feishu wecom youjianribao tuisong", icon: "digest", kbd: KEYS.digest, run: go({ kind: "digest" }) },
    { id: "view:contacts", group: g0.go, label: L("通讯录", "Contacts"), keys: "contacts address book people phone wechat tongxunlu lianxiren shouji weixin", icon: "at", run: go({ kind: "contacts" }) },
  );
  for (const a of props.accounts) {
    out.push({ id: `account:${a.key}`, group: g0.go, label: a.display_email ?? a.email, redactLabel: true, sub: providerLabel(a.provider), icon: "at", run: go({ kind: "account", account: a.key }) });
  }
  for (const x of props.aliases) {
    const acc = props.accounts.find((a) => a.email === x.target || a.key === x.target);
    if (!acc || x.enabled === false) continue;
    out.push({
      id: `alias:${x.address}`, group: g0.go, label: L(`转发地址：${aliasName(x)}`, `Forwarding address: ${aliasName(x)}`), redactLabel: !x.label, sub: x.address, redactSub: true,
      keys: `${x.address} alias zhuanfadizhi`, icon: "route", run: go({ kind: "alias", address: x.address, account: acc.key }),
    });
  }
  for (const t of props.testAddresses) {
    out.push({
      id: `testmail:${t.address}`, group: g0.go, label: t.address, redactLabel: true, sub: `${t.provider_name} · ${L("临时邮箱", "Test inbox")}`,
      keys: `${t.address} testmail linshi`, icon: "flask", run: go({ kind: "testmail", address: t.address }),
    });
  }
  out.push({
    id: "aliases", group: g0.action, label: L("转发地址…", "Forwarding addresses…"), sub: L("连接 Cloudflare、同步、起显示名", "Connect Cloudflare, sync, set display names"), keys: "alias cloudflare email routing zhuanfadizhi zfdz", icon: "route",
    run: () => emit("manageAliases"),
  });
  out.push({
    id: "notify-test", group: g0.action,
    label: L("测试通知", "Test notifications"),
    sub: L("检查系统权限并发送一条测试通知", "Check permission and send a test notification"),
    keys: "test notify tongzhi ceshi", icon: "bell", run: () => emit("testNotify"),
  });
  out.push({
    id: "notify", group: g0.action,
    label: notifySettings.enabled ? L("关闭新邮件通知", "Turn off new-mail notifications") : L("打开新邮件通知", "Turn on new-mail notifications"),
    sub: L("前台显示应用内提醒，后台发送系统通知，验证码会显示在通知里", "When the app is in the background, new mail shows as a system notification, with codes right in it"),
    keys: "notify notification tongzhi tixing xin youjian new mail", icon: "bell",
    run: () => emit("toggleNotify"),
  });
  out.push({
    id: "sound", group: g0.action,
    label: soundSettings.enabled ? L("关闭音效", "Turn off sounds") : L("打开音效", "Turn on sounds"),
    sub: L("新邮件、发信、复制验证码、Agent 申请授权时的提示音；细项在工具栏「音效」里调", "Sounds for new mail, sending, copying codes and Agent requests; fine-tune under Sounds in the toolbar"),
    keys: "sound audio yinxiao shengyin tishiyin mute jingyin", icon: "sound",
    run: () => {
      const on = toggleSound();
      if (on) play("success");
      emit("toast", on ? L("已打开音效", "Sounds on") : L("已关闭音效", "Sounds off"));
    },
  });
  out.push({
    id: "telemetry", group: g0.action,
    label: telemetryState.dnt
      ? L("匿名统计使用人数（DO_NOT_TRACK 已关闭）", "Anonymous active device count (off via DO_NOT_TRACK)")
      : telemetryState.enabled
        ? L("关闭匿名统计使用人数", "Turn off anonymous active device count")
        : L("开启匿名统计使用人数", "Turn on anonymous active device count"),
    sub: L("只统计匿名活跃设备数，不含邮件、账号和设备编号", "Anonymous active devices only; no mail, accounts, or device IDs"),
    keys: "telemetry analytics privacy settings stats tongji yinsi shezhi niming renshu", icon: "settings",
    run: async () => {
      if (telemetryState.dnt) {
        emit("toast", L("已检测到 DO_NOT_TRACK=1，统计保持关闭", "DO_NOT_TRACK=1 is set; counting stays off"));
        return;
      }
      const next = await setTelemetryEnabled(!telemetryState.enabled);
      emit("toast", next.enabled ? L("已开启匿名统计使用人数", "Anonymous active device count on") : L("已关闭匿名统计使用人数", "Anonymous active device count off"));
    },
  });
  out.push({
    id: "larkmail", group: g0.action, label: L(props.accounts.some(isLark) ? "飞书 / Lark 邮箱…" : "接入飞书 / Lark 邮箱", props.accounts.some(isLark) ? "Feishu / Lark Mail…" : "Add Feishu / Lark Mail"),
    sub: L("公司用飞书（国内）或 Lark（海外）的企业邮箱", "Company mail on Feishu (China) or Lark (global)"), keys: "feishu lark fei shu qiye youxiang gongsi company mail", icon: "plus",
    run: () => emit("larkMail"),
  });
  out.push({
    id: "sidebar", group: g0.action, label: sidebar.collapsed ? L("展开侧栏", "Show sidebar") : L("收起侧栏", "Hide sidebar"),
    sub: L("快捷键 ⌃⌘S；拖侧栏右边缘可以调宽度", "Shortcut ⌃⌘S; drag the sidebar's right edge to resize"),
    keys: "sidebar cebianlan shouqi zhankai hide show collapse", icon: "sidebar",
    run: () => toggleSidebar(),
  });
  out.push({
    id: "list-pane", group: g0.action, label: listCollapsed.value ? L("展开邮件列表", "Show message list") : L("收起邮件列表", "Hide message list"),
    sub: L("快捷键 ⌃⌘L；收起后用 J / K 换信", "Shortcut ⌃⌘L; use J / K to switch messages"),
    keys: "list liebiao youjian shouqi zhankai hide show collapse focus", icon: "listPane",
    run: () => toggleList(),
  });
  out.push({
    id: "testmail", group: g0.action, label: L("测试邮箱（临时收件箱）", "Test inboxes (disposable)"),
    sub: L("测自己网站的注册和验证码登录：Catchmail、YOPmail", "Test sign-up and code login on your own site: Catchmail, YOPmail"),
    keys: "test testmail ceshi linshi youxiang catchmail yopmail disposable temp inbox yanzhengma", icon: "at",
    run: () => emit("testMail"),
  });
  if (!props.accounts.some(isAgently)) {
    out.push({
      id: "agentmail", group: g0.action, label: L("添加 Agent Mail", "Add Agent Mail"), sub: L("QQ 邮箱为 Agent 打造的专属邮箱，微信扫码登录", "QQ Mail's mailbox built for agents, sign in with WeChat"), keys: "agent mail qq agently tianjia", icon: "plus",
      run: () => emit("agentMail"),
    });
  }
  out.push({
    id: "redact", group: g0.action, label: redacted.value ? L("取消打码", "Unredact") : L("打码", "Redact"),
    sub: redacted.value ? L("账号和验证码恢复显示", "Show accounts and codes again") : L("截图分享前遮住邮箱、验证码和动态码", "Hide addresses and codes before sharing screenshots"),
    keys: "redact privacy blur mask dama quxiaodama screenshot jietu", icon: redacted.value ? "eye" : "eyeOff", kbd: KEYS.redact, run: toggleRedact,
  });
  out.push({
    id: "lang", group: g0.action, label: isEn.value ? "Switch to 中文" : "切换到 English",
    sub: isEn.value ? "界面改用中文" : "Use English for the interface",
    keys: "language lang english chinese zhongwen yingwen yuyan qiehuan", icon: "lang", run: toggleLang,
  });
  for (const l of communityLinks()) {
    out.push({
      id: `community:${l.id}`, group: g0.action, label: l.label, sub: l.sub,
      keys: `${l.id} ${l.url} ${l.id === "repo" ? "star git MIT 开源" : l.id === "site" ? "website guanwang" : l.id === "faq" ? "help" : ""}`, icon: "send",
      run: () => openCommunity(l.id),
    });
  }
  if (props.accounts.length) out.push({ id: "compose", group: g0.action, label: L("写信", "New message"), keys: "compose new mail xx", icon: "compose", run: () => emit("compose") });

  for (const m of props.items) {
    out.push({
      id: `mail:${msgKey(m)}`, group: g0.mail, label: m.subject || L("（无主题）", "(No subject)"), sub: parseSender(m.sender).name, redactSub: hasAddr(parseSender(m.sender).name),
      keys: m.sender, icon: m.read === false ? "markUnread" : "markRead", run: () => emit("open", m),
    });
  }

  for (const t of totpItems.value) {
    out.push({
      id: `totp:${t.id}`, group: g0.totp, label: L(`复制 ${t.issuer} 的动态码`, `Copy ${t.issuer} code`), sub: t.account, redactSub: !!t.account, keys: `${t.issuer} totp code`, icon: "authenticator",
      run: async () => {
        const rows = await totp.codes(t.id);
        const c = rows.find((r) => r.id === t.id);
        if (!c || isTotpError(c)) {
          emit("toast", L(`${t.issuer} 的动态码没读到`, `Couldn't read the ${t.issuer} code`) + (c && isTotpError(c) ? L(`：${c.error}`, `: ${c.error}`) : ""));
          return;
        }
        const code = Date.now() / 1000 < c.expires_at ? c.code : c.next;
        const ok = await copyText(code);
        if (ok) play("copy");
        emit("toast", ok ? L(`已复制 ${t.issuer} 的动态码`, `Copied ${t.issuer} code`) : L("没能写入剪贴板", "Couldn't copy to clipboard"));
      },
    });
  }

  const dark = darkNow();
  for (const g of PALETTE_GROUPS) {
    for (const id of g.variants as PaletteId[]) {
      const l = VARIANT_LABELS[id];
      out.push({
        id: `palette:${id}`, group: g0.look, label: L(`色板：${variantName(id)}`, `Palette: ${variantName(id)}`), sub: variantPoem(id), glyph: l.glyph, swatch: swatch(id, dark),
        keys: `${PINYIN[id] ?? ""} ${id} ${l.en} ${l.zh} theme palette seban ${FAMILY_LABELS[g.family]} ${FAMILY_LABELS_EN[g.family]}`, run: () => setTheme({ palette: id }),
      });
    }
  }
  const schemes: [Scheme, string, string][] = [
    ["auto", L("跟随系统", "System"), "auto system gensuixitong"], ["light", L("浅色", "Light"), "light qianse"], ["dark", L("深色", "Dark"), "dark shense"],
  ];
  for (const [id, label, keys] of schemes) {
    out.push({ id: `scheme:${id}`, group: g0.look, label: L(`外观：${label}`, `Appearance: ${label}`), keys: `${keys} appearance theme wg`, icon: "palette", run: () => setTheme({ scheme: id }) });
  }

  for (const a of props.agents?.agents ?? []) {
    if (a.installed && a.connected === false) {
      out.push({
        id: `agent:${a.id}`, group: "Agent", label: L(`接入 ${a.label}`, `Connect ${a.label}`), sub: L("把 wicket 写进它的 MCP 配置，重启它后生效", "Adds wicket to its MCP config; takes effect after a restart"), keys: `${a.id} agent connect jr`, icon: "shield",
        run: async () => {
          try {
            await gate.connect(a.id);
            emit("agentsChanged", L(`已接入，重启 ${a.label} 后生效`, `Connected. Restart ${a.label} to apply`));
          } catch (e) {
            emit("toast", L(`没能接入 ${a.label}：`, `Couldn't connect ${a.label}: `) + (e instanceof Error ? e.message : String(e)));
          }
        },
      });
    } else if (a.installed && a.connected) {
      out.push({ id: `agent:${a.id}`, group: "Agent", label: L(`管理 ${a.label} 的授权`, `Manage ${a.label} access`), keys: `${a.id} agent`, icon: "shield", run: go({ kind: "gate" }) });
    }
  }
  return out;
});

/** 按字符顺序模糊匹配：全中返回分数，没中返回 -1。连续命中、词首命中、越靠前分越高。 */
function score(text: string, q: string): number {
  const t = text.toLowerCase();
  let ti = 0, s = 0, run = 0;
  for (const ch of q) {
    const i = t.indexOf(ch, ti);
    if (i < 0) return -1;
    run = i === ti ? run + 1 : 0;
    s += 1 + run * 2 + (i === 0 || /[\s:：@.]/.test(t[i - 1]) ? 3 : 0) - Math.min(i - ti, 6) * 0.2;
    ti = i + 1;
  }
  return s;
}

const results = computed(() => {
  const q = query.value.trim().toLowerCase().replace(/\s+/g, "");
  const cmds = commands.value;
  const g0 = G();
  const rank = (id: string) => recent.value.indexOf(id);
  if (!q) {
    const rec = recent.value.map((id) => cmds.find((c) => c.id === id)).filter((c): c is Cmd => !!c).map((c) => ({ ...c, group: g0.recent }));
    const rest = cmds.filter((c) => !recent.value.includes(c.id) && c.group !== g0.mail && c.group !== g0.look).slice(0, 12);
    return [...rec, ...rest];
  }
  const hits = cmds
    .map((c) => {
      const best = Math.max(score(c.label, q), score(`${c.sub ?? ""} ${c.keys ?? ""}`, q) - 2);
      return { c, s: best < 0 ? -1 : best + (rank(c.id) >= 0 ? 6 - rank(c.id) : 0) };
    })
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 40)
    .map((x) => x.c);
  // 永远给一条「在全部邮件里搜」，回车直接走后端搜索
  hits.push({ id: "search", group: g0.search, label: L(`在邮件里搜索「${query.value.trim()}」`, `Search mail for "${query.value.trim()}"`), icon: "search", run: () => emit("search", query.value.trim()) });
  return hits;
});

watch(query, () => (active.value = 0));
watch(active, async () => {
  await nextTick();
  listEl.value?.querySelector(".opt.on")?.scrollIntoView({ block: "nearest" });
});

async function run(c: Cmd | undefined) {
  if (!c) return;
  if (c.id !== "search") {
    recent.value = [c.id, ...recent.value.filter((x) => x !== c.id)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value));
  }
  close();
  await c.run();
}

function onKey(e: KeyboardEvent) {
  // 中文输入法正在拼字时，回车 / 方向键是给输入法的（选字、上屏），不能当成执行命令
  if (e.isComposing || e.keyCode === 229) return;
  const n = results.value.length;
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) active.value = (active.value + 1) % n;
  else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) active.value = (active.value - 1 + n) % n;
  else if (e.key === "Enter") run(results.value[active.value]);
  else return;
  e.preventDefault();
}

function close() {
  dialog.value?.close();
  emit("close");
}

onMounted(async () => {
  dialog.value?.showModal();
  input.value?.focus();
  try {
    totpItems.value = await totp.list();
  } catch {
    /* 读不到动态码列表就不列这一组 */
  }
});

/** 结果按组画小标题：和上一条不同组时才画 */
const showGroup = (i: number) => i === 0 || results.value[i].group !== results.value[i - 1].group;
</script>

<template>
  <dialog ref="dialog" class="sheet palette" :aria-label="L('命令面板', 'Command palette')" @cancel.prevent="close" @click.self="close">
    <div class="box">
      <label class="field-row">
        <Icon name="search" :size="16" class="lens" />
        <input
          ref="input" v-model="query" type="text" :placeholder="L('搜邮件、跳转、复制动态码、换色板…', 'Search mail, jump, copy codes, change palette…')"
          role="combobox" aria-expanded="true" aria-controls="cmdk-list" :aria-activedescendant="`cmdk-${active}`"
          autocomplete="off" spellcheck="false" @keydown="onKey"
        />
        <kbd>esc</kbd>
      </label>
      <ul id="cmdk-list" ref="listEl" class="list" role="listbox" :aria-label="L('命令', 'Commands')">
        <template v-for="(c, i) in results" :key="c.id + i">
          <li v-if="showGroup(i)" class="group" role="presentation">{{ c.group }}</li>
          <li
            :id="`cmdk-${i}`" role="option" class="opt" :class="{ on: i === active }" :aria-selected="i === active"
            @mousemove="active = i" @click="run(c)"
          >
            <span v-if="c.swatch" class="sw" aria-hidden="true">
              <i :style="{ background: c.swatch[0] }" /><i :style="{ background: c.swatch[2] }" /><b>{{ c.glyph }}</b>
            </span>
            <span v-else class="ico"><Icon :name="c.icon ?? 'chevron'" :size="15" /></span>
            <span v-redact="!!c.redactLabel" class="label">{{ c.label }}</span>
            <span v-if="c.sub" class="sub"><span v-redact="!!c.redactSub">{{ c.sub }}</span></span>
            <kbd v-if="c.kbd" class="key">{{ c.kbd }}</kbd>
          </li>
        </template>
        <li v-if="!results.length" class="empty">{{ L("没有匹配的命令", "No matching commands") }}</li>
      </ul>
      <footer class="hint" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> {{ L("选择", "Select") }}</span><span><kbd>↵</kbd> {{ L("执行", "Run") }}</span><span><kbd>⌘K</kbd> {{ L("开关", "Toggle") }}</span></footer>
    </div>
  </dialog>
</template>

<style scoped>
.palette { width: min(600px, 92vw); margin-top: 14vh; overflow: hidden; border-radius: 16px; }
.palette::backdrop { background: color-mix(in srgb, var(--sheet-backdrop) 70%, transparent); }
.box { display: flex; flex-direction: column; max-height: 62vh; }
.field-row { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--hairline); color: var(--text-3); }
.field-row input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 16px; color: var(--text); }
.list { list-style: none; margin: 0; padding: 6px; overflow-y: auto; min-height: 0; }
.group { padding: 8px 10px 4px; font-size: 11px; font-weight: 600; color: var(--text-3); }
.opt {
  display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border-radius: 7px; cursor: default;
  transition: background-color var(--dur-fast) ease;
}
.opt.on { background: var(--bg-selected); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08), inset 0 0 0 0.5px color-mix(in srgb, var(--accent) 30%, transparent); }
.ico { width: 22px; display: grid; place-items: center; color: var(--accent); flex: none; }
.sw { position: relative; width: 22px; height: 22px; flex: none; border-radius: 6px; overflow: hidden; display: grid; grid-template-columns: 1fr 1fr; box-shadow: 0 0 0 1px var(--border); }
.sw b { position: absolute; inset: 0; display: grid; place-items: center; font: 600 12px/1 var(--font-display); color: var(--text-on-accent); text-shadow: 0 0 2px rgb(0 0 0 / 0.25); }
.label { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.sub { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-3); font-size: 12px; text-align: right; }
.key { flex: none; }
.empty { padding: 24px; text-align: center; color: var(--text-3); }
.hint { display: flex; gap: 16px; padding: 8px 16px; border-top: 1px solid var(--hairline); font-size: 11.5px; color: var(--text-3); }
.hint span { display: inline-flex; align-items: center; gap: 4px; }
</style>
