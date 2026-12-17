import { L } from "./i18n";
import { FAMILY_LABELS, FAMILY_LABELS_EN, VARIANT_LABELS, type PaletteId } from "./palettes";

// 色板名字按界面语言取。单独放一个文件：palettes.ts 要能被 scripts/check_contrast.mjs 直接用 node 读，不能依赖界面状态。
export const familyLabel = (f: string) => L(FAMILY_LABELS[f] ?? f, FAMILY_LABELS_EN[f] ?? f);
export const variantName = (id: PaletteId) => L(VARIANT_LABELS[id].zh, VARIANT_LABELS[id].en);
export const variantPoem = (id: PaletteId) => L(VARIANT_LABELS[id].poem, VARIANT_LABELS[id].poemEn);
