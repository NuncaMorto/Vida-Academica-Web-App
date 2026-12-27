/* ==========================================================================
   Zero-FOUC Theme Boot (runs synchronously in <head> before first paint)
   ========================================================================== */
(function () {
  "use strict";

  const SWATCHES = {
    RED: ["#8c1d35", "#a82e42"],
    GREEN: ["#216b4a", "#267a54"],
    ORANGE: ["#b54717", "#bd501e"],
    PURPLE: ["#5f3dc4", "#7554d1"],
    YELLOW: ["#9a680e", "#e0ae43"],
    CYAN: ["#126e7b", "#177c8a"],
    BROWN: ["#734a34", "#8f6249"],
    PINK: ["#a62660", "#c43e78"],
    BLUE: ["#2557b8", "#356ad1"]
  };

  try {
    const raw = globalThis.localStorage?.getItem("va_ufop_web_settings_v1");
    const parsed = raw ? JSON.parse(raw) : null;
    const rawAccent = String(parsed?.accent || "RED").toUpperCase();
    const accent = Object.prototype.hasOwnProperty.call(SWATCHES, rawAccent) ? rawAccent : "RED";

    let theme = parsed?.theme;
    if (theme !== "dark" && theme !== "light") {
      theme = globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }

    const root = document.documentElement;
    root.setAttribute("data-va-enabled", "true");
    root.setAttribute("data-va-theme", theme);
    root.setAttribute("data-va-accent", accent);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "dark" ? SWATCHES[accent][1] : SWATCHES[accent][0]);
    }
  } catch (_) {
    // Fallback gracefully to CSS defaults
  }
})();
