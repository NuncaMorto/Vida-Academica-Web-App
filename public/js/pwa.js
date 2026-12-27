/* ==========================================================================
   PWA Lifecycle (Service Worker Registration, Install Prompt, Theme-Color Sync)
   ========================================================================== */
(function () {
  "use strict";

  let deferredPrompt = null;
  const installBtn = document.getElementById("btn-install-pwa");

  function syncThemeColorMeta(detail) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta || !globalThis.VAStorage) return;
    const accent = VAStorage.normalizeAccent(detail?.accent || document.documentElement.getAttribute("data-va-accent"));
    const theme = detail?.theme || document.documentElement.getAttribute("data-va-theme") || "light";
    const pal = VAStorage.PALETTES.find((p) => p.id === accent) || VAStorage.PALETTES[0];
    meta.setAttribute("content", theme === "dark" ? pal.darkSwatch : pal.swatch);
  }

  // Sync immediately on script evaluation and on every subsequent theme change
  syncThemeColorMeta();
  globalThis.addEventListener("va:theme-applied", (e) => {
    syncThemeColorMeta(e.detail);
  });

  if (installBtn) {
    globalThis.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.hidden = false;
    });

    installBtn.addEventListener("click", async () => {
      if (!deferredPrompt) return;
      installBtn.disabled = true;
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch (_) {
        // Ignore prompt dismissal errors
      } finally {
        deferredPrompt = null;
        installBtn.disabled = false;
        installBtn.hidden = true;
      }
    });

    globalThis.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      installBtn.hidden = true;
    });
  }

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
        // Keep app working normally even if SW registration fails
      });
    });
  }
})();
