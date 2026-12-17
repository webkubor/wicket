// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createApp, nextTick } from "vue";
import type { Account, GateAgent, GateAgents, GateRequest } from "../types";
import GateApproval from "./GateApproval.vue";
import { L, setLang } from "../i18n";

setLang("zh");

let host: HTMLElement;
afterEach(() => host?.remove());

const request = (agent: string): GateRequest => ({
  id: "r_1", agent, accounts: ["a@x.com"], actions: ["read"], filter: { sender: "", subject: "" },
  hours: 1, reason: "", created: "", status: "pending", decided: null, grant_id: null,
});
const agent = (id: string, names: string[]): GateAgent => ({
  id, label: id, installed: null, connected: null, agent_names: names, config_path: null, status: "not_connected", grants: [], pending: [], last_used: null,
  error: null,
});

async function mount(agentName: string, agents?: GateAgents | null, remaining = 0) {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(GateApproval, {
    request: request(agentName), remaining, agents, accounts: [{ key: "a@x.com", email: "a@x.com", provider: "gmail" } as Account],
  });
  app.directive("report", {});
  app.directive("redact", {});
  app.config.globalProperties.L = L;
  app.mount(host);
  await nextTick();
  const logo = host.querySelector(".asker .agent-logo") as HTMLElement;
  return { host, logo, img: logo.querySelector("img.glyph"), letter: logo.querySelector(".letter")?.textContent };
}

describe("GateApproval asks with the agent's logo", () => {
  it("puts the requesting agent's logo next to its name", async () => {
    const { host, logo, img, letter } = await mount("hermes");
    expect(logo.getAttribute("aria-label")).toBe("hermes");
    expect(host.textContent).toContain("hermes 想要读邮件");
    // hermes 的图标是单色遮罩，不是图片
    expect(logo.querySelector(".glyph.mask")).not.toBeNull();
    expect(img).toBeNull();
    expect(letter).toBeUndefined();
  });

  it("finds the right logo when the request uses another name of a known agent", async () => {
    const agents: GateAgents = { agents: [agent("claude-code", ["claude-code", "cc"])], others: [] };
    const { host, img, letter } = await mount("cc", agents);
    // 小图标会被 Vite 内联成 data: URI，按内容认
    expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain("Claude Code");
    expect(letter).toBeUndefined();
    expect(host.textContent).toContain("cc 想要读邮件");
  });

  it("falls back to a letter for an agent it has never seen", async () => {
    const { letter } = await mount("my-bot", { agents: [], others: [] });
    expect(letter).toBe("M");
  });
});

describe("GateApproval all-later button", () => {
  it("hides when there is no queue", async () => {
    const { host } = await mount("hermes");
    expect(host.textContent).not.toContain("全部稍后");
  });

  it("shows when requests are waiting", async () => {
    const { host } = await mount("hermes", null, 3);
    const btn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("全部稍后"));
    expect(btn).toBeTruthy();
  });
});
