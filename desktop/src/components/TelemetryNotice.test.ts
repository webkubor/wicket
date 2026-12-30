// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, nextTick } from "vue";
import TelemetryNotice from "./TelemetryNotice.vue";
import { setLang } from "../i18n";
import { resetTelemetryForTest, telemetryState } from "../telemetry";

setLang("zh");

let host: HTMLElement;

beforeEach(() => {
  resetTelemetryForTest();
  // happy-dom 的 dialog.showModal 未必实现，补一个最小桩
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  }
});

afterEach(() => {
  host?.remove();
  resetTelemetryForTest();
});

async function mountNotice() {
  host = document.createElement("div");
  document.body.appendChild(host);
  const results: boolean[] = [];
  const app = createApp(TelemetryNotice, {
    onDone: (enabled: boolean) => results.push(enabled),
  });
  app.mount(host);
  await nextTick();
  return { app, host, results };
}

describe("TelemetryNotice", () => {
  it("explains what is sent, what is not, where to disable, and allows turning off directly", async () => {
    const { app, host, results } = await mountNotice();
    expect(host.textContent).toContain("会上报什么");
    expect(host.textContent).toContain("不会上报什么");
    expect(host.textContent).toContain("在哪里关闭");
    expect(host.textContent).toContain("来源 IP，但不保存");

    const offBtn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("关闭统计")) as HTMLButtonElement;
    expect(offBtn).toBeTruthy();
    offBtn.click();
    expect(results).toEqual([false]);
    app.unmount();
  });

  it("allows acknowledging and keeping counting enabled", async () => {
    const { app, host, results } = await mountNotice();
    const okBtn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("知道了")) as HTMLButtonElement;
    okBtn.click();
    expect(results).toEqual([true]);
    app.unmount();
  });

  it("hides turn-off button when DO_NOT_TRACK=1 is active", async () => {
    telemetryState.dnt = true;
    const { app, host, results } = await mountNotice();
    expect(host.textContent).toContain("DO_NOT_TRACK=1");
    const offBtn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("关闭统计"));
    expect(offBtn).toBeUndefined();
    const okBtn = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("知道了")) as HTMLButtonElement;
    okBtn.click();
    expect(results).toEqual([false]);
    app.unmount();
  });
});
