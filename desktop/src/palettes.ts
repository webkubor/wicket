// Bloom 色板：15 套配色，按色系分组。外观菜单、⌘K 命令面板和 src/theme.ts 都读这一份。
//
// 来源（只读搬运，色值原样，不在这里调）：
//   仓库  dsh-plugins/dsh-bloom-theme（v0.31.0，commit df5561d6e3d56247ef08f1b2686df48207cf77e3）
//   文件  src/palette.ts（PALETTE / PALETTE_GROUPS / VARIANT_LABELS）
//         src/theme-tokens.ts（surfacePalette：阅读 / 导航 / 输入的低彩度分层平面）
// 上游改色后在这里同步一次，再跑 `node scripts/check_contrast.mjs`。
//
// 双轨制（上游的硬约束，别退回单轨）：
//   accentL / accentD  可读轨：文字、按钮填充、边框，已过 WCAG AA。
//   morandi            气质轨：只用于 rgb(morandi / 0.05~0.2) 的大面积氛围、选中底色、细线，不做文字色。
// 语义色（错误、警告、成功、动态码快过期）不随色板变，在 styles.css 里按深浅色固定。

/* ---------------- 以下三段原样搬自 dsh-bloom-theme/src/palette.ts ---------------- */

export const PALETTE_GROUPS: { family: string; variants: PaletteId[] }[] = [
  { family: 'red', variants: ['cinnabar', 'dawn'] },
  { family: 'orange', variants: ['tangerine', 'aurora', 'stone', 'amber'] },
  { family: 'yellow', variants: ['osmanthus'] },
  { family: 'green', variants: ['mint', 'sage'] },
  { family: 'cyan', variants: ['ripple'] },
  { family: 'blue', variants: ['mist', 'lapis'] },
  { family: 'purple', variants: ['lavender', 'silverrose'] },
  { family: 'pink', variants: ['petal'] },
]

