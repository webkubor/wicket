<script setup lang="ts">
import { computed } from "vue";
import type { Account, DigestConfig, DigestPatch } from "../../types";
import GlassCheckbox from "../GlassCheckbox.vue";
import GlassSelect from "../GlassSelect.vue";
import ProviderLogo from "../ProviderLogo.vue";
import ChipInput from "./ChipInput.vue";
import { L } from "../../i18n";

// 重点规则 + 日报看哪些邮箱、看多久。每次增删一个词就存一次。
const props = defineProps<{ config: DigestConfig; accounts: Account[] }>();
const emit = defineEmits<{ patch: [p: DigestPatch] }>();

const all = computed(() => props.config.accounts.includes("*"));
const picked = computed(() => (all.value ? props.accounts.map((a) => a.key) : props.config.accounts));

function setAll(on: boolean) {
  // 取消「全部」时先默认勾上现有的全部邮箱，再让用户去掉不要的
  emit("patch", { accounts: on ? ["*"] : props.accounts.map((a) => a.key) });
}
function setPicked(keys: string[]) {
  if (!keys.length) return; // 至少留一个
  emit("patch", { accounts: keys });
}

const hourOptions = computed(() => {
  const base = [12, 24, 48, 72, 168];
  const h = props.config.window_hours;
  const all = base.includes(h) ? base : [...base, h].sort((a, b) => a - b);
  return all.map((v) => ({ value: v, label: v >= 48 && v % 24 === 0 ? L(`最近 ${v / 24} 天`, `Last ${v / 24} days`) : L(`最近 ${v} 小时`, v === 1 ? "Last hour" : `Last ${v} hours`) }));
});

const focus = (k: keyof DigestConfig["focus"], v: string[]) => emit("patch", { focus: { [k]: v } });
</script>

<template>
  <div class="focus">
    <div class="row">
      <div class="lbl">{{ L("重要发件人", "Important senders") }}<span class="opt">{{ L("发件人地址或名字包含这些就算重点", "Mail whose sender address or name contains these is a highlight") }}</span></div>
      <ChipInput
        :model-value="config.focus.vip_senders" :label="L('重要发件人', 'Important senders')" :placeholder="L('输入邮箱或名字，回车添加', 'Type an address or name, press Return')"
        @update:model-value="(v) => focus('vip_senders', v)"
      />
    </div>
    <div class="row">
      <div class="lbl">{{ L("关键词", "Keywords") }}<span class="opt">{{ L("主题里出现这些词就算重点，不分大小写", "Mail with these words in the subject is a highlight. Not case-sensitive") }}</span></div>
      <ChipInput
        :model-value="config.focus.keywords" :label="L('关键词', 'Keywords')" :placeholder="L('比如：发票、合同、截止', 'e.g. invoice, contract, deadline')"
        @update:model-value="(v) => focus('keywords', v)"
      />
    </div>
    <div class="row">
      <div class="lbl">{{ L("不进日报的发件人", "Muted senders") }}<span class="opt">{{ L("订阅、营销之类，只计数不列出", "Newsletters, marketing and such. Counted but not listed") }}</span></div>
      <ChipInput
        :model-value="config.focus.mute_senders" :label="L('不进日报的发件人', 'Muted senders')" :placeholder="L('输入邮箱或名字，回车添加', 'Type an address or name, press Return')"
        @update:model-value="(v) => focus('mute_senders', v)"
      />
    </div>

    <div class="row inline">
      <div class="lbl">{{ L("时间范围", "Time range") }}</div>
      <GlassSelect
        class="hours" :model-value="config.window_hours" :options="hourOptions" :aria-label="L('日报看最近多久的邮件', 'How far back the digest looks')"
        @update:model-value="(v: number) => emit('patch', { window_hours: v })"
      />
    </div>

    <div class="row">
      <div class="lbl">{{ L("邮箱", "Mailboxes") }}</div>
      <GlassCheckbox :model-value="all" @update:model-value="(v) => setAll(v as boolean)">{{ L("全部邮箱（以后新加的也算）", "All mailboxes (including ones added later)") }}</GlassCheckbox>
      <div v-if="!all" class="accts">
        <GlassCheckbox
          v-for="a in accounts" :key="a.key" :model-value="picked" :value="a.key"
          :disabled="picked.length === 1 && picked[0] === a.key"
          @update:model-value="(v) => setPicked(v as string[])"
        >
          <span class="acct"><ProviderLogo :provider="a.provider" :size="16" /><span v-redact>{{ a.email }}</span></span>
        </GlassCheckbox>
        <p v-if="!accounts.length" class="opt">{{ L("还没有绑定邮箱", "No mailboxes added yet") }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.focus { display: flex; flex-direction: column; gap: 14px; }
.row { display: flex; flex-direction: column; gap: 6px; }
.row.inline { flex-direction: row; align-items: center; gap: 12px; }
.lbl { font-size: 12px; font-weight: 600; color: var(--text-2); display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.opt { font-weight: 400; color: var(--text-3); font-size: 12px; margin: 0; }
.hours { width: 160px; }
.accts { display: flex; flex-direction: column; gap: 4px; padding-left: 24px; }
.acct { display: inline-flex; align-items: center; gap: 6px; }
</style>
