// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve()));
vi.mock("./api", () => ({ nativeMac: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { mailFrameEl, pageMailFrame, replayMailKey, reportMailFocus } from "./mailKeys";

const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  document.body.innerHTML = "";
  reportMailFocus();
  await settle();
  invoke.mockClear();
  document.body.innerHTML = '<input id="q"><div class="reader"><iframe class="html"></iframe></div>';
});
afterEach(() => { document.body.innerHTML = ""; });

test("翻页先把焦点交给正文，再让原生层翻", async () => {
  pageMailFrame(mailFrameEl()!, true);
  expect(document.activeElement).toBe(mailFrameEl());
  await settle();
  expect(invoke.mock.calls).toEqual([["mail_focus", { inside: true }], ["mail_page", { up: true }]]);
});

test("焦点回到输入框、正文被换掉，都告诉原生层，不重复发", async () => {
  mailFrameEl()!.focus();
  reportMailFocus();
  document.querySelector<HTMLInputElement>("#q")!.focus();
  reportMailFocus();
  reportMailFocus();
  mailFrameEl()!.focus();
  reportMailFocus();
  document.querySelector(".reader")!.innerHTML = "";
  reportMailFocus();
  await settle();
  expect(invoke.mock.calls.map((c) => (c[1] as { inside: boolean }).inside)).toEqual([true, false, true, false]);
});

test("转来的快捷键像在页面上按下的一样", () => {
  const seen: string[] = [];
  const on = (e: KeyboardEvent) => { seen.push(`${e.metaKey ? "⌘" : ""}${e.key}:${(e.target as HTMLElement).tagName}`); };
  window.addEventListener("keydown", on);
  replayMailKey({ key: "j", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
  replayMailKey({ key: "k", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false });
  window.removeEventListener("keydown", on);
  expect(seen).toEqual(["j:BODY", "⌘k:BODY"]);
});
