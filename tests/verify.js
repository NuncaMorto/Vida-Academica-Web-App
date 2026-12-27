import assert from "node:assert";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createAppServer } from "../server.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");

function loadBrowserScript(relPath, sandbox) {
  const full = path.join(PUBLIC_DIR, relPath);
  const code = fs.readFileSync(full, "utf8");
  vm.runInContext(code, sandbox, { filename: relPath });
}

function hexToLum(hex) {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = hexToLum(hexA);
  const l2 = hexToLum(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function httpRequest(port, reqPath, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

console.log("==> 1. Verifying required files, PWA manifest, maskable icons & SW precache...");
const requiredPublicFiles = [
  "index.html",
  "manifest.webmanifest",
  "sw.js",
  "css/tokens.css",
  "css/app.css",
  "js/theme-boot.js",
  "js/storage.js",
  "js/title-case.js",
  "js/curriculum-engine.js",
  "js/planner-engine.js",
  "js/pwa.js",
  "js/app.js",
  "assets/icons/brand-icon.svg",
  "assets/icons/icon-32.png",
  "assets/icons/icon-128.png",
  "assets/icons/apple-touch-icon.png",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-192.png",
  "assets/icons/icon-maskable-512.png",
  "assets/fonts/Onest-Regular.ttf",
  "assets/fonts/Onest-Medium.ttf",
  "assets/fonts/Onest-SemiBold.ttf",
  "assets/fonts/Onest-Bold.ttf",
  "assets/fonts/Onest-ExtraBold.ttf",
  "assets/data/ufop_matrizes_2026_2.json",
  "assets/data/ufop_matrizes_antigas.json",
  "assets/data/ufop_ofertas_2026_2.json"
];

for (const rel of requiredPublicFiles) {
  const full = path.join(PUBLIC_DIR, rel);
  assert.ok(fs.existsSync(full), `Missing public file: ${rel}`);
  assert.ok(fs.statSync(full).size > 0, `Empty public file: ${rel}`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "manifest.webmanifest"), "utf8"));
assert.strictEqual(manifest.display, "standalone");
assert.ok(manifest.icons.some((i) => i.sizes === "192x192" && i.purpose === "any"));
assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "any"));
assert.ok(manifest.icons.some((i) => i.sizes === "192x192" && i.purpose === "maskable"));
assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));

// Verify every PRECACHE_URL in sw.js resolves to an existing file in public/
const swCode = fs.readFileSync(path.join(PUBLIC_DIR, "sw.js"), "utf8");
const precacheBlock = swCode.match(/const\s+PRECACHE_URLS\s*=\s*\[([\s\S]*?)\];/);
assert.ok(precacheBlock, "sw.js missing PRECACHE_URLS");
const precacheEntries = [...precacheBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
assert.ok(precacheEntries.length >= 20, "Expected >= 20 precache URLs");
for (const entry of precacheEntries) {
  if (entry === "./") continue;
  const rel = entry.replace(/^\.\//, "");
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, rel)), `sw.js precache missing file: ${entry}`);
}
console.log(`    Verified ${requiredPublicFiles.length} public files, PWA manifest & ${precacheEntries.length} SW precache entries!`);