export const PALETTE = {
  mist: {
    accentL: 'oklch(50% 0.08 240)',  accentD: 'oklch(72% 0.12 240)',
    morandi: '146, 168, 179',
    bgL: 'oklch(96% 0.01 240)',      bgD: 'oklch(28% 0.02 240)',
    txL: 'oklch(25% 0.02 240)',      txD: 'oklch(96% 0.01 240)',
    sfL: 'oklch(94% 0.01 240)',      sfD: 'oklch(34% 0.02 240)',
    sf2L: 'oklch(91% 0.01 240)',     sf2D: 'oklch(40% 0.02 240)',
    motionL: ['oklch(50% 0.08 240)', 'oklch(50% 0.10 210)', 'oklch(50% 0.09 275)'],
    motionD: ['oklch(72% 0.12 240)', 'oklch(74% 0.13 210)', 'oklch(74% 0.11 275)'],
  },
  cinnabar: {
    accentL: 'oklch(55% 0.18 25)',   accentD: 'oklch(72% 0.12 25)',
    morandi: '215, 75, 75',
    bgL: 'oklch(97% 0.005 25)',      bgD: 'oklch(28% 0.02 25)',
    txL: 'oklch(25% 0.02 25)',       txD: 'oklch(96% 0.01 25)',
    sfL: 'oklch(95% 0.005 25)',      sfD: 'oklch(34% 0.02 25)',
    sf2L: 'oklch(92% 0.005 25)',     sf2D: 'oklch(40% 0.02 25)',
    motionL: ['oklch(55% 0.18 25)', 'oklch(55% 0.16 65)', 'oklch(55% 0.15 350)'],
    motionD: ['oklch(72% 0.12 25)', 'oklch(74% 0.14 65)', 'oklch(73% 0.13 350)'],
  },
  petal: {
    accentL: 'oklch(58% 0.22 350)',  accentD: 'oklch(75% 0.18 350)',
    morandi: '232, 133, 155',
    bgL: 'oklch(98% 0.01 350)',      bgD: 'oklch(28% 0.02 350)',
    txL: 'oklch(25% 0.02 354)',      txD: 'oklch(98% 0.01 350)',
    sfL: 'oklch(96% 0.015 350)',     sfD: 'oklch(34% 0.02 350)',
    sf2L: 'oklch(94% 0.015 350)',    sf2D: 'oklch(40% 0.02 350)',
    motionL: ['oklch(56.7% 0.22 350)', 'oklch(56.7% 0.17 310)', 'oklch(56.7% 0.17 20)'],
    motionD: ['oklch(75% 0.18 350)', 'oklch(75% 0.14 310)', 'oklch(76% 0.14 20)'],
  },
  ripple: {
    accentL: 'oklch(51% 0.12 195)',  accentD: 'oklch(75% 0.12 195)',
    morandi: '95, 168, 178',
    bgL: 'oklch(96% 0.01 195)',      bgD: 'oklch(20% 0.02 195)',
    txL: 'oklch(25% 0.02 195)',      txD: 'oklch(96% 0.01 195)',
    sfL: 'oklch(94% 0.01 195)',      sfD: 'oklch(28% 0.02 195)',
    sf2L: 'oklch(92% 0.01 195)',     sf2D: 'oklch(38% 0.02 195)',
    motionL: ['oklch(51% 0.12 195)', 'oklch(51% 0.13 225)', 'oklch(51% 0.11 165)'],
    motionD: ['oklch(75% 0.12 195)', 'oklch(76% 0.14 225)', 'oklch(77% 0.12 165)'],
  },
  /* v0.5.0 新增（源自 typora-Bloom-theme 成功变体）：
     色值由 Typora dist/*.css 的 accent/bg/surface/text 直接转 oklch，hue 对齐原版 */
  sage: {
    accentL: 'oklch(54.1% 0.111 115)',  accentD: 'oklch(71.9% 0.120 115)',
    morandi: '138, 154, 91',
    bgL: 'oklch(97% 0.011 112)',      bgD: 'oklch(20% 0.019 113)',
    txL: 'oklch(25% 0.02 116)',       txD: 'oklch(96% 0.011 118)',
    sfL: 'oklch(94.9% 0.009 113)',    sfD: 'oklch(27.9% 0.02 116)',
    sf2L: 'oklch(91.9% 0.009 113)',   sf2D: 'oklch(34% 0.03 116)',
    motionL: ['oklch(54.1% 0.111 115)', 'oklch(54.1% 0.12 83)', 'oklch(53.1% 0.10 152)'],
    motionD: ['oklch(71.9% 0.120 115)', 'oklch(71.9% 0.13 83)', 'oklch(71.9% 0.11 152)'],
  },
  stone: {
    accentL: 'oklch(49.9% 0.06 29)',   accentD: 'oklch(75% 0.12 30)',
    morandi: '180, 160, 155',
    bgL: 'oklch(95.9% 0.01 25)',      bgD: 'oklch(20.1% 0.019 30)',
    txL: 'oklch(25% 0.02 29)',        txD: 'oklch(95.9% 0.01 25)',
    sfL: 'oklch(94.1% 0.01 33)',      sfD: 'oklch(27.9% 0.02 28)',
    sf2L: 'oklch(91% 0.01 33)',       sf2D: 'oklch(33.9% 0.03 28)',
    motionL: ['oklch(49.9% 0.06 29)', 'oklch(49.9% 0.075 0)', 'oklch(49.9% 0.07 60)'],
    motionD: ['oklch(75% 0.12 30)', 'oklch(75% 0.13 0)', 'oklch(75% 0.11 62)'],
  },
  lapis: {
    accentL: 'oklch(50% 0.13 258)',   accentD: 'oklch(74% 0.10 255)',
    morandi: '47, 98, 172',
    bgL: 'oklch(97.4% 0.006 240)',    bgD: 'oklch(23.1% 0.019 249)',
    txL: 'oklch(23% 0.02 249)',       txD: 'oklch(96.1% 0.008 237)',
    sfL: 'oklch(95.6% 0.008 242)',    sfD: 'oklch(30.1% 0.022 251)',
    sf2L: 'oklch(92.4% 0.013 244)',   sf2D: 'oklch(35.9% 0.025 251)',
    motionL: ['oklch(50% 0.13 258)', 'oklch(50% 0.12 226)', 'oklch(50% 0.11 295)'],
    motionD: ['oklch(74% 0.10 255)', 'oklch(74% 0.11 225)', 'oklch(74% 0.10 292)'],
  },
  /* v0.9.0：用户反馈暗色琥珀「过暗、发闷」。
     原版 bgD 21.9% / txD hue 75（暖白），全是 56~75 暖色相、没有冷色衬底，
     整图就「红橙棕一片」。把 bg/sf 提亮一档（保持暖度），让暗色琥珀呼吸出来；
     txD 改成中性微暖，让暖白 vs 暖棕之间还有一丝冷暖差可对比。 */
  amber: {
    accentL: 'oklch(55.5% 0.12 70)',  accentD: 'oklch(78% 0.11 70)',
    morandi: '159, 100, 1',
    bgL: 'oklch(97.5% 0.008 74)',     bgD: 'oklch(26% 0.018 60)',
    txL: 'oklch(24% 0.02 74)',        txD: 'oklch(95% 0.008 70)',
    sfL: 'oklch(95.6% 0.01 82)',      sfD: 'oklch(32% 0.020 60)',
    sf2L: 'oklch(93% 0.014 78)',      sf2D: 'oklch(38% 0.022 60)',
    motionL: ['oklch(55.5% 0.12 70)', 'oklch(55.5% 0.11 38)', 'oklch(54.1% 0.12 100)'],
    motionD: ['oklch(78% 0.11 70)', 'oklch(78% 0.12 38)', 'oklch(78% 0.11 100)'],
  },
  /* v0.12.x：落霞（原「极光」，owner 2026-09-14 反馈「极光颜色不好看」）——
     青绿→蓝→紫的北极光谱整族换成**橙黄系**：明亮金橙（hue 78）为主，
     motion 三色取 78/55/35 的金→橙→珊瑚日落谱，「流线」背景随之变成晚霞。
     与琥珀的区分：琥珀是压暗的棕橙（morandi 159,100,1，C 0.11~0.12），
     落霞提亮一档、彩度更高（morandi 218,158,72，accent C 0.145），读作「金」而非「棕」。
     accent×bg 两档对比度由 ui-craft 守着，改完必须跑 npm run check。 */
  aurora: {
    accentL: 'oklch(55% 0.145 72)',   accentD: 'oklch(80% 0.13 72)',
    morandi: '218, 158, 72',
    /* v0.12.1：底色去黄（owner 2026-09-15 反馈「视觉不舒服、不高级、有点脏」）。
       原因是**背景自己带色**：bgL 彩度 0.012 @ hue 80 是全套最高，而 hue 80 正是
       芥末黄区，97.5% 亮度下大面积铺开就成了「发黄的旧纸」。同为金橙的琥珀只有
       0.008 @ hue 74，干净得多 —— 差别不在色相在彩度。
       改法：底色系彩度压到 0.004~0.006（回到近中性），色相 80→72 避开黄绿；
       暖色全部集中到 accent 与 motion 上。高级感来自「底色干净、强调克制」，
       不是把主色摊到整个背景上。 */
    bgL: 'oklch(98% 0.004 72)',       bgD: 'oklch(24.5% 0.008 70)',
    txL: 'oklch(24% 0.012 72)',       txD: 'oklch(95% 0.005 72)',
    sfL: 'oklch(96.2% 0.005 72)',     sfD: 'oklch(30.5% 0.01 70)',
    sf2L: 'oklch(93.4% 0.007 72)',    sf2D: 'oklch(36.5% 0.012 70)',
    motionL: ['oklch(55% 0.145 72)', 'oklch(56% 0.15 50)', 'oklch(56% 0.13 32)'],
    motionD: ['oklch(80% 0.13 72)', 'oklch(80% 0.14 50)', 'oklch(80% 0.12 32)'],
  },
  /* v0.12.0：薰衣草 —— 灰调紫。hue 295 卡在 mist(240) 与 petal(350) 中间，
     跟两边都拉得开；彩度压到 0.10~0.11（比 petal 的 0.22 低一半），
     紫一旦上彩度就变霓虹，莫兰迪的紫必须是"蒙了一层灰的紫"。
     motion 三色取 265/295/325，是同一束紫光偏冷偏暖的两侧。 */
  lavender: {
    accentL: 'oklch(52% 0.11 295)',   accentD: 'oklch(75% 0.11 295)',
    morandi: '164, 148, 190',
    bgL: 'oklch(97% 0.012 295)',      bgD: 'oklch(26% 0.02 295)',
    txL: 'oklch(25% 0.02 295)',       txD: 'oklch(96% 0.012 295)',
    sfL: 'oklch(95% 0.014 295)',      sfD: 'oklch(32% 0.022 295)',
    sf2L: 'oklch(92.5% 0.016 295)',   sf2D: 'oklch(38% 0.024 295)',
    motionL: ['oklch(52% 0.11 295)', 'oklch(52% 0.10 265)', 'oklch(53% 0.12 325)'],
    motionD: ['oklch(75% 0.11 295)', 'oklch(75% 0.11 265)', 'oklch(76% 0.12 325)'],
  },
  /* v0.22：草色 —— 嫩绿薄荷（owner 2026-11-03 点名要）。hue 160 落在 sage(115, 偏黄的竹青)
     与 ripple(195, 偏蓝的天青) 正中，三者色相各差 35~45°，并排不会读成同一个绿。
     「嫩」靠的是暗色档的高亮度低彩度（L 82% C 0.12），不是堆彩度 —— 薄荷一上 0.15
     就成了荧光绿。亮色 accent 必须压到 L 51% 才过 4.5:1，它在浅底上读作「松针」，
     嫩感交给 morandi 氛围与暗色档去表达（双轨制，见文件头）。
     底色彩度照落霞的教训压到 0.006 以内：绿底大面积铺开最容易显脏。 */
  mint: {
    accentL: 'oklch(51% 0.10 160)',   accentD: 'oklch(82% 0.12 160)',
    morandi: '128, 196, 166',
    bgL: 'oklch(97.6% 0.006 160)',    bgD: 'oklch(24% 0.012 165)',
    txL: 'oklch(24% 0.015 165)',      txD: 'oklch(96% 0.008 160)',
    sfL: 'oklch(95.6% 0.008 160)',    sfD: 'oklch(30% 0.015 165)',
    sf2L: 'oklch(92.8% 0.01 160)',    sf2D: 'oklch(36% 0.018 165)',
    motionL: ['oklch(51% 0.10 160)', 'oklch(52% 0.10 135)', 'oklch(51% 0.09 185)'],
    motionD: ['oklch(82% 0.12 160)', 'oklch(84% 0.12 135)', 'oklch(80% 0.10 185)'],
  },
  /* v0.22：橙黄 —— 爱马仕橙那一档的饱和橘（owner 2026-11-03 点名要）。key / 英文名
     不用品牌名（商标），只取色。hue 47：cinnabar 25 / stone 29 偏红，amber 70 /
     aurora 72 偏金，47 是唯一空着的「正橙」。
     这是全套彩度最高的暖色（暗色 C 0.17），所以底色反而要最中性（0.005），
     橙只出现在 accent / motion 上 —— 落霞 v0.12.1 已经证明暖底会显旧、显脏。
     亮色 accent L 55% 过 4.5:1，读作焦糖橘；鲜亮的爱马仕橙在暗色档 accentD。 */
  tangerine: {
    accentL: 'oklch(55% 0.16 47)',    accentD: 'oklch(73% 0.17 50)',
    morandi: '226, 128, 64',
    bgL: 'oklch(97.8% 0.005 60)',     bgD: 'oklch(24% 0.01 50)',
    txL: 'oklch(24% 0.014 50)',       txD: 'oklch(96% 0.006 60)',
    sfL: 'oklch(95.8% 0.006 60)',     sfD: 'oklch(30% 0.012 50)',
    sf2L: 'oklch(93% 0.008 58)',      sf2D: 'oklch(36% 0.015 50)',
    motionL: ['oklch(55% 0.16 47)', 'oklch(56% 0.15 30)', 'oklch(57% 0.13 65)'],
    motionD: ['oklch(73% 0.17 50)', 'oklch(74% 0.16 32)', 'oklch(78% 0.14 66)'],
  },
  /* 银红：银灰底配低彩度玫红（hue 320），与高彩度藕粉桃夭(350)拉开 30°。
     「银」靠低彩度（C 0.10）与偏灰的底色表达，不靠提亮 ——
     一提亮就变成另一种粉了。 */
  silverrose: {
    accentL: 'oklch(50% 0.10 320)',    accentD: 'oklch(78% 0.10 320)',
    morandi: '168, 145, 170',
    bgL: 'oklch(97.5% 0.004 320)',     bgD: 'oklch(23% 0.010 320)',
    txL: 'oklch(24% 0.012 320)',       txD: 'oklch(96% 0.006 320)',
    sfL: 'oklch(95.3% 0.006 320)',     sfD: 'oklch(30% 0.015 320)',
    sf2L: 'oklch(92% 0.008 320)',      sf2D: 'oklch(36% 0.018 320)',
    motionL: ['oklch(50% 0.10 320)', 'oklch(51% 0.07 340)', 'oklch(50% 0.07 24)'],
    motionD: ['oklch(78% 0.10 320)', 'oklch(79% 0.08 340)', 'oklch(78% 0.08 24)'],
  },
  /* 粉霞：暖珊瑚粉(20)，与桃夭(350)、橙黄(47/50)均拉开约 30°。
     草色与橙黄按用户已有色值原样保留。 */
  /* 2026-11-04：色相 20 → 8。原来和朱砂(25)只差 5°，OKLab ΔE 0.026，并排几乎是同一个红；
     朱砂回到菜单后粉霞往胭脂/玫瑰方向让开（ΔE ≈0.05），和桃夭(350)仍差 18°。 */
  dawn: {
    accentL: 'oklch(51% 0.15 8)',    accentD: 'oklch(78% 0.13 8)',
    morandi: '219, 147, 151',
    bgL: 'oklch(98% 0.006 8)',       bgD: 'oklch(24% 0.012 8)',
    txL: 'oklch(24% 0.013 8)',       txD: 'oklch(96% 0.007 8)',
    sfL: 'oklch(95.8% 0.009 8)',     sfD: 'oklch(30% 0.017 8)',
    sf2L: 'oklch(93% 0.011 8)',      sf2D: 'oklch(36% 0.021 8)',
    motionL: ['oklch(51% 0.15 8)', 'oklch(52% 0.12 8)', 'oklch(52% 0.11 50)'],
    motionD: ['oklch(78% 0.13 8)', 'oklch(79% 0.12 8)', 'oklch(79% 0.11 50)'],
  },
  /* v0.23：轻黄 —— 补上「黄」这一档（owner 2026-11-04：赤橙黄绿青蓝紫每系一种）。
     hue 98：离落霞(72)26°、草色(160)62°，是金与绿之间唯一空着的正黄。
     黄色的硬伤：亮色 accent 要过 4.5:1 只能压到 L 50%，浅底上读作秋香/芥末；
     鲜亮的鹅黄交给暗色档（L 86%）。底色彩度压到 0.006/0.008 —— 黄底一铺开最显旧。 */
  osmanthus: {
    accentL: 'oklch(50% 0.12 98)',    accentD: 'oklch(86% 0.14 98)',
    morandi: '214, 186, 92',
    bgL: 'oklch(97.8% 0.006 95)',     bgD: 'oklch(24% 0.008 95)',
    txL: 'oklch(24% 0.014 95)',       txD: 'oklch(96% 0.008 95)',
    sfL: 'oklch(95.8% 0.008 95)',     sfD: 'oklch(30% 0.012 95)',
    sf2L: 'oklch(93% 0.01 95)',       sf2D: 'oklch(36% 0.015 95)',
    motionL: ['oklch(50% 0.12 98)', 'oklch(52% 0.11 80)', 'oklch(51% 0.10 120)'],
    motionD: ['oklch(86% 0.14 98)', 'oklch(84% 0.13 80)', 'oklch(84% 0.12 120)'],
  },
}

