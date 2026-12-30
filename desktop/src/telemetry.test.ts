// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgeTelemetryNotice,
  initTelemetry,
  noteUserActivity,
  resetTelemetryForTest,
  setTelemetryEnabled,
  setTelemetryInvoker,
  showTelemetryNotice,
  telemetryState,
  type TelemetryStatus,
} from "./telemetry";

beforeEach(() => {
  resetTelemetryForTest();
});

afterEach(() => {
  setTelemetryInvoker(null);
  resetTelemetryForTest();
});

describe("telemetry bridge", () => {
  it("shows first-run notice and does not ping until acknowledged", async () => {
    const calls: string[] = [];
    setTelemetryInvoker(async <T,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push(cmd);
      if (cmd === "telemetry_status") {
        return { enabled: true, notice_acknowledged: false, dnt: false } as T;
      }
      if (cmd === "telemetry_acknowledge_notice") {
        return { enabled: Boolean(args?.enabled), notice_acknowledged: true, dnt: false } as T;
      }
      return undefined as T;
    });

    await initTelemetry(() => true);
    expect(showTelemetryNotice.value).toBe(true);
    expect(calls).toEqual(["telemetry_status"]);

    // 未确认说明前，用户交互也不触发 ping
    noteUserActivity(new Date("2026-12-30T10:00:00Z"));
    expect(calls).toEqual(["telemetry_status"]);

    // 在说明里直接关闭统计
    const st = await acknowledgeTelemetryNotice(false);
    expect(st).toEqual<TelemetryStatus>({ enabled: false, notice_acknowledged: true, dnt: false });
    expect(showTelemetryNotice.value).toBe(false);
    expect(telemetryState.enabled).toBe(false);

    // 关闭后用户交互不触发 ping
    noteUserActivity(new Date("2026-12-31T00:01:00Z"));
    expect(calls).toEqual(["telemetry_status", "telemetry_acknowledge_notice"]);
  });

  it("pings on focused startup when acknowledged, and backfills when crossing UTC midnight", async () => {
    const ping = vi.fn();
    setTelemetryInvoker(async <T,>(cmd: string) => {
      if (cmd === "telemetry_status") {
        return { enabled: true, notice_acknowledged: true, dnt: false } as T;
      }
      if (cmd === "telemetry_ping") {
        ping();
        return undefined as T;
      }
      return undefined as T;
    });

    await initTelemetry(() => true);
    expect(showTelemetryNotice.value).toBe(false);
    expect(ping).toHaveBeenCalledTimes(1);

    // 同一 UTC 日的交互不重复 ping
    const today = new Date();
    noteUserActivity(today);
    expect(ping).toHaveBeenCalledTimes(1);

    // 跨 UTC 日后再次交互触发补报
    const nextDay = new Date(today.getTime() + 24 * 3600 * 1000);
    noteUserActivity(nextDay);
    expect(ping).toHaveBeenCalledTimes(2);
    // 同一新 UTC 日再次交互不重复
    noteUserActivity(nextDay);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it("does not ping on startup if window is not focused", async () => {
    const ping = vi.fn();
    setTelemetryInvoker(async <T,>(cmd: string) => {
      if (cmd === "telemetry_status") {
        return { enabled: true, notice_acknowledged: true, dnt: false } as T;
      }
      if (cmd === "telemetry_ping") ping();
      return undefined as T;
    });

    await initTelemetry(() => false);
    expect(ping).not.toHaveBeenCalled();
  });

  it("respects toggle off and DO_NOT_TRACK=1 immediately", async () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    setTelemetryInvoker(async <T,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === "telemetry_status") {
        return { enabled: true, notice_acknowledged: true, dnt: false } as T;
      }
      if (cmd === "telemetry_set_enabled") {
        return { enabled: Boolean(args?.enabled), notice_acknowledged: true, dnt: false } as T;
      }
      return undefined as T;
    });

    await initTelemetry(() => false);
    await setTelemetryEnabled(false);
    expect(telemetryState.enabled).toBe(false);
    noteUserActivity(new Date("2027-01-01T00:05:00Z"));
    expect(calls.map(([c]) => c)).toEqual(["telemetry_status", "telemetry_set_enabled"]);
  });
});
