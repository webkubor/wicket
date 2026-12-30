<script setup lang="ts">
import type { Account, AccountError, MyReply } from "../types";
import { parseSender, relativeTime, fullTime } from "../util";
import { canOpenReply, counterReplySummary, recipientsText, replyKey, replyState, replyStateLabel, type SentFilter } from "../replies";
import type { MessageSummary } from "../types";
import Avatar from "./Avatar.vue";
import AccountErrors from "./AccountErrors.vue";
import GlassSegmented from "./GlassSegmented.vue";
import { hasAddr } from "../redact";

defineProps<{
  items: MyReply[];
  filter: SentFilter;
  accountErrors: AccountError[];
  loading: boolean;
  error: string;
  openKey: string;
  cursorKey: string;
  accountOf: (key: string) => Account | undefined;
  accountDot: (key: string) => string | undefined;
}>();
const emit = defineEmits<{
  open: [MyReply]; openReply: [MessageSummary]; gate: []; refresh: []; fixPassword: [email: string];
  "update:filter": [SentFilter];
}>();

function onClick(r: MyReply) {
  if (canOpenReply(r)) emit("open", r);
  else emit("gate"); // 只在草稿记录里：去「Agent 授权」确认或查看
}
function openCounter(r: MyReply) {
  const m = counterReplySummary(r);
  if (m) emit("openReply", m);
}
const firstRecipient = (r: MyReply) => r.to.split(",")[0]?.trim() ?? "";
</script>

<template>
  <section class="list-pane" :aria-label="L('已发送', 'Sent')">
    <div class="filter">
      <GlassSegmented
        :model-value="filter" :aria-label="L('筛选已发送', 'Filter sent mail')"
        :options="[{ value: 'all', label: L('全部', 'All') }, { value: 'replies', label: L('回信', 'Replies') }]"
        @update:model-value="(v) => emit('update:filter', v as SentFilter)"
      />
    </div>
    <AccountErrors
      v-if="accountErrors.length && !error"
      :errors="accountErrors"
      :account-of="accountOf"
      @fix-password="(email) => emit('fixPassword', email)"
      @retry="emit('refresh')"
    />
    <div class="items">
      <div v-if="loading && !items.length" class="state"><div class="spinner" />{{ L("正在读取已发送…", "Loading sent mail…") }}</div>
      <div v-else-if="error" class="state">
        <div v-report class="err">{{ error }}</div>
        <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
      </div>
      <div v-else-if="!items.length" class="state">{{ accountErrors.length ? L("有邮箱暂时读不到，处理后重试", "Some mailboxes can't be read right now. Fix them and try again.") : filter === "replies" ? L("最近没有发出的回信", "No replies sent recently") : L("最近没有发出的信", "No mail sent recently") }}</div>
      <template v-else>
        <div
          v-for="r in items"
          :key="replyKey(r)"
          :data-key="replyKey(r)"
          class="card"
          :class="{ open: replyKey(r) === openKey, cursor: replyKey(r) === cursorKey, draft: !canOpenReply(r) }"
          :title="canOpenReply(r) ? undefined : L('这封还在 Agent 授权里，点开去确认', 'This one is still in Agent access. Click to review it')"
          @click="onClick(r)"
        >
          <div class="line1">
            <Avatar
              :name="parseSender(firstRecipient(r)).name" :size="36"
              :provider="accountOf(r.account)?.provider" :account-dot="accountDot(r.account)" :account-label="r.account"
            />
            <div class="who">
              <span v-redact="hasAddr(recipientsText(r.to))" class="sender">
                <span class="to-label">{{ L("给", "To") }}</span>{{ recipientsText(r.to) }}
              </span>
              <span class="subject">{{ r.subject || L("（无主题）", "(no subject)") }}</span>
            </div>
            <time :datetime="r.date" :title="fullTime(r.date)">{{ relativeTime(r.date) }}</time>
          </div>
          <div class="line2">
            <span class="chip" :class="replyState(r)">{{ replyStateLabel(replyState(r)) }}</span>
            <button
              v-if="replyState(r) === 'replied' && r.reply?.uid" class="link"
              :title="r.reply ? fullTime(r.reply.date) : undefined"
              @click.stop="openCounter(r)"
            >{{ L(`看回信 · ${relativeTime(r.reply.date)}`, `View reply · ${relativeTime(r.reply.date)}`) }}</button>
            <span v-if="r.agent" class="chip agent" :title="L(`由 ${r.agent.name} 经 Wicket 授权代写`, `Written by ${r.agent.name} through Wicket`)">
              {{ L(`${r.agent.name} 代发`, `Sent by ${r.agent.name}`) }}
            </span>
            <span v-redact="true" class="from">{{ accountOf(r.account)?.display_email ?? r.account }}</span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.list-pane {
  grid-row: 2; grid-column: 2; min-width: 0; min-height: 0; display: flex; flex-direction: column;
  background: var(--bg-list); border-right: 1px solid var(--hairline);
}
.filter { flex: none; padding: 10px 12px 4px; }
.items { flex: 1; overflow-y: auto; min-height: 0; padding: 8px 12px 16px; display: flex; flex-direction: column; gap: 8px; }
.card {
  padding: 12px; border-radius: var(--r-l); background: var(--bg-card); --dot-ring: var(--bg-card);
  display: flex; flex-direction: column; gap: 10px; align-items: flex-start; box-shadow: inset 0 0 0 1px transparent;
}
.card:hover { box-shadow: inset 0 0 0 1px var(--border-strong); }
.card.cursor { box-shadow: inset 0 0 0 1px var(--border-strong); }
.card.open { box-shadow: inset 0 0 0 2px var(--accent); }
.card.draft { background: transparent; box-shadow: inset 0 0 0 1px var(--hairline); }
.line1 { display: flex; width: 100%; gap: 12px; align-items: flex-start; }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sender { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.to-label { font-weight: 400; color: var(--text-3); margin-right: 4px; }
time { font-size: 11.5px; color: var(--text-3); flex: none; }
.subject { color: var(--text-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.line2 { display: flex; width: 100%; gap: 6px; align-items: center; padding-left: 48px; min-width: 0; }
.chip {
  flex: none; font-size: 11px; line-height: 18px; padding: 0 7px; border-radius: 9px;
  color: var(--text-2); background: var(--bg-hover);
}
.chip.replied { color: var(--success); background: color-mix(in srgb, var(--success) 14%, transparent); }
.chip.pending { color: var(--warn); background: var(--bg-warn); }
.chip.failed { color: var(--error); background: color-mix(in srgb, var(--error) 14%, transparent); }
.chip.agent { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.link { flex: none; font-size: 11.5px; color: var(--accent); background: none; border: 0; padding: 0; cursor: pointer; }
.link:hover { text-decoration: underline; }
.from { margin-left: auto; min-width: 0; font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