export const VARIANT_LABELS = {
  // 中文名一律「两字 · 中国风 · 有出处」，且必须对得上实际色相（owner 2026-09-15 定）。
  // key 全部保持不动 —— key 写进了用户的本地偏好，改 key 等于把人家选好的主题弄丢。
  //
  // poem 是配色右侧那一列：原来放英文名（Mist/Cinnabar…），对中文用户没有信息量
  // （owner：「后面的英文没啥意义，不如一句诗词呢」）。换成该色的出处诗句后，
  // 中国风就从名字渗进了界面本身。en 保留给英文 locale。
  //
  // glyph 是色块上的单字印记（owner 2026-11-21「是不是可以有一两个字，比如国风的字，
  // 用两个字代表颜色」）。取该色的雅字，英文界面也用这个单字 —— 汉字本身就是
  // 视觉符号，不随语言失效。只放一个字，太长的字在 40px 方块里会糊。
  mist:     { zh: '黛蓝', en: 'Mist',      glyph: '黛', poem: '山色有无中', poemEn: 'Hills half there, half gone' },   // hue 240 · 王维《汉江临泛》
  cinnabar: { zh: '朱砂', en: 'Cinnabar',  glyph: '朱', poem: '日出江花红胜火', poemEn: 'Blooms redder than fire' },   // hue 25  · 白居易《忆江南》
  petal:    { zh: '桃夭', en: 'Petal',     glyph: '桃', poem: '灼灼其华', poemEn: 'Its blossoms ablaze' },     // hue 350 ·《诗经·周南·桃夭》
  ripple:   { zh: '天青', en: 'Ripple',    glyph: '天', poem: '雨过天青云破处', poemEn: 'After rain, sky breaks blue' },   // hue 195 · 宋徽宗品汝窑语
  sage:     { zh: '竹青', en: 'Sage',      glyph: '竹', poem: '绿竹猗猗', poemEn: 'Bamboo green, growing tall' },     // hue 115 ·《诗经·卫风·淇奥》
  stone:    { zh: '赭石', en: 'Stone',     glyph: '赭', poem: '秋山敛余照', poemEn: 'Hills gather the last light' },   // hue 29  · 王维《木兰柴》
  lapis:    { zh: '青金', en: 'Lapis',     glyph: '金', poem: '碧海青天夜夜心', poemEn: 'Sea, sky, a heart each night' },   // hue 258 · 李商隐《嫦娥》
  amber:    { zh: '琥珀', en: 'Amber',     glyph: '琥', poem: '玉碗盛来琥珀光', poemEn: 'A jade bowl of amber light' },   // hue 70  · 李白《客中行》
  aurora:   { zh: '落霞', en: 'Afterglow', glyph: '霞', poem: '落霞与孤鹜齐飞', poemEn: 'Sunset and a lonely flight' },   // hue 72  · 王勃《滕王阁序》
  lavender: { zh: '青莲', en: 'Lavender',  glyph: '莲', poem: '清水出芙蓉', poemEn: 'A lotus from clear water' },   // hue 295 · 李白《经乱离后天恩流夜郎》
  mint:     { zh: '草色', en: 'Mint',      glyph: '草', poem: '草色遥看近却无', poemEn: 'Green from afar, gone up close' },   // hue 160 · 韩愈《早春呈水部张十八员外》
  tangerine:{ zh: '橙黄', en: 'Tangerine', glyph: '橙', poem: '最是橙黄橘绿时', poemEn: 'Best when oranges turn gold' },   // hue 47  · 苏轼《赠刘景文》
  silverrose:{ zh: '银红', en: 'Silver Rose', glyph: '银', poem: '银烛秋光冷画屏', poemEn: 'Silver candle, autumn glow' }, // hue 320 · 杜牧《秋夕》
  dawn:      { zh: '粉霞', en: 'Dawn', glyph: '晓', poem: '晓看红湿处', poemEn: 'At dawn, blossoms glow' }, // hue 8  · 杜甫《春夜喜雨》
  osmanthus: { zh: '轻黄', en: 'Osmanthus', glyph: '桂', poem: '暗淡轻黄体性柔', poemEn: 'Pale gold, gentle by nature' }, // hue 98 · 李清照《鹧鸪天·桂花》
}

