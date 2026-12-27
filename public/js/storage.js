/* ==========================================================================
   Web Storage Layer (localStorage + IndexedDB for Large Catalogs + Cross-Tab Sync)
   Includes canonical Vida Acadêmica 9 Tonal Palettes metadata.
   ========================================================================== */
(function () {
  "use strict";

  const SETTINGS_KEY = "va_ufop_web_settings_v1";
  const TOOL_STORAGE_PREFIX = "va_ufop_web_tool_";
  const IDB_NAME = "va_ufop_web_db";
  const IDB_STORE = "kv";

  const PALETTES = [
    { id: "RED",    label: "Vinho",      swatch: "#8c1d35", darkSwatch: "#a82e42" },
    { id: "GREEN",  label: "Mata",       swatch: "#216b4a", darkSwatch: "#267a54" },
    { id: "ORANGE", label: "Terracota",  swatch: "#b54717", darkSwatch: "#bd501e" },
    { id: "PURPLE", label: "Ametista",   swatch: "#5f3dc4", darkSwatch: "#7554d1" },
    { id: "YELLOW", label: "Ouro Velho", swatch: "#9a680e", darkSwatch: "#e0ae43" },
    { id: "CYAN",   label: "Mineral",    swatch: "#126e7b", darkSwatch: "#177c8a" },
    { id: "BROWN",  label: "Cacau",      swatch: "#734a34", darkSwatch: "#8f6249" },
    { id: "PINK",   label: "Rubi",       swatch: "#a62660", darkSwatch: "#c43e78" },
    { id: "BLUE",   label: "Cobalto",    swatch: "#2557b8", darkSwatch: "#356ad1" }
  ];

  const VALID_ACCENTS = new Set(PALETTES.map((p) => p.id));

  const DEFAULTS = {
    theme: "system", // 'light' | 'dark' | 'system'
    accent: "RED"    // One of the 9 Vida Acadêmica palettes
  };

  function normalizeAccent(accent) {
    const upper = String(accent || "RED").toUpperCase();
    return VALID_ACCENTS.has(upper) ? upper : "RED";
  }

  function normalizeSettings(raw) {
    const merged = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
    merged.theme = merged.theme === "dark" || merged.theme === "light" ? merged.theme : "system";
    merged.accent = normalizeAccent(merged.accent);
    return merged;
  }

  function readSyncCache() {
    try {
      const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
      if (!raw) return null;
      return normalizeSettings(JSON.parse(raw));
    } catch (_) {
      return null;
    }
  }

  function writeSyncCache(settings) {
    try {
      globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  function getSettings() {
    return Promise.resolve(readSyncCache() || { ...DEFAULTS });
  }

  async function updateSettings(patch) {
    const current = await getSettings();
    const next = normalizeSettings({ ...current, ...(patch || {}) });
    writeSyncCache(next);
    if (typeof globalThis.dispatchEvent === "function" && typeof CustomEvent === "function") {
      globalThis.dispatchEvent(new CustomEvent("va:settings-changed", { detail: next }));
    }
    return next;
  }

  function onChanged(callback) {
    if (typeof globalThis.addEventListener !== "function") return;
    globalThis.addEventListener("va:settings-changed", (e) => {
      if (e.detail) callback(normalizeSettings(e.detail));
    });
    globalThis.addEventListener("storage", (e) => {
      if (e.key === SETTINGS_KEY && e.newValue) {
        try {
          callback(normalizeSettings(JSON.parse(e.newValue)));
        } catch (_) {}
      }
    });
    try {
      const mq = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
      if (mq && typeof mq.addEventListener === "function") {
        mq.addEventListener("change", () => {
          const cur = readSyncCache() || { ...DEFAULTS };
          if (cur.theme === "system") callback(cur);
        });
      }
    } catch (_) {}
  }

  function resolveEffectiveTheme(themeSetting) {
    if (themeSetting === "dark" || themeSetting === "light") {
      return themeSetting;
    }
    try {
      return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch (_) {
      return "light";
    }
  }

  function getRuntimeUrl(relativePath) {
    const clean = String(relativePath || "").replace(/^\/+/, "");
    return "./" + clean;
  }

  function getToolData(key, fallbackValue) {
    const fullKey = TOOL_STORAGE_PREFIX + key;
    try {
      const raw = globalThis.localStorage?.getItem(fullKey);
      return Promise.resolve(raw !== null && raw !== undefined ? JSON.parse(raw) : fallbackValue);
    } catch (_) {
      return Promise.resolve(fallbackValue);
    }
  }

  function saveToolData(key, value) {
    const fullKey = TOOL_STORAGE_PREFIX + key;
    try {
      globalThis.localStorage?.setItem(fullKey, JSON.stringify(value));
      return Promise.resolve({ ok: true, value });
    } catch (error) {
      return Promise.resolve({ ok: false, error, value });
    }
  }

  function onToolDataChanged(callback) {
    if (typeof globalThis.addEventListener !== "function") return;
    // Fires only on external cross-tab localStorage changes (avoids self-render loops)
    globalThis.addEventListener("storage", (e) => {
      if (e.key && e.key.startsWith(TOOL_STORAGE_PREFIX) && e.newValue) {
        try {
          callback(e.key.slice(TOOL_STORAGE_PREFIX.length), JSON.parse(e.newValue));
        } catch (_) {}
      }
    });
  }

  // ── IndexedDB Store for Large Imported Catalogs (~2+ MB) ──────────────────
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof globalThis.indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = globalThis.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
  }

  async function getLargeData(key) {
    try {
      const db = await openIdb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function saveLargeData(key, value) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        if (value === null || value === undefined) {
          store.delete(key);
        } else {
          store.put(value, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  globalThis.VAStorage = {
    PALETTES,
    DEFAULTS,
    normalizeAccent,
    readSyncCache,
    writeSyncCache,
    getSettings,
    updateSettings,
    onChanged,
    resolveEffectiveTheme,
    getRuntimeUrl,
    getToolData,
    saveToolData,
    onToolDataChanged,
    getLargeData,
    saveLargeData
  };
})();
