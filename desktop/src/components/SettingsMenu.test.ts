// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import SettingsMenu from "./SettingsMenu.vue";
import { setLang } from "../i18n";
import { initTelemetry, resetTelemetryForTest, setTelemetryInvoker } from "../telemetry";

setLang("zh");

let host: HTMLElement;

beforeEach(() => {
  resetTelemetryForTest();
});

afterEach(() => {
  host?.remove();
  setTelemetryInvoker(null);
  resetTelemetryForTest();
});

async function mountMenu() {
  host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(SettingsMenu);
  app.mount(host);
  await nextTick();
  return { app, host };
}

describe("SettingsMenu", () => {
  it("toggles anonymous active device count and saves immediately", async () => {
    const setSpy = vi.fn();
    setTelemetryInvoker(async <T,>(cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "telemetry_status") return { enabled: true, notice_acknowledged: true, dnt: false } as T;
      if (cmd === "telemetry_set_enabled") {
        setSpy(args?.enabled);
        return { enabled: Boolean(args?.enabled), notice_acknowledged: true, dnt: false } as T;
      }
      return undefined as T;
    });
    await initTelemetry(() => false);

    const { app, host } = await mountMenu();
    (host.querySelector('button[aria-label="设置"]') as HTMLButtonElement).click();
    await nextTick();

    expect(host.textContent).toContain("匿名统计使用人数");
    expect(host.textContent).toContain("不保存");

    const input = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.checked).toBe(true);
    input.checked = false;
    input.dispatchEvent(new Event("change"));
    await nextTick();

    expect(setSpy).toHaveBeenCalledWith(false);
    expect(input.checked).toBe(false);
    app.unmount();
  });

  it("shows DO_NOT_TRACK=1 state and disables toggle", async () => {
    setTelemetryInvoker(async <T,>(cmd: string) => {
      if (cmd === "telemetry_status") return { enabled: false, notice_acknowledged: true, dnt: true } as T;
      return undefined as T;
    });
    await initTelemetry(() => false);

    const { app, host } = await mountMenu();
    (host.querySelector('button[aria-label="设置"]') as HTMLButtonElement).click();
    await nextTick();

    const input = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(true);
    expect(host.textContent).toContain("DO_NOT_TRACK=1");
    app.unmount();
  });
});