/* ---------------- 以下是 Wicket 自己的派生：把一套色板翻成界面用的 CSS 变量 ---------------- */

export type PaletteId = keyof typeof PALETTE;
export const PALETTE_IDS = Object.keys(PALETTE) as PaletteId[];
export const DEFAULT_PALETTE: PaletteId = "mist";
export const FAMILY_LABELS: Record<string, string> = {
  red: "赤", orange: "橙", yellow: "黄", green: "绿", cyan: "青", blue: "蓝", purple: "紫", pink: "粉",
};
export const FAMILY_LABELS_EN: Record<string, string> = {
  red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", cyan: "Cyan", blue: "Blue", purple: "Purple", pink: "Pink",
};


type Oklch = { l: number; c: number; h: number };

/** "oklch(50% 0.08 240)" → { l: 0.5, c: 0.08, h: 240 } */
export function parseOklch(s: string): Oklch {
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(s);
  if (!m) throw new Error(`不是 oklch 颜色：${s}`);
  return { l: Number(m[1]) / 100, c: Number(m[2]), h: Number(m[3]) };
}
const fmt = ({ l, c, h }: Oklch) => `oklch(${(l * 100).toFixed(2)}% ${c.toFixed(4)} ${h.toFixed(1)})`;

/** 在 oklch 里按比例混两种颜色（t=0 是 a，t=1 是 b），色相走短弧；和 CSS color-mix(in oklch) 一致。 */
function mix(a: Oklch, b: Oklch, t: number): Oklch {
  let h1 = a.h, h2 = b.h;
  if (a.c < 0.002) h1 = h2;
  if (b.c < 0.002) h2 = h1;
  let d = h2 - h1;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return { l: a.l + (b.l - a.l) * t, c: a.c + (b.c - a.c) * t, h: (h1 + d * t + 360) % 360 };
}

