// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createApp, nextTick } from "vue";
import AgentLogo from "./AgentLogo.vue";

let host: HTMLElement;
afterEach(() => host?.remove());

async function mount(id: string, label?: string) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(AgentLogo, { id, label, size: 32 });
  app.mount(host);
  await nextTick();
  const logo = host.querySelector(".agent-logo") as HTMLElement;
  return { logo, img: logo.querySelector("img.glyph"), letter: logo.querySelector(".letter")?.textContent };
}

describe("AgentLogo", () => {
  it("gives DeepSeek Harness the DeepSeek logo even though its id is dsh", async () => {
    const { logo, img, letter } = await mount("dsh", "DeepSeek (dsh)");
    expect(logo.classList.contains("known")).toBe(true);
    // 小图标会被 Vite 内联成 data: URI，按内容认
    expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain("<title>DeepSeek</title>");
    expect(letter).toBeUndefined();
    expect(logo.getAttribute("aria-label")).toBe("DeepSeek (dsh)");
  });

  it("also resolves DeepSeek Harness's full name", async () => {
    for (const id of ["deepseekharness"]) {
      const { img, letter } = await mount(id);
      expect(decodeURIComponent(img?.getAttribute("src") ?? "")).toContain("<title>DeepSeek</title>");
      expect(letter).toBeUndefined();
      host.remove();
    }
  });

  it("gives ZCode its own logo", async () => {
    const { logo, img, letter } = await mount("zcode", "ZCode");
    expect(logo.classList.contains("known")).toBe(true);
    expect(img?.getAttribute("src") ?? "").toContain("agent-icons/zcode.svg");
    expect(letter).toBeUndefined();
  });

  it("still falls back to a letter for agents with no logo", async () => {
    const { logo, letter } = await mount("my-bot", "My Bot");
    expect(logo.classList.contains("known")).toBe(false);
    expect(letter).toBe("M");
  });
});
