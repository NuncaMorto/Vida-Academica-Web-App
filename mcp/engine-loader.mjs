/* ==========================================================================
   Vida Acadêmica · Carregador Compartilhado dos Motores UFOP para Node/MCP
   Reutiliza 100% os arquivos canônicos de `public/js/` e `public/assets/data/`
   como fonte única da verdade (sem duplicação de regras acadêmicas).
   ========================================================================== */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, "..", "public");

export function createAcademicRuntime({ publicDir = DEFAULT_PUBLIC_DIR, offeringsService = null } = {}) {
  const resolvedPublicDir = path.resolve(publicDir);
  const sandbox = vm.createContext({ globalThis: {} });
  sandbox.globalThis = sandbox;

  const loadScript = (relPath) => {
    const full = path.join(resolvedPublicDir, relPath);
    const code = fs.readFileSync(full, "utf8");
    vm.runInContext(code, sandbox, { filename: relPath });
  };

  loadScript("js/title-case.js");
  loadScript("js/curriculum-engine.js");
  loadScript("js/planner-engine.js");

  const CE = sandbox.VACurriculumEngine;
  const PE = sandbox.VAPlannerEngine;
  const TC = sandbox.VATitleCase;

  const currentMatJson = JSON.parse(
    fs.readFileSync(path.join(resolvedPublicDir, "assets/data/ufop_matrizes_2026_2.json"), "utf8")
  );
  const histMatJson = JSON.parse(
    fs.readFileSync(path.join(resolvedPublicDir, "assets/data/ufop_matrizes_antigas.json"), "utf8")
  );
  const bundledOfferingsJson = JSON.parse(
    fs.readFileSync(path.join(resolvedPublicDir, "assets/data/ufop_ofertas_2026_2.json"), "utf8")
  );

  const matrices = CE.buildAllMatrices(currentMatJson, histMatJson);
  const legacyReferencesIndex = CE.buildLegacyReferencesIndex(histMatJson);
  const bundledCatalog = PE.parseCatalogStrict(bundledOfferingsJson);

  let cachedLiveParsed = null;
  let cachedLiveGeneratedAt = "";

  function getActiveCatalog(semester = "") {
    if (offeringsService) {
      const liveHit = offeringsService.getCachedCatalog(semester);
      if (liveHit?.catalog) {
        const stamp = `${liveHit.catalog.semester}:${liveHit.catalog.generatedAt}`;
        if (cachedLiveParsed && cachedLiveGeneratedAt === stamp) {
          return { catalog: cachedLiveParsed, source: "ufop_live", fetchedAt: liveHit.catalog.generatedAt };
        }
        const parsed = PE.parseCatalogStrict(liveHit.catalog);
        if (parsed && parsed.offerings.length > 0) {
          cachedLiveParsed = parsed;
          cachedLiveGeneratedAt = stamp;
          return { catalog: parsed, source: "ufop_live", fetchedAt: liveHit.catalog.generatedAt };
        }
      }
    }
    return {
      catalog: bundledCatalog,
      source: "bundled",
      fetchedAt: bundledCatalog?.generatedAt || ""
    };
  }

  function resolveMatrix({ matrixId, courseCode, courseName, registrationNumber } = {}) {
    if (matrixId) {
      const cleanId = String(matrixId).trim();
      const exact = matrices.find((m) => m.id === cleanId || (m.legacyIds || []).includes(cleanId));
      if (exact) return exact;
    }
    if (courseCode) {
      const best = CE.resolveBestMatrixForCourse(matrices, courseCode, registrationNumber || "");
      if (best?.matrix) return best.matrix;
    }
    if (courseName) {
      const resolved = CE.resolveMatrixVersion(matrices, {
        courseName,
        registrationNumber: registrationNumber || ""
      });
      if (resolved?.matrix) return resolved.matrix;
    }
    return null;
  }

  return {
    CE,
    PE,
    TC,
    matrices,
    legacyReferencesIndex,
    bundledCatalog,
    offeringsService,
    getActiveCatalog,
    resolveMatrix
  };
}