/** 上游 theme-tokens.ts 的 surfacePalette，原样移植：颜色集中在强调色和氛围上，平面只留色温。 */
export function surfacePalette(p: { bgL: string; bgD: string }, dark: boolean): Record<"base" | "layer1" | "layer2" | "sidebar", string> {
  const match = /^oklch\(([\d.]+)%\s+[\d.]+\s+([\d.]+)\)$/.exec(dark ? p.bgD : p.bgL);
  const lightness = match ? Number(match[1]) : dark ? 24 : 97;
  const hue = match ? Number(match[2]) : 240;
  const base = dark ? Math.max(18, Math.min(23, lightness - 5)) : lightness;
  const colour = (l: number) => `oklch(${l.toFixed(2)}% ${dark ? 0.006 : 0.004} ${hue})`;
  return {
    base: colour(base),
    layer1: colour(Math.min(99.2, base + (dark ? 5 : 1.5))),
    layer2: colour(base + (dark ? 9 : -2.2)),
    sidebar: colour(base - (dark ? 1 : 1.7)),
  };
}

/** 气质轨：rgb(morandi / alpha)。只给大面积氛围、选中底色和细线用。 */
const tint = (id: PaletteId, alpha: number) => `rgb(${PALETTE[id].morandi.split(",").map((x) => x.trim()).join(" ")} / ${alpha})`;

