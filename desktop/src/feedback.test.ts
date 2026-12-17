// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./fx/sparkle", () => ({ sparkle: vi.fn() }));

async function fresh() {
  vi.resetModules();
  return import("./feedback");
}

beforeEach(() => {
  document.body.innerHTML = "";
  localStorage.setItem("wicket.lang", "zh"); // 断言用中文文案
});

describe("命令记录", () => {
  it("正文、标题、密钥之类的参数值不进反馈", async () => {
    const { sanitizeArgs } = await fresh();
    expect(sanitizeArgs(["send", "--to", "a@b.com", "--subject", "工资条", "--body", "很长的正文", "--json"]))
      .toEqual(["send", "--to", "a@b.com", "--subject", "[已隐去]", "--body", "[已隐去]", "--json"]);
    expect(sanitizeArgs(["digest", "channel-add", "--url"])).toEqual(["digest", "channel-add", "--url"]);
    expect(sanitizeArgs(["x".repeat(300)])[0]).toHaveLength(201);
  });

  it("只留最近 15 条，反馈命令自己不记", async () => {
    const m = await fresh();
    for (let i = 0; i < 40; i++) m.recordCommand(["list", String(i)], true, 10);
    m.recordCommand(["feedback", "add"], true, 5);
    const recent = m.recentCommands();
    expect(recent).toHaveLength(15);
    expect(recent.at(-1)?.args).toEqual(["list", "39"]);
  });
});

describe("场景与报告", () => {
  function codexCard() {
    document.body.innerHTML = `
      <header class="toolbar"><div class="titles"><h1>Agent 授权</h1></div></header>
      <ul><li class="card">
        <div class="name">Codex</div>
        <div class="sub">已安装，还没接入</div>
        <div id="err" class="sub err">读不了 ~/.codex/config.toml：TOMLDecodeError<button>重试</button></div>
      </li></ul>`;
    return document.getElementById("err")!;
  }

  it("能说出是哪个页面哪一块出的错", async () => {
    const { sceneOf, contextOf } = await fresh();
    const el = codexCard();
    expect(sceneOf(el)).toEqual({ page: "Agent 授权", dialog: "", section: "Codex", path: "Agent 授权 › Codex" });
    expect(contextOf(el)).toContain("已安装，还没接入");
  });

  it("对话框里的报错带上对话框标题", async () => {
    const { sceneOf } = await fresh();
    document.body.innerHTML = `<header class="toolbar"><h1>全部收件箱</h1></header>
      <dialog open><h2>添加邮箱</h2><form><div id="e" class="op-err">登录失败</div></form></dialog>`;
    expect(sceneOf(document.getElementById("e")!).path).toBe("全部收件箱 › 添加邮箱");
  });

  it("报告里的报错去掉按钮字，并找出对应失败的命令", async () => {
    const m = await fresh();
    m.recordCommand(["gate", "agents", "--json"], false, 120, "读不了 ~/.codex/config.toml：TOMLDecodeError");
    m.recordCommand(["list", "--json"], true, 30);
    const r = m.buildReport(codexCard(), { app: "0.8.1", os: "macOS 15.5" });
    expect(r.error).toBe("读不了 ~/.codex/config.toml：TOMLDecodeError");
    expect(r.failed_command?.args).toEqual(["gate", "agents", "--json"]);
    expect(r.commands).toHaveLength(2);
    expect(r.env).toMatchObject({ app: "0.8.1", os: "macOS 15.5" });
    expect(r.scene.path).toBe("Agent 授权 › Codex");
  });
});

describe("v-report 按钮", () => {
  type Add = (report: unknown, shot: string | null) => Promise<{ id: string; screenshot: boolean }>;
  async function mount(submit: { add: ReturnType<typeof vi.fn<Add>>; capture?: () => Promise<string | null> }) {
    const m = await fresh();
    m.setSubmitter({
      capture: submit.capture ?? (async () => "/tmp/wicket-feedback-1.png"),
      env: async () => ({ app: "0.8.1" }),
      add: submit.add,
      haptic: vi.fn(),
    });
    document.body.innerHTML = `<h1 class="title">通讯录</h1><div id="e" class="op-err">桌面端不允许调用 wicket contacts</div>`;
    const el = document.getElementById("e")!;
    m.vReport.mounted(el);
    return { m, el, btn: () => el.querySelector<HTMLButtonElement>(".report-btn")! };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("一点就提交截图和报告，变成已反馈并弹 toast，不能重复点", async () => {
    const add = vi.fn<Add>(async () => ({ id: "fb_1", screenshot: true }));
    const { m, el, btn } = await mount({ add });
    expect(btn().textContent).toContain("反馈");
    btn().click();
    expect(btn().dataset.state).toBe("busy");
    await tick(); await tick(); await tick();
    expect(add).toHaveBeenCalledTimes(1);
    const [report, shot] = add.mock.calls[0] as [{ error: string }, string];
    expect(shot).toBe("/tmp/wicket-feedback-1.png");
    expect(report.error).toBe("桌面端不允许调用 wicket contacts");
    expect(btn().dataset.state).toBe("done");
    expect(btn().disabled).toBe(true);
    expect(m.feedbackToast.value?.text).toContain("问题反馈成功");
    btn().click();
    await tick();
    expect(add).toHaveBeenCalledTimes(1);
    expect(el.classList.contains("has-report")).toBe(true);
  });

  it("只在本地留档，不调用远端反馈 API", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const add = vi.fn<Add>(async () => ({ id: "fb_local", screenshot: false }));
    const { btn } = await mount({ add });
    btn().click();
    await tick(); await tick(); await tick();
    expect(add).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("没截到图也照样提交，toast 说明没图", async () => {
    const add = vi.fn<Add>(async () => ({ id: "fb_2", screenshot: false }));
    const { m, btn } = await mount({ add, capture: async () => { throw new Error("no permission"); } });
    btn().click();
    await tick(); await tick(); await tick();
    expect(add.mock.calls[0][1]).toBeNull();
    expect(m.feedbackToast.value?.text).toContain("没截到图");
  });

  it("提交失败回到可点，toast 说原因", async () => {
    const add = vi.fn<Add>(async () => { throw new Error("目录不可写"); });
    const { m, btn } = await mount({ add });
    btn().click();
    await tick(); await tick(); await tick();
    expect(btn().dataset.state).toBe("idle");
    expect(m.feedbackToast.value?.text).toContain("目录不可写");
  });

  it("Vue 替换了文字把按钮冲掉后能挂回来；换了一条报错按钮恢复可点", async () => {
    const add = vi.fn<Add>(async () => ({ id: "fb_3", screenshot: true }));
    const { m, el, btn } = await mount({ add });
    btn().click();
    await tick(); await tick(); await tick();
    el.textContent = "另一条错误";
    expect(el.querySelector(".report-btn")).toBeNull();
    m.vReport.updated(el);
    expect(btn().dataset.state).toBe("idle");
  });
});
