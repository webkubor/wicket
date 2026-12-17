<script setup lang="ts">
import { computed, ref } from "vue";
import { digest } from "../../api";
import { useOps } from "../../gateOps";
import type { DigestChannel, DigestChannelType } from "../../types";
import GlassCheckbox from "../GlassCheckbox.vue";
import GlassSegmented from "../GlassSegmented.vue";
import Icon from "../Icon.vue";
import ChannelLogo from "./ChannelLogo.vue";
import { L } from "../../i18n";

// 推送渠道：飞书 / 企业微信群机器人。地址和密钥只在添加时经 stdin 交给 wicket，之后界面拿不回来，也不显示。
const props = defineProps<{ channels: DigestChannel[] }>();
const emit = defineEmits<{ changed: [message?: string] }>();

const { of, run, dismiss } = useOps();

const CHANNEL_LABEL = (): Record<DigestChannelType, string> => ({ feishu: L("飞书", "Feishu/Lark"), wecom: L("企业微信", "WeCom") });

function toggle(ch: DigestChannel, on: boolean) {
  run(ch.id, on ? L("启用中…", "Turning on…") : L("停用中…", "Turning off…"), () => digest.channelUpdate(ch.id, { enabled: on }), () => emit("changed"));
}
function test(ch: DigestChannel) {
  run(ch.id, L("发送中…", "Sending…"), async () => {
    await digest.channelTest(ch.id);
  }, () => emit("changed", L(`已向「${ch.name}」发了一条测试消息，去群里看看`, `Sent a test message to "${ch.name}". Check the group`)));
}
const removing = ref("");
function remove(ch: DigestChannel) {
  if (removing.value !== ch.id) {
    removing.value = ch.id;
    return;
  }
  run(ch.id, L("删除中…", "Deleting…"), () => digest.channelRemove(ch.id), () => {
    removing.value = "";
    emit("changed", L(`已删除「${ch.name}」`, `Deleted "${ch.name}"`));
  });
}

// ---------- 添加 ----------
const adding = ref(false);
const type = ref<DigestChannelType>("feishu");
const name = ref("");
const url = ref("");
const secret = ref("");
const reveal = ref(false);
const busy = ref(false);
const addError = ref("");
const touched = ref(false);

const PREFIX: Record<DigestChannelType, RegExp> = {
  feishu: /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/\S+$/,
  wecom: /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=\S+$/,
};
const urlProblem = computed(() => {
  const u = url.value.trim();
  if (!u) return "";
  if (PREFIX[type.value].test(u)) return "";
  return type.value === "feishu"
    ? L("飞书机器人地址以 https://open.feishu.cn/open-apis/bot/v2/hook/ 开头", "Feishu/Lark bot URLs start with https://open.feishu.cn/open-apis/bot/v2/hook/")
    : L("企业微信机器人地址以 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key= 开头", "WeCom bot URLs start with https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=");
});
const canAdd = computed(() => !!name.value.trim() && !!url.value.trim() && !urlProblem.value && !busy.value);

