// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { renderSound, soundLength, SOUND_EVENTS, SOUND_THEMES } from "./sounds";

const KEY = "wicket.sound";

async function fresh() {
  vi.resetModules();
  return import("./soundSettings");
}

// ---------- 假的 AudioContext：只记录调用，够 renderSound 走完整条路径 ----------

function param() {
  return { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
}
function node(extra: Record<string, unknown> = {}) {
  const n: Record<string, unknown> = { connect: vi.fn((to: unknown) => to), disconnect: vi.fn(), ...extra };
  return n;
}
class FakeAudioContext {
  static created = 0;
  currentTime = 0;
  sampleRate = 44100;
  state = "running";
  destination = node();
  started = 0;
  constructor() {
    FakeAudioContext.created++;
  }
  resume = vi.fn(async () => {});
  createOscillator() {
    return node({ type: "sine", frequency: param(), start: vi.fn(() => this.started++), stop: vi.fn() });
  }
  createGain() {
    return node({ gain: param() });
  }
  createBiquadFilter() {
    return node({ type: "lowpass", frequency: param(), Q: param() });
  }
  createBuffer(_ch: number, len: number) {
    const data = new Float32Array(len);
    return { getChannelData: () => data };
  }
  createBufferSource() {
    return node({ buffer: null, start: vi.fn(() => this.started++), stop: vi.fn() });
  }
}

beforeEach(() => {
  localStorage.clear();
  FakeAudioContext.created = 0;
  vi.stubGlobal("AudioContext", FakeAudioContext);
});
afterEach(() => vi.unstubAllGlobals());

describe("音效设置", () => {
  it("默认：开、钟片、音量 0.6、事件按 defaultOn", async () => {
    const { soundSettings } = await fresh();
    expect(soundSettings.enabled).toBe(true);
    expect(soundSettings.theme).toBe("chime");
    expect(soundSettings.volume).toBe(0.6);
    for (const e of SOUND_EVENTS) expect(soundSettings.events[e.key]).toBe(e.defaultOn);
    expect(soundSettings.events.tap).toBe(false);
  });

  it("改动写进 localStorage，下次启动读回", async () => {
    const a = await fresh();
    a.soundSettings.enabled = false;
    a.soundSettings.theme = "marimba";
    a.soundSettings.volume = 0.3;
    a.soundSettings.events.copy = false;
    await nextTick();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ enabled: false, theme: "marimba", volume: 0.3 });
    const b = await fresh();
    expect(b.soundSettings).toMatchObject({ enabled: false, theme: "marimba", volume: 0.3 });
    expect(b.soundSettings.events.copy).toBe(false);
    expect(b.soundSettings.events.newMail).toBe(true);
  });

  it("存坏了或字段不对就回落默认", async () => {
    localStorage.setItem(KEY, "{坏的");
    expect((await fresh()).soundSettings).toMatchObject({ enabled: true, theme: "chime", volume: 0.6 });
    localStorage.setItem(KEY, JSON.stringify({ theme: "piano", volume: 7, events: { newMail: "yes", fail: false } }));
    const { soundSettings } = await fresh();
    expect(soundSettings.theme).toBe("chime");
    expect(soundSettings.volume).toBe(1);
    expect(soundSettings.events.newMail).toBe(true);
    expect(soundSettings.events.fail).toBe(false);
  });
});

describe("play()", () => {
  it("开着就交给引擎，用当前音色和音量；共享一个 AudioContext", async () => {
    const m = await fresh();
    const r = vi.fn();
    m.setRenderer(r);
    m.soundSettings.theme = "drop";
    m.play("newMail");
    m.play("copy");
    expect(r).toHaveBeenCalledTimes(2);
    expect(r.mock.calls[0].slice(2)).toEqual(["newMail", "drop", 0.6]);
    expect(FakeAudioContext.created).toBe(1);
  });

  it("总开关关、事件关、音量 0 时都不调用引擎", async () => {
    const m = await fresh();
    const r = vi.fn();
    m.setRenderer(r);
    m.soundSettings.enabled = false;
    m.play("newMail");
    m.soundSettings.enabled = true;
    m.soundSettings.events.sent = false;
    m.play("sent");
    m.play("tap"); // 默认关
    m.soundSettings.volume = 0;
    m.play("newMail");
    expect(r).not.toHaveBeenCalled();
    expect(FakeAudioContext.created).toBe(0);
  });

  it("试听不看开关，但音量 0 仍不响", async () => {
    const m = await fresh();
    const r = vi.fn();
    m.setRenderer(r);
    m.soundSettings.enabled = false;
    m.preview("agent", "marimba");
    expect(r.mock.calls[0].slice(2)).toEqual(["agent", "marimba", 0.6]);
    m.soundSettings.volume = 0;
    m.preview("agent");
    expect(r).toHaveBeenCalledTimes(1);
  });

  it("没有 AudioContext 或引擎抛错都不往外抛", async () => {
    const m = await fresh();
    m.setRenderer(() => {
      throw new Error("boom");
    });
    expect(() => m.play("success")).not.toThrow();
    vi.stubGlobal("AudioContext", undefined);
    const n = await fresh();
    expect(() => n.play("success")).not.toThrow();
  });

  it("toggleSound 切换总开关", async () => {
    const m = await fresh();
    expect(m.toggleSound()).toBe(false);
    expect(m.soundSettings.enabled).toBe(false);
    expect(m.toggleSound()).toBe(true);
  });
});

describe("sounds.ts", () => {
  for (const e of SOUND_EVENTS) {
    for (const t of SOUND_THEMES) {
      it(`${e.key} × ${t.key} 能合成`, () => {
        const ac = new FakeAudioContext();
        expect(() => renderSound(ac as unknown as BaseAudioContext, ac.destination as unknown as AudioNode, e.key, t.key, 0.6)).not.toThrow();
        expect(ac.started).toBeGreaterThan(0);
      });
    }
    it(`${e.key} 时长合理`, () => {
      const len = soundLength(e.key);
      expect(len).toBeGreaterThan(0);
      expect(len).toBeLessThanOrEqual(1.2);
    });
  }

  it("音量 0 什么都不排", () => {
    const ac = new FakeAudioContext();
    renderSound(ac as unknown as BaseAudioContext, ac.destination as unknown as AudioNode, "newMail", "chime", 0);
    expect(ac.started).toBe(0);
  });
});
