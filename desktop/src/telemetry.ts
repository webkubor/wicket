// 桌面端匿名活跃设备统计的前端状态与桥接（真正落盘与发请求都在 Rust 侧 telemetry.rs）。
// 仅在 Tauri 桌面端生效；浏览器预览（pnpm dev）不发请求，可用 ?telemetry_notice=1 预览首次说明。
import { computed, reactive } from "vue";
import { inTauri } from "./api";

export interface TelemetryStatus {
  enabled: boolean;
  notice_acknowledged: boolean;
  dnt: boolean;
}

export type TelemetryInvoker = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

const state = reactive({
  loaded: false,
  enabled: true,
  noticeAcknowledged: true,
  dnt: false,
});

export const telemetryState = state;
export const showTelemetryNotice = computed(() => state.loaded && !state.noticeAcknowledged);

let customInvoker: TelemetryInvoker | null = null;
let lastPingUtcDay = "";

/** 单测用：替换 Tauri invoke。传 null 恢复默认。 */
export function setTelemetryInvoker(fn: TelemetryInvoker | null) {
  customInvoker = fn;
}

export function resetTelemetryForTest() {
  state.loaded = false;
  state.enabled = true;
  state.noticeAcknowledged = true;
  state.dnt = false;
  lastPingUtcDay = "";
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (customInvoker) return customInvoker<T>(cmd, args);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function hasBackend(): boolean {
  return customInvoker !== null || inTauri;
}

function applyStatus(s: TelemetryStatus) {
  state.enabled = s.enabled;
  state.noticeAcknowledged = s.notice_acknowledged;
  state.dnt = s.dnt;
  state.loaded = true;
}

export function utcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** 启动时读取 Rust 侧偏好与首次说明状态；已确认且处于前台时触发一次活跃检查。 */
export async function initTelemetry(isFocused: () => boolean = () => true): Promise<void> {
  if (!hasBackend()) {
    const previewNotice =
      typeof location !== "undefined" && new URLSearchParams(location.search).get("telemetry_notice") === "1";
    applyStatus({ enabled: true, notice_acknowledged: !previewNotice, dnt: false });
    return;
  }
  try {
    const s = await call<TelemetryStatus>("telemetry_status");
    applyStatus(s);
    if (s.notice_acknowledged && s.enabled && !s.dnt && isFocused()) {
      lastPingUtcDay = utcDayKey();
      void pingTelemetryActive();
    }
  } catch {
    // 读不到状态时保持静默，不弹窗打扰也不主动上报
  }
}

export async function setTelemetryEnabled(enabled: boolean): Promise<TelemetryStatus> {
  if (!hasBackend()) {
    const next: TelemetryStatus = {
      enabled: enabled && !state.dnt,
      notice_acknowledged: state.noticeAcknowledged,
      dnt: state.dnt,
    };
    applyStatus(next);
    return next;
  }
  const next = await call<TelemetryStatus>("telemetry_set_enabled", { enabled });
  applyStatus(next);
  if (next.enabled && next.notice_acknowledged && !next.dnt) {
    lastPingUtcDay = utcDayKey();
  }
  return next;
}

/** 用户看到并关掉首次说明（可直接选择关闭统计）。 */
export async function acknowledgeTelemetryNotice(enabled: boolean): Promise<TelemetryStatus> {
  if (!hasBackend()) {
    const next: TelemetryStatus = {
      enabled: enabled && !state.dnt,
      notice_acknowledged: true,
      dnt: state.dnt,
    };
    applyStatus(next);
    return next;
  }
  const next = await call<TelemetryStatus>("telemetry_acknowledge_notice", { enabled });
  applyStatus(next);
  if (next.enabled && next.notice_acknowledged && !next.dnt) {
    lastPingUtcDay = utcDayKey();
  }
  return next;
}

export async function pingTelemetryActive(): Promise<void> {
  if (!hasBackend()) return;
  try {
    await call<void>("telemetry_ping");
  } catch {
    // 上报失败静默忽略，下次重试
  }
}

/** 应用常开跨 UTC 零点后，用户再次交互时补报当天；同一 UTC 日内不重复调用。 */
export function noteUserActivity(now: Date = new Date()): void {
  if (!hasBackend()) return;
  if (!state.loaded || !state.noticeAcknowledged || !state.enabled || state.dnt) return;
  const day = utcDayKey(now);
  if (day === lastPingUtcDay) return;
  lastPingUtcDay = day;
  void pingTelemetryActive();
}
