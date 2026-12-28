import assert from "node:assert";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createAppServer } from "../server.mjs";
import {
  createOfferingsSyncService,
  parseSemestersFromHtml,
  parseDepartmentsFromHtml,
  parseDepartmentRows,
  parseScheduleSlots
} from "../server/ufop-offerings-fetcher.mjs";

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

function httpRequest(port, reqPath, { method = "GET", headers = {}, body = null } = {}) {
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
    if (body !== null && body !== undefined) {
      req.write(body);
    }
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
assert.ok(!/\bstyle\s*=\s*["']/.test(indexHtml), "index.html must contain zero inline style attributes (CSP style-src 'self')");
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
assert.ok(!/max-width:\s*1480px/.test(appCss), "Web App must fill full screen without 1480px cap");
assert.ok(/scrollbar-width:\s*thin/.test(tokensCss), "tokens.css must include Firefox thin scrollbar fallback");
assert.ok(swCode.includes('url.pathname.startsWith("/api/")') && swCode.includes('url.pathname === "/mcp"'), "sw.js must bypass /api/ and /mcp");
console.log("    All 9 Light + 9 Dark palettes passed WCAG AA (>=4.5:1), full-screen & scrollbar invariants!");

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

// Verify remaining courses helpers (Grade Dinâmica -> Planejamento)
const autRem = CE.getRemainingCourses(aut24.matrix, ["MTM122", "MTM730", "BCC701"]);
assert.strictEqual(autRem.remainingCount, aut24.matrix.courses.length - 3);
assert.ok(autRem.available.some((c) => c.code === "BCC702"), "BCC702 should be unlocked after BCC701");
const autRemVsOff = PE.summarizeRemainingVsOfferings(aut24.matrix, ["MTM122", "MTM730", "BCC701"], catalog.offerings, []);
assert.ok(autRemVsOff.totalRemainingMandatory > 30);
assert.ok(autRemVsOff.offeredAvailable.length > 0);
const remScopeCtx = PE.buildCourseScopeContext(aut24.matrix);
const remEvalMap = new Map(
  catalog.offerings.map((o) => [o.code, PE.evaluateCurriculumStatus(o.code, aut24.matrix, ["MTM122"], [])])
);
const remainingFiltered = PE.filterOfferings(catalog.offerings, PE.createDefaultScenario(catalog.semester), new Map(), remEvalMap, {
  catalogFilter: "all",
  scopeFilter: "remaining",
  scopeContext: remScopeCtx
});
assert.ok(remainingFiltered.length > 0 && !remainingFiltered.some((o) => o.code === "MTM122"), "Completed MTM122 must be excluded from remaining scope");
console.log(
  `    Engines verified (${matrices.length} matrices, ${catalog.courseCount} courses, ${catalog.sectionCount} turmas, remaining-courses, ufopgrade-v1)!`
);

console.log("==> 5. Testing Live UFOP Zeppelin10 fetcher parser, SSE sync & MCP Server (HTTP + stdio)...");
const mockHomeHtml = `
<html><body>
<form id="formPrincipal" action="/HorarioAulas/index.xhtml;jsessionid=MOCK123">
  <select id="formPrincipal:anoSemestre">
    <option value="2026/2" selected="selected">2026/2</option>
    <option value="2026/1">2026/1</option>
  </select>
  <table id="formPrincipal:tabela">
    <tr class="impar">
      <td><a onclick="mojarra.jsfcljs(document.getElementById('formPrincipal'),{'formPrincipal:tabela:0:j_idt55':'formPrincipal:tabela:0:j_idt55'},'')">
        <span id="formPrincipal:tabela:0:codigoDepartamento">DECOM</span>
        <span id="formPrincipal:tabela:0:descricao">Departamento de Computação</span>
      </a></td>
    </tr>
  </table>
  <input type="hidden" name="javax.faces.ViewState" value="VS_MOCK_1" />
</form>
</body></html>`;

const mockDeptHtml = `
<html><body>
<table id="formPrincipal:tabela" class="cabecalhoTabela">
  <tr class="impar">
    <td><span id="formPrincipal:tabela:0:codigo">BCC701</span></td>
    <td><span id="formPrincipal:tabela:0:disciplina">Programação de Computadores I</span></td>
    <td><span id="formPrincipal:tabela:0:turma">11</span></td>
    <td><span id="formPrincipal:tabela:0:horario">SEG 07:30-09:10(T) / QUA 07:30-09:10(P)</span></td>
    <td><span id="formPrincipal:tabela:0:oferta">PRESENCIAL</span></td>
    <td><span id="formPrincipal:tabela:0:vagas">12</span></td>
    <td><span id="formPrincipal:tabela:0:matriculados">28</span></td>
    <td><span id="formPrincipal:tabela:0:professores">PROFESSOR EXEMPLO (T+P)</span></td>
    <td><span id="formPrincipal:tabela:0:predio">ICEB</span></td>
    <td><span id="formPrincipal:tabela:0:idioma">PORTUGUES</span></td>
    <td><span id="formPrincipal:tabela:0:reserva">AUT</span></td>
  </tr>
</table>
</body></html>`;

assert.deepStrictEqual(parseSemestersFromHtml(mockHomeHtml), { selected: "2026/2", semesters: ["2026/2", "2026/1"] });
assert.strictEqual(parseDepartmentsFromHtml(mockHomeHtml).length, 1);
assert.strictEqual(parseDepartmentRows(mockDeptHtml).length, 1);
assert.strictEqual(parseScheduleSlots("SEG 07:30-09:10(T) / QUA 07:30-09:10(P)").length, 4);

const mockFetchImpl = async (_url, opts = {}) => {
  const isPost = (opts.method || "GET").toUpperCase() === "POST";
  const body = isPost ? mockDeptHtml : mockHomeHtml;
  return {
    ok: true,
    status: 200,
    headers: new Headers(isPost ? {} : { "set-cookie": "JSESSIONID=MOCK123; Path=/HorarioAulas" }),
    text: async () => body
  };
};

const mockOfferingsService = createOfferingsSyncService({
  fetchImpl: mockFetchImpl,
  delayMs: 0
});

const server = createAppServer({
  publicDir: PUBLIC_DIR,
  offeringsService: mockOfferingsService,
  publicBaseUrl: "https://vida-academica-ufop.cloud.run"
});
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
  assert.ok(homeHtml.includes('id="btn-sync-ufop"') && homeHtml.includes('id="btn-open-mcp"'));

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

  // Test MCP Streamable HTTP before live sync (uses full bundled catalog)
  const mcpGet = await httpRequest(port, "/mcp");
  assert.strictEqual(mcpGet.status, 200);
  const mcpInfo = JSON.parse(mcpGet.body.toString("utf8"));
  assert.strictEqual(mcpInfo.name, "vida-academica-ufop");
  assert.ok(mcpInfo.tools.includes("plan_semester") && mcpInfo.tools.includes("generate_webapp_import_link"));

  const mcpCall = async (payload) => {
    const raw = JSON.stringify(payload);
    const resp = await httpRequest(port, "/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(raw) },
      body: raw
    });
    return { status: resp.status, json: resp.body.length > 0 ? JSON.parse(resp.body.toString("utf8")) : null };
  };

  const initResp = await mcpCall({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26", clientInfo: { name: "verify-test", version: "1.0" }, capabilities: {} }
  });
  assert.strictEqual(initResp.status, 200);
  assert.strictEqual(initResp.json.result.protocolVersion, "2025-03-26");

  const notifResp = await mcpCall({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.strictEqual(notifResp.status, 202);

  const toolsList = await mcpCall({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.strictEqual(toolsList.json.result.tools.length, 8);

  const matTool = await mcpCall({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "list_courses_and_matrices", arguments: { courseCode: "AUT", registrationNumber: "24.2.1165" } }
  });
  assert.strictEqual(matTool.json.result.isError, false);
  assert.strictEqual(matTool.json.result.structuredContent.recommendedMatrix.matrixId, "eng_controle_automacao_2024_1");

  const remTool = await mcpCall({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "get_remaining_offerings",
      arguments: { matrixId: "eng_controle_automacao_2024_1", completedCodes: ["MTM122", "MTM730", "BCC701"] }
    }
  });
  assert.strictEqual(remTool.json.result.isError, false);
  assert.ok(remTool.json.result.structuredContent.offeredAvailable.length > 0);

  const planTool = await mcpCall({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: {
      name: "plan_semester",
      arguments: {
        matrixId: "eng_controle_automacao_2024_1",
        completedCodes: ["MTM122", "MTM730", "BCC701"],
        maxHours: 16,
        preferredTurno: "manha"
      }
    }
  });
  assert.strictEqual(planTool.json.result.isError, false);
  assert.ok(planTool.json.result.structuredContent.combinationsCount >= 1);

  const pickedItems = planTool.json.result.structuredContent.combinations[0].items.map((it) => ({
    code: it.code,
    turmaId: it.turmaId
  }));
  const linkTool = await mcpCall({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: {
      name: "generate_webapp_import_link",
      arguments: {
        scenarioName: "Plano IA Teste",
        matrixId: "eng_controle_automacao_2024_1",
        items: pickedItems,
        includeUfopGrade: true
      }
    }
  });
  assert.strictEqual(linkTool.json.result.isError, false);
  assert.ok(linkTool.json.result.structuredContent.importUrl.startsWith("https://vida-academica-ufop.cloud.run/#import="));
  assert.strictEqual(linkTool.json.result.structuredContent.ufopGradeV1.format, "ufopgrade-v1");

  const resRead = await mcpCall({
    jsonrpc: "2.0",
    id: 7,
    method: "resources/read",
    params: { uri: "ufop://catalog/summary" }
  });
  assert.ok(JSON.parse(resRead.json.result.contents[0].text).courseCount >= 1500);

  // Test live UFOP offerings HTTP endpoints (semesters + SSE sync + cached live)
  const semResp = await httpRequest(port, "/api/offerings/semesters");
  assert.strictEqual(semResp.status, 200);
  assert.deepStrictEqual(JSON.parse(semResp.body.toString("utf8")).semesters, ["2026/2", "2026/1"]);

  const sseResp = await httpRequest(port, "/api/offerings/sync?semester=2026/2");
  assert.strictEqual(sseResp.status, 200);
  assert.ok(String(sseResp.headers["content-type"]).includes("text/event-stream"));
  const sseText = sseResp.body.toString("utf8");
  assert.ok(sseText.includes("event: progress") && sseText.includes("event: complete") && sseText.includes("BCC701"));

  const liveResp = await httpRequest(port, "/api/offerings/live?semester=2026/2");
  assert.strictEqual(liveResp.status, 200);
  const liveJson = JSON.parse(liveResp.body.toString("utf8"));
  assert.strictEqual(liveJson.fromCache, true);
  assert.strictEqual(liveJson.catalog.courseCount, 1);
  assert.strictEqual(liveJson.catalog.offerings[0].code, "BCC701");

  // Test MCP stdio transport round-trip
  const stdioResult = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, "mcp", "stdio.mjs")], {
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
      if (stdout.includes("\n")) child.kill();
    });
    child.on("error", reject);
    child.on("close", () => resolve(stdout.trim()));
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 99, method: "ping" }) + "\n");
    child.stdin.end();
  });
  assert.deepStrictEqual(JSON.parse(stdioResult), { jsonrpc: "2.0", id: 99, result: {} });

  console.log(
    `    HTTP server, Live UFOP SSE sync & MCP (Streamable HTTP + stdio) passed all checks! (offerings.json gzipped to ${(gzOfferings.body.length / 1024).toFixed(1)} KB)`
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
}

console.log("\nALL WEB APP CHECKS PASSED!");