console.log("==> 2. Verifying DOM safety, JS syntax, ARIA & zero inline scripts...");
const jsFiles = [
  ...fs.readdirSync(path.join(PUBLIC_DIR, "js")).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`),
  "sw.js"
];
for (const rel of jsFiles) {
  const code = fs.readFileSync(path.join(PUBLIC_DIR, rel), "utf8");
  new vm.Script(code, { filename: rel });
  assert.ok(!/\.innerHTML\s*=/.test(code), `Unsafe innerHTML found in public/${rel}`);
}
const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
const inlineScriptMatches = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
  (m) => !/\bsrc\s*=/.test(m[1]) && m[2].trim().length > 0
);
assert.strictEqual(inlineScriptMatches.length, 0, "index.html must contain zero inline scripts");
assert.ok(indexHtml.includes('src="./js/theme-boot.js"'), "index.html must load theme-boot.js in <head>");
assert.ok(indexHtml.includes('role="tab" data-subtab="grid"'), "Mobile subtabs must have role=tab");
console.log(`    Validated syntax & zero innerHTML across ${jsFiles.length} JS files + ARIA & Zero-FOUC!`);

console.log("==> 3. Verifying 9 palettes, WCAG AA contrast & CSS invariants...");
const sandbox = vm.createContext({ globalThis: {} });
sandbox.globalThis = sandbox;
loadBrowserScript("js/storage.js", sandbox);
loadBrowserScript("js/title-case.js", sandbox);
loadBrowserScript("js/curriculum-engine.js", sandbox);
loadBrowserScript("js/planner-engine.js", sandbox);

const { PALETTES, normalizeAccent } = sandbox.VAStorage;
assert.strictEqual(PALETTES.length, 9, "Expected 9 tonal palettes");
assert.strictEqual(normalizeAccent("blue"), "BLUE");
assert.strictEqual(normalizeAccent("unknown"), "RED");
assert.strictEqual(
  sandbox.VATitleCase.toSmartTitleCase("METODOLOGIA DA PESQUISA EM ADMINISTRACAO"),
  "Metodologia da Pesquisa em Administracao"
);

const tokensCss = fs.readFileSync(path.join(PUBLIC_DIR, "css", "tokens.css"), "utf8");
function extractVar(block, name) {
  const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  return m ? m[1] : null;
}

for (const p of PALETTES) {
  const lightMatch = tokensCss.match(
    new RegExp(`:root\\[data-va-enabled="true"\\]\\[data-va-accent="${p.id}"\\]\\s*\\{([^}]+)\\}`)
  );
  const darkMatch = tokensCss.match(
    new RegExp(`:root\\[data-va-enabled="true"\\]\\[data-va-theme="dark"\\]\\[data-va-accent="${p.id}"\\]\\s*\\{([^}]+)\\}`)
  );
  assert.ok(lightMatch, `Missing light palette ${p.id}`);
  assert.ok(darkMatch, `Missing dark palette ${p.id}`);

  for (const [modeName, block] of [
    ["light", lightMatch[1]],
    ["dark", darkMatch[1]]
  ]) {
    const primary = extractVar(block, "--va-primary");
    const primaryHover = extractVar(block, "--va-primary-hover");
    const onPrimary = extractVar(block, "--va-on-primary");
    const highlight = extractVar(block, "--va-highlight");
    const surface2 = extractVar(block, "--va-surface-2");
    assert.ok(
      contrastRatio(onPrimary, primary) >= 4.5,
      `${p.id} (${modeName}) primary contrast < 4.5:1`
    );
    assert.ok(
      contrastRatio(onPrimary, primaryHover) >= 4.5,
      `${p.id} (${modeName}) primary-hover contrast < 4.5:1 (${contrastRatio(onPrimary, primaryHover).toFixed(2)})`
    );
    assert.ok(
      contrastRatio(highlight, surface2) >= 4.5,
      `${p.id} (${modeName}) highlight/surface-2 contrast < 4.5:1 (${contrastRatio(highlight, surface2).toFixed(2)})`
    );
  }
}

const appCss = fs.readFileSync(path.join(PUBLIC_DIR, "css", "app.css"), "utf8");
assert.ok(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important/s.test(appCss));
assert.ok(/\.offering-card\s*\{[^}]*flex-shrink:\s*0/s.test(appCss));
assert.ok(/\.catalog-list\s*\{[^}]*min-height:\s*0/s.test(appCss));
assert.ok(/:focus-visible\s*\{/.test(appCss), "Missing global :focus-visible styling");
assert.ok(
  /\.tools-toast\.is-warn\s*\{[^}]*var\(--va-danger-bg\)/s.test(appCss),
  "Error toast must use --va-danger-bg / --va-danger-fg for dark-mode contrast"
);
console.log("    All 9 Light + 9 Dark palettes passed WCAG AA (>=4.5:1) & layout invariants!");

console.log("==> 4. Testing Dynamic Grid & Semester Planner engines with real UFOP datasets...");
const CE = sandbox.VACurriculumEngine;
const PE = sandbox.VAPlannerEngine;
const currentMatJson = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, "assets/data/ufop_matrizes_2026_2.json"), "utf8")
);
const histMatJson = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, "assets/data/ufop_matrizes_antigas.json"), "utf8")
);
const offeringsJson = JSON.parse(
  fs.readFileSync(path.join(PUBLIC_DIR, "assets/data/ufop_ofertas_2026_2.json"), "utf8")
);

const matrices = CE.buildAllMatrices(currentMatJson, histMatJson);
assert.ok(matrices.length >= 70, `Expected >= 70 UFOP matrices, got ${matrices.length}`);

const aut24 = CE.resolveBestMatrixForCourse(matrices, "AUT", "24.2.1165");
assert.ok(aut24?.isExactVersionMatch && aut24.matrix.id === "eng_controle_automacao_2024_1");

const admMatrix = matrices.find((m) => m.courseCode === "ADM");
assert.ok(admMatrix, "Expected ADM matrix");
assert.strictEqual(CE.toggleCourse(admMatrix, "CAD504", []).action, "BLOCKED_BY_PREREQUISITES");
const m503 = CE.toggleCourse(admMatrix, "CAD503", []);
const m504 = CE.toggleCourse(admMatrix, "CAD504", m503.updatedCompletedCodes);
const unmark = CE.toggleCourse(admMatrix, "CAD503", m504.updatedCompletedCodes);
assert.strictEqual(unmark.action, "UNMARKED_WITH_CASCADE");
assert.ok(unmark.cascadeRemovedCodes.includes("CAD504"));

const catalog = PE.parseCatalogStrict(offeringsJson);
assert.ok(catalog && catalog.offerings.length >= 1500);
const offA = catalog.offerings.find((o) => o.turmas.length >= 2 && o.turmas[0].slots.length > 0);
const offB = catalog.offerings.find(
  (o) => o.code !== offA.code && o.turmas.length >= 2 && o.turmas[0].slots.length > 0
);
let sc = PE.createDefaultScenario(catalog.semester);
sc = PE.toggleTurmaInScenario(sc, offA.code, offA.turmas[0].id).scenario;
sc = PE.toggleTurmaInScenario(sc, offB.code, offB.turmas[0].id).scenario;
const combos = PE.computeValidCombinations(sc, catalog.offerings, 24);
assert.ok(combos.length >= 1, "Expected valid combinations");
const applied = PE.applyCombination(sc, combos[0]);
const exported = PE.exportUfopGradeV1(applied, catalog.offerings, {
  studentName: "Teste",
  courseName: admMatrix.courseName,
  semester: catalog.semester
});
assert.strictEqual(exported.format, "ufopgrade-v1");
assert.strictEqual(exported.courses.length, 2);

// Verify upfront blocked conflict fast-fail for ENROLLED item
const firstSlot = offA.turmas[0].slots[0].key;
const lockedBlockedScenario = {
  ...sc,
  items: [{ code: offA.code, turmaId: offA.turmas[0].id, status: "ENROLLED" }],
  blockedSlots: [firstSlot]
};
assert.strictEqual(PE.computeValidCombinations(lockedBlockedScenario, catalog.offerings, 24).length, 0);
console.log(
  `    Engines verified (${matrices.length} matrices, ${catalog.courseCount} courses, ${catalog.sectionCount} turmas, ufopgrade-v1)!`
);

console.log("==> 5. Testing Cloud Run HTTP server (healthz, HEAD, ETag/304, CSP, gzip, routing, traversal)...");
const server = createAppServer({ publicDir: PUBLIC_DIR });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

try {
  const health = await httpRequest(port, "/healthz");
  assert.strictEqual(health.status, 200);
  assert.deepStrictEqual(JSON.parse(health.body.toString("utf8")), { status: "ok" });

  const home = await httpRequest(port, "/");
  assert.strictEqual(home.status, 200);
  assert.ok(String(home.headers["content-type"]).includes("text/html"));
  assert.ok(String(home.headers["content-security-policy"]).includes("script-src 'self'"));
  assert.strictEqual(home.headers["cache-control"], "no-cache");
  assert.ok(home.headers.etag, "Expected ETag header on /");
  const homeHtml = home.body.toString("utf8");
  assert.ok(homeHtml.includes('id="tab-grade"') && homeHtml.includes('id="tab-planner"'));

  const notModified = await httpRequest(port, "/", { headers: { "If-None-Match": home.headers.etag } });
  assert.strictEqual(notModified.status, 304);

  const headResp = await httpRequest(port, "/", { method: "HEAD" });
  assert.strictEqual(headResp.status, 200);
  assert.strictEqual(headResp.body.length, 0);
  assert.ok(Number(headResp.headers["content-length"]) > 0);

  const gzOfferings = await httpRequest(port, "/assets/data/ufop_ofertas_2026_2.json", {
    headers: { "Accept-Encoding": "gzip" }
  });
  assert.strictEqual(gzOfferings.status, 200);
  assert.strictEqual(gzOfferings.headers["content-encoding"], "gzip");
  assert.ok(gzOfferings.body.length < 400_000, `Expected gzipped offerings < 400KB, got ${gzOfferings.body.length}`);
  const unzipped = JSON.parse(zlib.gunzipSync(gzOfferings.body).toString("utf8"));
  assert.strictEqual(unzipped.schemaVersion, 1);

  const missingAsset = await httpRequest(port, "/js/does-not-exist.js");
  assert.strictEqual(missingAsset.status, 404);

  const dirWithoutIndex = await httpRequest(port, "/assets");
  assert.strictEqual(dirWithoutIndex.status, 404);

  const nestedRoute = await httpRequest(port, "/grade/foo");
  assert.strictEqual(nestedRoute.status, 302);
  assert.strictEqual(nestedRoute.headers.location, "/");

  const traversal = await httpRequest(port, "/../../package.json");
  assert.strictEqual(traversal.status, 403);

  const encodedTraversal = await httpRequest(port, "/%2e%2e/package.json");
  assert.strictEqual(encodedTraversal.status, 403);

  const postDenied = await httpRequest(port, "/", { method: "POST" });
  assert.strictEqual(postDenied.status, 405);

  console.log(
    `    HTTP server passed all checks! (offerings.json gzipped to ${(gzOfferings.body.length / 1024).toFixed(1)} KB)`
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
}

console.log("\nALL WEB APP CHECKS PASSED!");
