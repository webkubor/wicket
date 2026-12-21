// 音效设置与播放：开关、音色、音量、每个事件的开关存本机 localStorage；播放共享一个 AudioContext。
// 音符和音色在 sounds.ts，什么时候响见 docs/sounds.md。
import { reactive, watch } from "vue";
import { renderSound, SOUND_EVENTS, SOUND_THEMES, type SoundEvent, type SoundTheme } from "./sounds";

const KEY = "wicket.sound";
export const DEFAULT_VOLUME = 0.6;

export interface SoundSettings {
  enabled: boolean;
  theme: SoundTheme;
  /** 0~1 */
  volume: number;
  events: Record<SoundEvent, boolean>;
}

const defaultEvents = (): Record<SoundEvent, boolean> =>
  Object.fromEntries(SOUND_EVENTS.map((e) => [e.key, e.defaultOn])) as Record<SoundEvent, boolean>;

export function defaultSoundSettings(): SoundSettings {
  return { enabled: true, theme: "chime", volume: DEFAULT_VOLUME, events: defaultEvents() };
}

/** 读本机设置；读不到或格式不对的字段回落默认 */
export function loadSoundSettings(): SoundSettings {
  const d = defaultSoundSettings();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (!v || typeof v !== "object") return d;
    const events = d.events;
    if (v.events && typeof v.events === "object") {
      for (const e of SOUND_EVENTS) if (typeof v.events[e.key] === "boolean") events[e.key] = v.events[e.key];
    }
    return {
      enabled: v.enabled !== false,
      theme: SOUND_THEMES.some((t) => t.key === v.theme) ? v.theme : d.theme,
      volume: typeof v.volume === "number" && Number.isFinite(v.volume) ? Math.max(0, Math.min(1, v.volume)) : d.volume,
      events,
    };
  } catch {
    return d;
  }
}

export const soundSettings = reactive<SoundSettings>(loadSoundSettings());
watch(soundSettings, (v) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // 存不下就只在本次会话生效
  }
}, { deep: true });

// ---------- 播放 ----------

type Renderer = typeof renderSound;
let render: Renderer = renderSound;
/** 测试用：换掉真正的合成 */
export function setRenderer(r: Renderer | null) {
  render = r ?? renderSound;
}

let audio: AudioContext | null = null;
function ctx(): AudioContext | null {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    return audio;
  } catch {
    return null;
  }
}

function emit(event: SoundEvent, theme: SoundTheme, volume: number) {
  if (volume <= 0) return;
  const ac = ctx();
  if (!ac) return;
  try {
    render(ac, ac.destination, event, theme, volume);
  } catch {
    // 声音只是锦上添花，出错不打扰
  }
}

/** 按设置播一个事件：总开关关、这个事件关、音量为 0 都不响 */
export function play(event: SoundEvent) {
  if (!soundSettings.enabled || !soundSettings.events[event]) return;
  emit(event, soundSettings.theme, soundSettings.volume);
}

/** 设置面板里试听：不看开关，用当前（或指定的）音色和音量 */
export function preview(event: SoundEvent, theme: SoundTheme = soundSettings.theme) {
  emit(event, theme, soundSettings.volume);
}

export function toggleSound(): boolean {
  soundSettings.enabled = !soundSettings.enabled;
  return soundSettings.enabled;
}