/**
 * 一套色板在浅色或深色下的全部变量。平面来自 surfacePalette 的四层：
 *   侧栏          原生毛玻璃上叠一层薄色（降低透明度时用实色 --bg-sidebar-solid = sidebar 平面）
 *   深色：列表 = sidebar，阅读区 = base，弹窗/输入 = layer1（抬起 5 个亮度），卡片 = layer2
 *   浅色：列表 = base，阅读区和弹窗/输入 = layer1（更亮的「纸」），卡片 = base
 * 浅色下不用比 base 更暗的平面（layer2 / sidebar）放内容：可读轨 accentL 只对 bgL 校准过 4.5:1，
 * 放到更暗的底上会掉到 4.3 左右。文字色 text-2 / text-3 是正文色向底色混出来的；
 * scripts/check_contrast.mjs 逐套核对所有「文字 × 底色」组合 ≥ 4.5:1。
 */
export function paletteVars(id: PaletteId, dark: boolean): Record<string, string> {
  const p = PALETTE[id];
  const s = surfacePalette(p, dark);
  const accent = dark ? p.accentD : p.accentL;
  const text = parseOklch(dark ? p.txD : p.txL);
  const reader = dark ? s.base : s.layer1;
  const a = parseOklch(accent);
  return {
    "--window": s.sidebar,
    "--bg": reader,
    "--bg-list": dark ? s.sidebar : s.base,
    "--bg-sidebar": dark ? "rgb(0 0 0 / 0.12)" : "rgb(255 255 255 / 0.18)",
    "--bg-sidebar-solid": s.sidebar,
    "--bg-toolbar": reader.replace(")", " / 0.84)"),
    "--bg-elevated": s.layer1,
    "--bg-input": dark ? s.layer1 : s.base,
    "--bg-card": dark ? s.layer2 : s.base,
    "--bg-hover": tint(id, dark ? 0.1 : 0.08),
    "--bg-cursor": tint(id, dark ? 0.14 : 0.12),
    "--bg-selected": tint(id, dark ? 0.2 : 0.18),
    "--bg-chip": tint(id, dark ? 0.16 : 0.14),
    "--ambient": tint(id, dark ? 0.1 : 0.12),
    "--border": tint(id, dark ? 0.16 : 0.22),
    "--hairline": tint(id, dark ? 0.12 : 0.18),
    "--text": fmt(text),
    "--text-2": fmt(mix(text, parseOklch(reader), 0.22)),
    "--text-3": fmt(mix(text, parseOklch(reader), 0.36)),
    "--accent": accent,
    "--accent-hover": fmt(mix(a, text, 0.2)),
    "--accent-fill": accent,
    "--accent-fill-hover": fmt(mix(a, text, 0.14)),
    "--text-on-accent": dark ? p.bgD : "oklch(100% 0 0)",
    // 码条底是气质轨的淡色，浅色下可读轨的 accent 在上面差一点到 4.5，往正文色收 30%
    "--chip-text": dark ? accent : fmt(mix(a, text, 0.3)),
    "--unread-dot": accent,
    // 极光（Atmosphere.vue）：上游的三色 motion 轨，压到很低的不透明度，只做背后的氛围光。
    // scripts/check_contrast.mjs 按「两条极光叠在一起」的最坏情况核对弱化文字。
    ...aurora(dark ? p.motionD : p.motionL, dark),
  };
}