function openAdd() {
  adding.value = true;
  addError.value = "";
  name.value = "";
  url.value = "";
  secret.value = "";
  touched.value = false;
}
function cancelAdd() {
  adding.value = false;
  url.value = "";
  secret.value = "";
}
async function submit() {
  touched.value = true;
  if (!canAdd.value) return;
  busy.value = true;
  addError.value = "";
  try {
    const r = await digest.channelAdd(type.value, name.value.trim(), url.value.trim(), type.value === "feishu" ? secret.value : undefined);
    url.value = "";
    secret.value = "";
    adding.value = false;
    emit("changed", L(`已添加「${r.channel.name}」，点「测试」确认群里能收到`, `Added "${r.channel.name}". Click Test to check the group receives it`));
  } catch (e) {
    addError.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}

const TYPES = computed(() => [
  { value: "feishu" as const, label: L("飞书", "Feishu/Lark") },
  { value: "wecom" as const, label: L("企业微信", "WeCom") },
]);
const showForm = computed(() => adding.value || !props.channels.length);
</script>

<template>
  <div class="channels">
    <ul v-if="channels.length" class="list">
      <li v-for="ch in channels" :key="ch.id" class="ch" :class="{ off: !ch.enabled }">
        <ChannelLogo :type="ch.type" />
        <div class="main">
          <div class="name">{{ ch.name }}</div>
          <div class="sub">
            {{ L(`${CHANNEL_LABEL()[ch.type]}群机器人`, `${CHANNEL_LABEL()[ch.type]} group bot`) }}<template v-if="ch.signed"> · {{ L("已开签名校验", "Signature check on") }}</template>
          </div>
        </div>
        <GlassCheckbox
          :model-value="ch.enabled" :disabled="!!of(ch.id).busy"
          @update:model-value="(v) => toggle(ch, v as boolean)"
        >{{ L("启用", "On") }}</GlassCheckbox>
        <template v-if="removing === ch.id">
          <button class="btn" :disabled="!!of(ch.id).busy" @click="removing = ''">{{ L("取消", "Cancel") }}</button>
          <button class="btn danger" :disabled="!!of(ch.id).busy" @click="remove(ch)">{{ of(ch.id).busy || L("确认删除", "Confirm delete") }}</button>
        </template>
        <template v-else>
          <button class="btn" :disabled="!!of(ch.id).busy || !ch.enabled" :title="ch.enabled ? L('往群里发一条测试消息', 'Send a test message to the group') : L('先启用再测试', 'Turn it on to test')" @click="test(ch)">
            {{ of(ch.id).busy || L("测试", "Test") }}
          </button>
          <button class="icon" :aria-label="L(`删除 ${ch.name}`, `Delete ${ch.name}`)" :data-tip="L('删除', 'Delete')" data-tip-end :disabled="!!of(ch.id).busy" @click="remove(ch)">
            <Icon name="trash" :size="14" />
          </button>
        </template>
        <div v-report v-if="of(ch.id).error" class="op-err row-err">
          <span class="selectable">{{ of(ch.id).error }}</span>
          <button class="btn plain" @click="dismiss(ch.id)">{{ L("关闭", "Dismiss") }}</button>
        </div>
      </li>
    </ul>

    <form v-if="showForm" class="add" @submit.prevent="submit">
      <div class="add-head">
        <span class="add-title">{{ channels.length ? L("添加渠道", "Add channel") : L("还没有推送渠道，先加一个群机器人", "No push channels yet. Add a group bot first") }}</span>
        <GlassSegmented v-model="type" :options="TYPES" :aria-label="L('渠道类型', 'Channel type')" :disabled="busy" />
      </div>

      <ol class="guide">
        <template v-if="type === 'feishu'">
          <li>{{ L("在飞书打开要接收日报的群，点右上角「…」→「设置」→「群机器人」", "In Feishu/Lark, open the group that should get the digest, then click “…” at the top right → Settings → Bots") }}</li>
          <li>{{ L("「添加机器人」→「自定义机器人」，起个名字后复制 webhook 地址", "Add Bot → Custom Bot, give it a name, then copy the webhook URL") }}</li>
          <li>{{ L("想更安全可以勾选「签名校验」，把密钥一起填在下面", "For extra safety, turn on Signature verification and enter the secret below too") }}</li>
        </template>
        <template v-else>
          <li>{{ L("在企业微信打开要接收日报的群，点右上角「…」", "In WeCom, open the group that should get the digest and click “…” at the top right") }}</li>
          <li>{{ L("选「消息推送」（旧版叫「群机器人」）→「添加」，起个名字", "Choose Message Push (Group Bot in older versions) → Add, and give it a name") }}</li>
          <li>{{ L("复制机器人的 webhook 地址，填在下面", "Copy the bot's webhook URL and paste it below") }}</li>
        </template>
      </ol>

      <label class="row">
        <span class="lbl">{{ L("名称", "Name") }}</span>
        <input v-model="name" class="field" type="text" :placeholder="L('比如：日报群', 'e.g. Digest group')" maxlength="40" :disabled="busy" />
      </label>
      <label class="row">
        <span class="lbl">{{ L("Webhook 地址", "Webhook URL") }}</span>
        <span class="secret">
          <input
            v-model="url" class="field" :type="reveal ? 'text' : 'password'" autocomplete="off" spellcheck="false"
            :placeholder="type === 'feishu' ? 'https://open.feishu.cn/open-apis/bot/v2/hook/…' : 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…'"
            :disabled="busy" :aria-invalid="!!urlProblem" @blur="touched = true"
          />
          <button
            type="button" class="icon eye" :aria-label="reveal ? L('隐藏地址', 'Hide URL') : L('显示地址', 'Show URL')" :aria-pressed="reveal"
            :data-tip="reveal ? L('隐藏', 'Hide') : L('显示', 'Show')" data-tip-end @click="reveal = !reveal"
          >
            <Icon :name="reveal ? 'eyeOff' : 'eye'" :size="14" />
          </button>
        </span>
      </label>
      <p v-if="touched && urlProblem" class="field-err">{{ urlProblem }}</p>
      <label v-if="type === 'feishu'" class="row">
        <span class="lbl">{{ L("签名密钥", "Signing secret") }}<span class="opt">{{ L("（没开签名校验就不填）", " (leave empty if signature check is off)") }}</span></span>
        <input v-model="secret" class="field" type="password" autocomplete="off" spellcheck="false" :disabled="busy" />
      </label>
      <p class="hint">{{ L("地址和密钥存在本机钥匙串，添加后不会再显示。", "The URL and secret are stored in this Mac's Keychain and won't be shown again after adding.") }}</p>
      <div v-report v-if="addError" class="op-err"><span class="selectable">{{ addError }}</span></div>
      <footer>
        <span class="spacer" />
        <button v-if="channels.length" type="button" class="btn" :disabled="busy" @click="cancelAdd">{{ L("取消", "Cancel") }}</button>
        <button type="submit" class="btn primary" :disabled="!canAdd">{{ busy ? L("添加中…", "Adding…") : L("添加", "Add") }}</button>
      </footer>
    </form>
    <button v-else class="add-btn" @click="openAdd"><Icon name="plus" :size="14" />{{ L("添加渠道", "Add channel") }}</button>
  </div>
</template>

<style scoped>
.list { list-style: none; margin: 0; padding: 0; }
.ch { display: flex; align-items: center; flex-wrap: wrap; gap: 0 12px; padding: 10px 0; }
.row-err { flex-basis: 100%; margin: 8px 0 0 44px; }
.ch + .ch { border-top: 1px solid var(--hairline); }
.ch.off .main, .ch.off :deep(.clogo) { opacity: 0.55; }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { color: var(--text-2); font-size: 12px; }
.add-btn {
  margin-top: 8px; width: 100%; height: 32px; display: flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px dashed var(--border-strong); border-radius: var(--radius); background: transparent;
  color: var(--text-2); cursor: pointer; font-weight: 500;
}
.add-btn:hover { background: var(--bg-hover); color: var(--text); border-style: solid; }
.add { display: flex; flex-direction: column; gap: 10px; }
.list + .add { margin-top: 8px; padding-top: 14px; border-top: 1px solid var(--hairline); }
.add-head { display: flex; align-items: center; gap: 12px; justify-content: space-between; flex-wrap: wrap; }
.add-title { font-weight: 600; }
.add-head :deep(.gseg) { width: 200px; min-width: max-content; }
.guide {
  margin: 0; padding: 10px 12px 10px 30px; border-radius: var(--r-s); font-size: 12px; line-height: 1.7; color: var(--text-2);
  background: color-mix(in oklab, var(--bg) 60%, transparent); box-shadow: inset 0 0 0 0.5px var(--hairline);
}
.row { display: flex; flex-direction: column; gap: 4px; }
.lbl { font-size: 12px; font-weight: 600; color: var(--text-2); }
.opt { font-weight: 400; color: var(--text-3); }
.secret { position: relative; display: block; }
.secret .field { padding-right: 34px; }
.eye { position: absolute; right: 2px; top: 50%; translate: 0 -50%; width: 26px; height: 26px; }
.field-err { margin: -4px 0 0; color: var(--error); font-size: 12px; }
.hint { margin: 0; color: var(--text-3); font-size: 12px; }
footer { display: flex; align-items: center; gap: 8px; }
.spacer { flex: 1; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px; margin-top: 4px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.op-err span { flex: 1; }
</style>
