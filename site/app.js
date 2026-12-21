// Wicket 官网的通用脚本：深浅色切换、导航阴影、进场、复制命令。影片部分在 film.js。
// 没有它页面照样能读（影片退成分镜文字列表）。
(() => {
  const root = document.documentElement;
  root.classList.add("js");
  const en = root.lang.startsWith("en");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- 深浅色：默认跟随系统，点一下固定成另一种 ----------
  const SCHEME = "wicket-site.scheme";
  const toggle = document.querySelector("[data-scheme-toggle]");
  const sysDark = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => (root.dataset.scheme ? root.dataset.scheme === "dark" : sysDark.matches);
  try { const s = localStorage.getItem(SCHEME); if (s === "light" || s === "dark") root.dataset.scheme = s; } catch {}
  // 旧版官网存过「整页试穿配色」，新版不再整页换色，清掉免得残留
  try { localStorage.removeItem("wicket-site.palette"); localStorage.removeItem("wicket-site.palette-vars"); } catch {}
  function label() {
    if (!toggle) return;
    toggle.setAttribute("aria-label", en ? (isDark() ? "Switch to light" : "Switch to dark") : (isDark() ? "切到浅色" : "切到深色"));
    toggle.setAttribute("aria-pressed", String(isDark()));
  }
  toggle?.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    const apply = () => {
      if ((next === "dark") === sysDark.matches) delete root.dataset.scheme; else root.dataset.scheme = next;
      try { root.dataset.scheme ? localStorage.setItem(SCHEME, next) : localStorage.removeItem(SCHEME); } catch {}
      label();
    };
    if (document.startViewTransition && !reduce.matches) document.startViewTransition(apply); else apply();
  });
  sysDark.addEventListener("change", label);
  label();

  // ---------- 导航：离开影片后加底色 ----------
  const nav = document.querySelector(".nav");
  const film = document.querySelector(".film");
  let navRaf = 0, endY = 8;
  // 只在尺寸变化时读布局，滚动时只读 scrollY，免得和影片的逐帧写样式交替触发布局
  const measure = () => { endY = film ? film.offsetTop + film.offsetHeight - innerHeight - 4 : 8; onScroll(); };
  const onScroll = () => {
    navRaf = 0;
    nav?.classList.toggle("scrolled", scrollY > endY);
  };
  addEventListener("resize", measure);
  addEventListener("scroll", () => { if (!navRaf) navRaf = requestAnimationFrame(onScroll); }, { passive: true });
  measure();
  requestAnimationFrame(measure); // film.js 给影片加高度之后再量一次

  // ---------- 进场 ----------
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  document.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));

  // ---------- 复制命令 ----------
  document.querySelectorAll(".code").forEach((box) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy";
    const idle = en ? "Copy" : "复制";
    btn.textContent = idle;
    btn.addEventListener("click", async () => {
      const text = [...box.querySelectorAll("pre code")].map((c) => c.innerText.replace(/\s+#.*$/gm, "")).join("\n").trim();
      try { await navigator.clipboard.writeText(text); btn.textContent = en ? "Copied" : "已复制"; }
      catch { btn.textContent = en ? "Select to copy" : "手动选中复制"; }
      setTimeout(() => (btn.textContent = idle), 1600);
    });
    box.append(btn);
  });

  // ---------- 一键复制开场白 ----------
  document.querySelectorAll("[data-copy-text]").forEach((btn) => {
    const idle = btn.textContent;
    btn.addEventListener("click", async () => {
      const text = btn.getAttribute("data-copy-text") || "";
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = en ? "Copied" : "已复制";
        btn.dataset.copied = "1";
      } catch {
        btn.textContent = en ? "Failed" : "复制失败";
      }
      setTimeout(() => { btn.textContent = idle; delete btn.dataset.copied; }, 1600);
    });
  });

  // ---------- Agent 接入方式分段切换（带空间连续滑块） ----------
  document.querySelectorAll("[data-seg-group]").forEach((group) => {
    const tablist = group.querySelector('[role="tablist"]');
    const tabs = [...group.querySelectorAll('[role="tab"]')];
    const panels = [...group.querySelectorAll('[role="tabpanel"]')];
    if (!tablist || !tabs.length) return;
    const thumb = document.createElement("span");
    thumb.className = "seg-thumb";
    thumb.setAttribute("aria-hidden", "true");
    tablist.prepend(thumb);

    const place = (active) => {
      if (!active) return;
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.transform = `translateX(${active.offsetLeft}px)`;
    };
    const activate = (tab, focus) => {
      const id = tab.getAttribute("aria-controls");
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
      });
      panels.forEach((p) => { p.hidden = p.id !== id; });
      place(tab);
      if (focus) tab.focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => activate(tab, false));
      tab.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") { e.preventDefault(); activate(tabs[(i + 1) % tabs.length], true); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); activate(tabs[(i - 1 + tabs.length) % tabs.length], true); }
      });
    });
    const initial = tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0];
    requestAnimationFrame(() => place(initial));
    addEventListener("resize", () => place(tabs.find((t) => t.getAttribute("aria-selected") === "true")));
    group.addEventListener("seg:refresh", () => requestAnimationFrame(() => place(tabs.find((t) => t.getAttribute("aria-selected") === "true"))));
  });

  // ---------- 请我喝咖啡弹窗 ----------
  const coffeeDlg = document.getElementById("coffee-dlg");
  if (coffeeDlg && typeof coffeeDlg.showModal === "function") {
    const openCoffee = () => {
      if (!coffeeDlg.open) coffeeDlg.showModal();
      coffeeDlg.querySelectorAll("[data-seg-group]").forEach((g) => g.dispatchEvent(new Event("seg:refresh")));
    };
    document.querySelectorAll("[data-coffee-open]").forEach((el) => {
      el.addEventListener("click", (e) => { e.preventDefault(); openCoffee(); });
    });
    coffeeDlg.querySelector("[data-coffee-close]")?.addEventListener("click", () => coffeeDlg.close());
    coffeeDlg.addEventListener("click", (e) => { if (e.target === coffeeDlg) coffeeDlg.close(); });
    if (location.hash === "#coffee") requestAnimationFrame(openCoffee);
  }
})();

const previews = document.querySelectorAll(".phone-view img");
const screens = document.querySelectorAll(".device-tabs button");
screens.forEach((tab,index) => tab.addEventListener("click", () => {
  screens.forEach((button,i) => button.setAttribute("aria-pressed",String(index === i)));
  previews.forEach((image,i) => { image.hidden = i !== index; });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    previews[index].animate([{opacity:.5,transform:"translateY(5px)"},{opacity:1,transform:"none"}],{duration:200});
}));
document.querySelectorAll(".device-pair button").forEach(button => {
  button.addEventListener("click", () => {
    const modal = document.createElement("dialog");
    modal.className = "device-zoom";
    const close = document.createElement("button");
    close.textContent = "×";
    close.setAttribute("aria-label", document.documentElement.lang.startsWith("en") ? "Close" : "关闭");
    const image = button.querySelector("img:not([hidden])").cloneNode();
    image.loading = "eager";
    modal.append(close, image);
    document.body.append(modal);
    modal.addEventListener("click", () => modal.close());
    modal.addEventListener("close", () => modal.remove());
    modal.showModal();
  });
});
