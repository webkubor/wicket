// Wicket 音效：WebAudio 现合成、不带音频文件；设计原则见 docs/sounds.md。

export type SoundEvent = "newMail" | "sent" | "copy" | "agent" | "success" | "fail" | "tap";
export type SoundTheme = "chime" | "marimba" | "drop";

export const SOUND_EVENTS: { key: SoundEvent; zh: string; en: string; defaultOn: boolean }[] = [
  { key: "newMail", zh: "新邮件", en: "New mail", defaultOn: true },
  { key: "sent", zh: "发信成功", en: "Mail sent", defaultOn: true },
  { key: "copy", zh: "复制验证码", en: "Code copied", defaultOn: true },
  { key: "agent", zh: "Agent 申请授权", en: "Agent request", defaultOn: true },
  { key: "success", zh: "操作成功", en: "Success", defaultOn: true },
  { key: "fail", zh: "操作失败", en: "Failure", defaultOn: true },
  { key: "tap", zh: "轻点反馈", en: "Taps", defaultOn: false },
];

export const SOUND_THEMES: { key: SoundTheme; zh: string; en: string; descZh: string; descEn: string }[] = [
  { key: "chime", zh: "钟片", en: "Chime", descZh: "干净明亮，默认", descEn: "Clean and bright (default)" },
  { key: "marimba", zh: "木琴", en: "Marimba", descZh: "温暖短促，存在感低", descEn: "Warm and short, low-key" },
  { key: "drop", zh: "水滴", en: "Droplet", descZh: "圆润，带一点下滑", descEn: "Round, with a gentle glide" },
];

// 音名 → 频率（只列用得到的）
const N = {
  G4: 392.0, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, A6: 1760.0, C7: 2093.0,
} as const;

type Voice = (ac: BaseAudioContext, out: AudioNode, freq: number, at: number, dur: number, peak: number) => void;

/** 钟片：正弦 + 两个略失谐的泛音，高次泛音衰减更快 */
const chime: Voice = (ac, out, freq, at, dur, peak) => {
  for (const [mult, g] of [[1, 1], [2.01, 0.28], [3.98, 0.08]] as const) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak * g, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur / mult);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }
};

/** 木琴：基音 + 第 4 泛音（木质感的来源），起音极快、衰减很短 */
const marimba: Voice = (ac, out, freq, at, dur, peak) => {
  const d = Math.min(dur, 0.45);
  for (const [mult, g, type] of [[1, 1, "sine"], [4, 0.18, "sine"], [1, 0.25, "triangle"]] as const) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak * g, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + (mult > 1 ? d * 0.25 : d));
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + d + 0.05);
  }
};

/** 水滴：正弦从高半个八度滑到目标音，低通让它更圆 */
const drop: Voice = (ac, out, freq, at, dur, peak) => {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = Math.min(freq * 3, 9000);
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq * 1.5, at);
  osc.frequency.exponentialRampToValueAtTime(freq, at + 0.06);
  const d = Math.min(dur, 0.6);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
  osc.connect(lp).connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + d + 0.05);
};

const VOICES: Record<SoundTheme, Voice> = { chime, marimba, drop };

/** 发信专用的「嗖」：一小段噪声，带通滤波从低扫到高，叠在音符下面 */
function whoosh(ac: BaseAudioContext, out: AudioNode, at: number, dur: number, peak: number) {
  const len = Math.ceil(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(500, at);
  bp.frequency.exponentialRampToValueAtTime(5000, at + dur);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + dur * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(bp).connect(gain).connect(out);
  src.start(at);
  src.stop(at + dur + 0.02);
}

/** 每个事件的谱：[音, 起始偏移秒, 时长秒, 力度] */
type Note = [freq: number, offset: number, dur: number, vel: number];
const SCORES: Record<SoundEvent, Note[]> = {
  // 叮—咚：上行纯四度，第二声更长，像有人轻敲门
  newMail: [[N.G5, 0, 0.5, 0.8], [N.C6, 0.14, 1.0, 1]],
  // 嗖 + 快速上行琶音，收在高音
  sent: [[N.C6, 0.1, 0.25, 0.55], [N.E6, 0.16, 0.25, 0.6], [N.G6, 0.22, 0.6, 0.8]],
  // 单声高音短点：拿到了
  copy: [[N.A6, 0, 0.12, 0.6], [N.E6, 0.05, 0.18, 0.35]],
  // 三声、最后一声停在五度上不解决，提示「有事要你决定」
  agent: [[N.E5, 0, 0.35, 0.8], [N.A5, 0.12, 0.35, 0.8], [N.E6, 0.24, 0.8, 0.9]],
  // 沿用原有反馈音：C6 → G6 上行
  success: [[N.C6, 0, 0.5, 1], [N.G6, 0.11, 0.9, 0.9]],
  // C5 → G4 下行，偏低偏短
  fail: [[N.C5, 0, 0.35, 0.75], [N.G4, 0.13, 0.5, 0.65]],
  tap: [[N.A6, 0, 0.08, 0.35]],
};

const BASE_PEAK = 0.16;

/**
 * 在给定的 AudioContext 上演奏一个事件。volume 0~1。
 * 单独导出便于试听页和测试复用（测试可传 OfflineAudioContext）。
 */
export function renderSound(ac: BaseAudioContext, out: AudioNode, event: SoundEvent, theme: SoundTheme, volume: number, at = ac.currentTime + 0.01) {
  const v = Math.max(0, Math.min(1, volume));
  if (v === 0) return;
  const voice = VOICES[theme];
  const peak = BASE_PEAK * v;
  if (event === "sent") whoosh(ac, out, at, 0.22, peak * 0.5);
  for (const [f, off, dur, vel] of SCORES[event]) voice(ac, out, f, at + off, dur, peak * vel);
}

/** 整个事件持续多久（秒），测试和试听页用 */
export function soundLength(event: SoundEvent): number {
  return Math.max(...SCORES[event].map(([, off, dur]) => off + dur));
}