/**
 * motion 轨的三个颜色 → --aurora-1..3（带透明度的 oklch）。只取色相和彩度、亮度另定：
 * 深色下压到中等亮度（偏「有颜色的光」，不把底提亮），浅色下抬高（偏「染色」，不把白底弄脏），
 * 这样同样看得见的色彩，对文字对比度的影响最小。
 */
function aurora(motion: readonly string[], dark: boolean): Record<string, string> {
  const alpha = dark ? AURORA_ALPHA.dark : AURORA_ALPHA.light;
  const out: Record<string, string> = {};
  motion.slice(0, 3).forEach((c, i) => {
    const o = parseOklch(c);
    const l = dark ? AURORA_L.dark : AURORA_L.light;
    const ch = Math.min(o.c * (dark ? 1.15 : 1), 0.16);
    out[`--aurora-${i + 1}`] = `oklch(${(l * 100).toFixed(2)}% ${ch.toFixed(4)} ${o.h.toFixed(1)} / ${alpha[i]})`;
  });
  return out;
}
const AURORA_L = { dark: 0.45, light: 0.9 };
const AURORA_ALPHA = { dark: [0.24, 0.18, 0.15], light: [0.22, 0.16, 0.14] };

/** 外观菜单里的小色块：底色、卡片、强调色。 */
export function swatch(id: PaletteId, dark: boolean): string[] {
  const p = PALETTE[id];
  const s = surfacePalette(p, dark);
  return [s.base, tint(id, 0.6), dark ? p.accentD : p.accentL];
}
