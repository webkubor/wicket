// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GateAgent } from "../types";

const connectMock = vi.fn();
vi.mock("../api", () => ({
  gate: {
    connect: (...args: unknown[]) => connectMock(...args),
  },
}));
vi.mock("../fx/sparkle", () => ({ sparkle: vi.fn() }));

import AgentOnboardSheet from "./AgentOnboardSheet.vue";

function makeAgent(id: string, label: string): GateAgent {
  return {
    id,
    label,
    installed: true,
    connected: false,
    status: "not_connected",
    config_path: `~/.${id}/config.json`,
    agent_names: [],
    grants: [],
    pending: [],
    last_used: null,
    error: "",
  };
}

describe("AgentOnboardSheet", () => {
  let host: HTMLElement;

  beforeEach(() => {
    connectMock.mockReset().mockResolvedValue({});
    host = document.createElement("div");
    document.body.appendChild(host);
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute("open", ""); };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() { this.removeAttribute("open"); };
    }
  });

  afterEach(() => {
    host.remove();
  });

  it("一键接入多个 Agent 后切到测试提示词并支持复制", async () => {
    const onConnected = vi.fn();
    const onClose = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const app = createApp(AgentOnboardSheet, {
      agents: [makeAgent("claude-code", "Claude Code"), makeAgent("codex", "Codex")],
      onConnected,
      onClose,
    });
    app.mount(host);
    await nextTick();

    const primary = host.querySelector<HTMLButtonElement>("button.primary")!;
    expect(primary.textContent).toMatch(/一键接入全部（2）|Connect all \(2\)/);

    primary.click();
    await vi.waitFor(() => expect(connectMock).toHaveBeenCalledTimes(2));
    await nextTick();

    expect(connectMock).toHaveBeenNthCalledWith(1, "claude-code");
    expect(connectMock).toHaveBeenNthCalledWith(2, "codex");
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".prompt-box")?.textContent).toMatch(/验证码|verification codes/);

    const copyBtn = host.querySelector<HTMLButtonElement>("button.primary")!;
    expect(copyBtn.textContent).toMatch(/复制测试提示词|Copy test prompt/);
    copyBtn.click();
    await vi.waitFor(() => expect(copyBtn.textContent).toMatch(/已复制|Copied/));
    expect(writeText).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  it("只有一个 Agent 时按钮直呼其名", async () => {
    const app = createApp(AgentOnboardSheet, {
      agents: [makeAgent("cursor", "Cursor")],
    });
    app.mount(host);
    await nextTick();

    expect(host.querySelector<HTMLButtonElement>("button.primary")?.textContent).toMatch(/接入 Cursor|Connect Cursor/);
    app.unmount();
  });
});
