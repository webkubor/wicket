// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createApp, h, nextTick } from "vue";
import siteLogo from "../../../site/assets/brand/logo.svg?raw";
import BrandMark from "./BrandMark.vue";

let host: HTMLElement;
afterEach(() => host?.remove());

async function mount(props: Record<string, unknown> = {}, text = "0.10.0") {
  host = document.createElement("div");
  document.body.appendChild(host);
  createApp({ render: () => h(BrandMark, props, () => text) }).mount(host);
  await nextTick();
  return host.querySelector("button.brand") as HTMLButtonElement;
}

const dOf = (el: Element | null) => (el?.getAttribute("d") ?? "").replace(/\s+/g, " ").trim();

describe("BrandMark", () => {
  it("is the same wicket door as the website logo, with the door cut out of the dome", async () => {
    const site = / d="([^"]+)"/.exec(siteLogo)?.[1].replace(/\s+/g, " ").trim();
    const door = site?.split(" Z ")[1];
    const brand = await mount();
    expect(dOf(brand.querySelector(".dome"))).toBe(site);
    expect(dOf(brand.querySelector(".sheen"))).toBe(site);
    expect(brand.querySelector(".dome")?.getAttribute("fill-rule")).toBe("evenodd");
    // 门里的暖光只铺在门洞里：门洞是整条路径的第二段
    expect(dOf(brand.querySelector("path.glow"))).toBe(door?.trim());
    expect(brand.querySelector(".mark")?.getAttribute("aria-hidden")).toBe("true");
    expect(brand.textContent).toBe("0.10.0");
  });

  it("keeps the door light on only when asked", async () => {
    expect((await mount()).classList.contains("lit")).toBe(false);
    expect((await mount({ lit: true })).classList.contains("lit")).toBe(true);
  });

  it("moves the light on the door to where the pointer is", async () => {
    const brand = await mount();
    const svg = brand.querySelector("svg.mark") as SVGSVGElement;
    svg.getBoundingClientRect = () => ({ left: 100, top: 50, width: 24, height: 24, x: 100, y: 50, right: 124, bottom: 74, toJSON: () => ({}) }) as DOMRect;
    const sheen = () => brand.querySelector('path.sheen') as SVGPathElement;
    const gradient = () => brand.querySelector('radialGradient[id$="-sheen"]') as SVGRadialGradientElement;
    const move = (clientX: number, clientY: number) =>
      svg.dispatchEvent(new (window.PointerEvent ?? MouseEvent)("pointermove", { clientX, clientY, bubbles: true }));

    move(112, 62);
    await nextTick();
    expect([gradient().getAttribute("cx"), gradient().getAttribute("cy")]).toEqual(["128", "128"]);
    expect(sheen().getAttribute("fill")).toBe(`url(#${gradient().id})`);

    move(106, 50);
    await nextTick();
    expect([gradient().getAttribute("cx"), gradient().getAttribute("cy")]).toEqual(["64", "0"]);
  });
});
