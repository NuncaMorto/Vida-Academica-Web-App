/* ==========================================================================
   Vida Acadêmica · Studio de Ferramentas Offline (Grade Dinâmica + Planejamento)
   Zero innerHTML assignments (100% DOM API segura / Firefox AMO compliant).
   ========================================================================== */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const CE = globalThis.VACurriculumEngine;
  const PE = globalThis.VAPlannerEngine;
  const TC = globalThis.VATitleCase;

  // ── DOM Helper (zero innerHTML) ───────────────────────────────────────────
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => {
        if (v === undefined || v === null || v === false) return;
        if (k === "className") node.className = String(v);
        else if (k === "textContent") node.textContent = String(v);
        else if (k === "dataset") {
          Object.entries(v).forEach(([dk, dv]) => {
            if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
          });
        } else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(v));
        }
      });
    }
    children.flat().forEach((child) => {
      if (child === undefined || child === null || child === false) return;
      if (typeof child === "string" || typeof child === "number") {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    });
    return node;
  }

  function svgIcon(size, paths) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    paths.forEach(([tag, attrs]) => {
      const p = document.createElementNS(SVG_NS, tag);
      Object.entries(attrs).forEach(([k, v]) => p.setAttribute(k, String(v)));
      svg.appendChild(p);
    });
    return svg;
  }

  function formatName(raw) {
    return TC ? TC.toSmartTitleCase(raw) : String(raw || "");
  }

  // ── Application State ─────────────────────────────────────────────────────
  const state = {
    settings: { ...VAStorage.DEFAULTS },
    activeTab: location.hash === "#planner" ? "planner" : "grade",

    // Datasets
    matrices: [],
    legacyReferencesIndex: new Map(),
    catalog: null,
    catalogSource: "bundled", // 'bundled' | 'ufop_live' | 'imported'
    catalogFetchedAt: "",
    hasImportedCatalog: false,

    // Grade Dinâmica persisted + UI state
    gradePersisted: {
      selectedMatrixId: "",
      manualRegistration: "",
      layoutMode: window.innerWidth < 768 ? "vertical" : "horizontal",
      completedByMatrix: {}
    },
    gradeSearch: "",
    gradeStatusFilter: "all",
    gradeFeedback: null,
    gradeHighlightCode: null,

    // Planejamento persisted + UI state
    plannerPersisted: {
      activeScenarioId: "plan-principal",
      scenarios: [PE.createDefaultScenario("2026/2")]
    },
    plannerMobilePane: "grid",
    plannerTurno: "all",
    plannerScope: "remaining",
    plannerCatalogFilter: "available",
    plannerDept: "ALL",
    plannerSearch: "",
    plannerSlotFilter: null,
    plannerBlockMode: false,
    plannerExpandedCode: null,
    plannerCatalogLimit: 50,
    plannerCombinations: null,
    plannerComboIndex: 0,
    showMissingOfferings: false
  };

  let toastTimer = null;
  let pendingFileMode = null;
  let lastFocusedBeforeModal = null;
  let activeSyncEventSource = null;

  // ── Cached DOM Elements ───────────────────────────────────────────────────
  const dom = {
    semesterSub: document.getElementById("tools-semester-sub"),
    tabGrade: document.getElementById("tab-grade"),
    tabPlanner: document.getElementById("tab-planner"),
    viewGrade: document.getElementById("view-grade"),
    viewPlanner: document.getElementById("view-planner"),
    loading: document.getElementById("tools-loading"),
    toast: document.getElementById("tools-toast"),
    btnOpenMcp: document.getElementById("btn-open-mcp"),
    btnOpenData: document.getElementById("btn-open-data"),
    btnPaletteTrigger: document.getElementById("btn-palette-trigger"),
    paletteMenu: document.getElementById("tools-palette-menu"),
    btnThemeToggle: document.getElementById("btn-theme-toggle"),

    // Grade Dinâmica
    gradeBadges: document.getElementById("grade-course-badges"),
    gradeTitle: document.getElementById("grade-course-title"),
    gradeMeta: document.getElementById("grade-course-meta"),
    gradePercent: document.getElementById("grade-percent"),
    gradeHours: document.getElementById("grade-hours"),
    gradeCounts: document.getElementById("grade-counts"),
    gradeRemainingPill: document.getElementById("grade-remaining-pill"),
    gradeCacheLabel: document.getElementById("grade-cache-label"),
    gradeProgressFill: document.getElementById("grade-progress-fill"),
    gradeSearch: document.getElementById("grade-search"),
    gradeStatusFilters: document.getElementById("grade-status-filters"),
    filterPillRemaining: document.getElementById("filter-pill-remaining"),
    btnLayoutHoriz: document.getElementById("btn-layout-horizontal"),
    btnLayoutVert: document.getElementById("btn-layout-vertical"),
    btnPlanRemaining: document.getElementById("btn-plan-remaining"),
    btnEditRa: document.getElementById("btn-edit-ra"),
    btnPickMatrix: document.getElementById("btn-pick-matrix"),
    btnClearGrid: document.getElementById("btn-clear-grid"),
    gradeValidityBanner: document.getElementById("grade-validity-banner"),
    gradeFeedback: document.getElementById("grade-feedback"),
    gradeBoard: document.getElementById("grade-board"),
    btnGradeScrollLeft: document.getElementById("btn-grade-scroll-left"),
    btnGradeScrollRight: document.getElementById("btn-grade-scroll-right"),

    // Planejamento
    scenarioSelect: document.getElementById("planner-scenario-select"),
    btnScenarioNew: document.getElementById("btn-scenario-new"),
    btnScenarioDup: document.getElementById("btn-scenario-dup"),
    btnScenarioRename: document.getElementById("btn-scenario-rename"),
    btnScenarioDelete: document.getElementById("btn-scenario-delete"),
    btnMaxHours: document.getElementById("btn-planner-maxhours"),
    hoursLabel: document.getElementById("planner-hours-label"),
    countChip: document.getElementById("planner-count-chip"),
    btnConflicts: document.getElementById("btn-planner-conflicts"),
    conflictsLabel: document.getElementById("planner-conflicts-label"),
    btnSyncUfop: document.getElementById("btn-sync-ufop"),
    btnCombine: document.getElementById("btn-planner-combine"),
    combosBar: document.getElementById("planner-combinations-bar"),
    comboInfo: document.getElementById("planner-combo-info"),
    btnComboPrev: document.getElementById("btn-combo-prev"),
    btnComboNext: document.getElementById("btn-combo-next"),
    btnComboClose: document.getElementById("btn-combo-close"),
    mobileTabs: document.getElementById("planner-mobile-tabs"),
    mobileTabCatalog: document.getElementById("mobile-tab-catalog"),
    plannerWorkspace: document.getElementById("planner-workspace"),
    turnoFilters: document.getElementById("planner-turno-filters"),
    btnBlockMode: document.getElementById("btn-block-mode"),
    btnClearSlotFilter: document.getElementById("btn-clear-slot-filter"),
    timetable: document.getElementById("planner-timetable"),
    plannerSearch: document.getElementById("planner-search"),
    scopeFilters: document.getElementById("planner-scope-filters"),
    scopePillRemaining: document.getElementById("scope-pill-remaining"),
    catalogFilters: document.getElementById("planner-catalog-filters"),
    deptSelect: document.getElementById("planner-dept-select"),
    plannerRemainingBanner: document.getElementById("planner-remaining-banner"),
    catalogStatusLine: document.getElementById("catalog-status-line"),
    catalogList: document.getElementById("planner-catalog-list"),

    // Modal & File Input
    modalBackdrop: document.getElementById("va-modal-backdrop"),
    modalTitle: document.getElementById("va-modal-title"),
    modalClose: document.getElementById("va-modal-close"),
    modalBody: document.getElementById("va-modal-body"),
    modalFooter: document.getElementById("va-modal-footer"),
    fileInput: document.getElementById("va-file-input")
  };

  // ── Toast & Modal ─────────────────────────────────────────────────────────
  function showToast(msg, isWarn = false) {
    dom.toast.textContent = msg;
    dom.toast.classList.toggle("is-warn", Boolean(isWarn));
    dom.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, 3400);
  }

  function getModalFocusables() {
    return Array.from(
      dom.modalBackdrop.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((elNode) => elNode.offsetParent !== null);
  }

  function openModal({ title, bodyNodes, footerNodes }) {
    if (dom.modalBackdrop.hidden) {
      lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    dom.modalTitle.textContent = title;
    dom.modalBody.replaceChildren(...(Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes]).filter(Boolean));
    dom.modalFooter.replaceChildren(...(Array.isArray(footerNodes) ? footerNodes : [footerNodes]).filter(Boolean));
    dom.modalBackdrop.hidden = false;
    requestAnimationFrame(() => {
      const firstInput = dom.modalBody.querySelector("input, select, textarea");
      const target = firstInput || getModalFocusables()[0] || document.getElementById("va-modal-card");
      target?.focus?.();
    });
  }

  function closeModal() {
    if (activeSyncEventSource) {
      try {
        activeSyncEventSource.close();
      } catch (_) {}
      activeSyncEventSource = null;
      dom.btnSyncUfop?.classList.remove("is-syncing");
    }
    dom.modalBackdrop.hidden = true;
    dom.modalBody.replaceChildren();
    dom.modalFooter.replaceChildren();
    if (lastFocusedBeforeModal && document.body.contains(lastFocusedBeforeModal)) {
      lastFocusedBeforeModal.focus();
    }
    lastFocusedBeforeModal = null;
  }

  function closePaletteMenu(restoreFocus = false) {
    if (dom.paletteMenu.hidden) return;
    dom.paletteMenu.hidden = true;
    dom.btnPaletteTrigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) dom.btnPaletteTrigger.focus();
  }

  // ── Theme & Palette Sync ──────────────────────────────────────────────────
  function applyThemeSettings(settings) {
    state.settings = { ...VAStorage.DEFAULTS, ...settings };
    const effective = VAStorage.resolveEffectiveTheme(state.settings.theme);
    const accent = VAStorage.normalizeAccent(state.settings.accent);
    document.documentElement.setAttribute("data-va-enabled", "true");
    document.documentElement.setAttribute("data-va-theme", effective);
    document.documentElement.setAttribute("data-va-accent", accent);
    globalThis.dispatchEvent(new CustomEvent("va:theme-applied", { detail: { theme: effective, accent } }));

    // Update theme icon
    dom.btnThemeToggle.replaceChildren(
      effective === "dark"
        ? svgIcon(16, [
            ["circle", { cx: 12, cy: 12, r: 4 }],
            ["path", { d: "M12 2v2M12 20v2m-7.07-14.93 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" }]
          ])
        : svgIcon(16, [["path", { d: "M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" }]])
    );

    // Render palette options
    dom.paletteMenu.replaceChildren();
    VAStorage.PALETTES.forEach((pal) => {
      const selected = pal.id === accent;
      const swatch = el("span", { className: "tools-swatch" });
      swatch.style.backgroundColor = effective === "dark" ? pal.darkSwatch : pal.swatch;
      const opt = el(
        "button",
        {
          type: "button",
          className: "tools-palette-option",
          role: "option",
          "aria-selected": selected ? "true" : "false",
          onClick: async () => {
            closePaletteMenu(true);
            await VAStorage.updateSettings({ accent: pal.id });
          }
        },
        swatch,
        el("span", { textContent: pal.label }),
        selected ? el("span", { className: "tools-check", textContent: "✓" }) : null
      );
      dom.paletteMenu.appendChild(opt);
    });
  }

  // ── Data Helpers ──────────────────────────────────────────────────────────
  function getEffectiveRegistration() {
    return String(state.gradePersisted.manualRegistration || "").trim();
  }

  function getActiveMatrix() {
    if (state.matrices.length === 0) return null;
    const id = state.gradePersisted.selectedMatrixId;
    return (
      state.matrices.find((m) => m.id === id || (m.legacyIds || []).includes(id)) ||
      state.matrices[0]
    );
  }

  function getCompletedCodesForMatrix(matrix) {
    if (!matrix) return [];
    const map = state.gradePersisted.completedByMatrix || {};
    let raw = map[matrix.id];
    if (!raw && Array.isArray(matrix.legacyIds)) {
      for (const lid of matrix.legacyIds) {
        if (Array.isArray(map[lid])) {
          raw = map[lid];
          break;
        }
      }
    }
    return CE.sanitizeCompleted(matrix, Array.isArray(raw) ? raw : []);
  }

  function formatShortTimestamp(iso) {
    if (!iso) return "";
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return "";
      const dd = String(dt.getDate()).padStart(2, "0");
      const mm = String(dt.getMonth() + 1).padStart(2, "0");
      const hh = String(dt.getHours()).padStart(2, "0");
      const min = String(dt.getMinutes()).padStart(2, "0");
      return `${dd}/${mm} ${hh}:${min}`;
    } catch (_) {
      return "";
    }
  }

  function updateSemesterSubtitle() {
    const sem = state.catalog?.semester || "2026/2";
    if (state.catalogSource === "ufop_live") {
      const stamp = formatShortTimestamp(state.catalogFetchedAt);
      dom.semesterSub.textContent = stamp
        ? `UFOP · ${sem} · Ao vivo (${stamp})`
        : `UFOP · ${sem} · Atualizado da UFOP`;
    } else if (state.catalogSource === "imported") {
      dom.semesterSub.textContent = `UFOP · Semestre ${sem} (Importado)`;
    } else {
      dom.semesterSub.textContent = `UFOP · Semestre ${sem}`;
    }
  }

  function updateCacheIndicator(customTimeIso) {
    if (!dom.gradeCacheLabel) return;
    const stamp = formatShortTimestamp(customTimeIso || VAStorage.readCacheMeta?.().updatedAt);
    dom.gradeCacheLabel.textContent = stamp ? `Salvo no navegador · ${stamp}` : "Salvo no navegador";
  }

  async function saveUiPrefs() {
    await VAStorage.saveToolData("uiPrefs", {
      activeTab: state.activeTab,
      gradeStatusFilter: state.gradeStatusFilter,
      plannerScope: state.plannerScope,
      plannerCatalogFilter: state.plannerCatalogFilter,
      plannerTurno: state.plannerTurno,
      plannerDept: state.plannerDept
    });
  }

  function syncFilterPillsUI() {
    dom.gradeStatusFilters?.querySelectorAll("button[data-status]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.status === state.gradeStatusFilter)
    );
    dom.scopeFilters?.querySelectorAll("button[data-scope]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.scope === state.plannerScope)
    );
    dom.catalogFilters?.querySelectorAll("button[data-cfilter]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.cfilter === state.plannerCatalogFilter)
    );
    dom.turnoFilters?.querySelectorAll("button[data-turno]").forEach((b) =>
      b.classList.toggle("is-active", b.dataset.turno === state.plannerTurno)
    );
  }

  async function saveGradeState() {
    const res = await VAStorage.saveToolData("dynamicGrid", state.gradePersisted);
    if (res && res.ok === false) {
      showToast("Não foi possível salvar no armazenamento local do navegador.", true);
    } else {
      updateCacheIndicator(new Date().toISOString());
    }
  }

  function getActiveScenario() {
    const list = state.plannerPersisted.scenarios || [];
    if (list.length === 0) {
      const def = PE.createDefaultScenario(state.catalog?.semester || "2026/2");
      state.plannerPersisted.scenarios = [def];
      state.plannerPersisted.activeScenarioId = def.id;
      return def;
    }
    return list.find((s) => s.id === state.plannerPersisted.activeScenarioId) || list[0];
  }

  function updateActiveScenario(mutatedScenario) {
    state.plannerPersisted.scenarios = (state.plannerPersisted.scenarios || []).map((s) =>
      s.id === mutatedScenario.id ? mutatedScenario : s
    );
    state.plannerCombinations = null;
    savePlannerState();
  }

  async function savePlannerState() {
    const payload = {
      activeScenarioId: state.plannerPersisted.activeScenarioId,
      scenarios: state.plannerPersisted.scenarios
    };
    const res = await VAStorage.saveToolData("planner", payload);
    if (res && res.ok === false) {
      showToast("Espaço de armazenamento local esgotado ao salvar o planejamento.", true);
    } else {
      updateCacheIndicator(new Date().toISOString());
    }
  }

  // ── Tab Switching ─────────────────────────────────────────────────────────
  function setActiveTab(tab, persistPref = true) {
    state.activeTab = tab === "planner" ? "planner" : "grade";
    dom.tabGrade.setAttribute("aria-selected", state.activeTab === "grade" ? "true" : "false");
    dom.tabPlanner.setAttribute("aria-selected", state.activeTab === "planner" ? "true" : "false");
    dom.viewGrade.hidden = state.activeTab !== "grade";
    dom.viewPlanner.hidden = state.activeTab !== "planner";
    if (!location.hash.startsWith("#import=") && location.hash !== `#${state.activeTab}`) {
      history.replaceState(null, "", `#${state.activeTab}`);
    }
    syncFilterPillsUI();
    if (persistPref) saveUiPrefs();
    if (state.activeTab === "grade") {
      renderGradeView();
    } else {
      renderPlannerView();
    }
  }

  // ==========================================================================
  // RENDER: ABA 1 — GRADE DINÂMICA
  // ==========================================================================

  function renderGradeView() {
    const matrix = getActiveMatrix();
    if (!matrix) return;

    const completed = getCompletedCodesForMatrix(matrix);
    const statuses = CE.evaluateAllStatuses(matrix, completed);
    const statusByCode = new Map(statuses.map((s) => [CE.normalizeCode(s.code), s]));
    const summary = CE.summarize(matrix, completed);
    const remaining = CE.getRemainingCourses(matrix, completed);
    const effectiveReg = getEffectiveRegistration();
    const studentEntryTerm = effectiveReg ? CE.parseSemesterTerm(effectiveReg) : null;
    const isCompatibleEntry = studentEntryTerm && CE.isTermWithinMatrixValidity(studentEntryTerm, matrix);

    dom.btnEditRa.textContent = studentEntryTerm
      ? `RA · ${CE.formatTermLabel(studentEntryTerm)}`
      : "Informar RA";

    // Badges
    const badges = [
      el("span", { className: "badge-va", textContent: matrix.courseCode }),
      el("span", { className: "badge-va is-muted", textContent: matrix.curriculumLabel }),
      el("span", { className: "badge-va is-muted", textContent: `Vigência ${CE.formatValidityLabel(matrix)}` })
    ];
    if (matrix.campus) {
      badges.push(el("span", { className: "badge-va is-muted", textContent: matrix.campus }));
    }
    if (studentEntryTerm) {
      badges.push(
        el("span", {
          className: "badge-va " + (isCompatibleEntry ? "is-success" : "is-warn"),
          textContent: isCompatibleEntry
            ? `Compatível com ingresso ${CE.formatTermLabel(studentEntryTerm)}`
            : `Ingresso ${CE.formatTermLabel(studentEntryTerm)} fora desta vigência`
        })
      );
    }
    dom.gradeBadges.replaceChildren(...badges);

    // Validity mismatch banner (suggest matching matrix or official legacy references)
    if (studentEntryTerm && !isCompatibleEntry) {
      const betterMatch = CE.resolveBestMatrixForCourse(state.matrices, matrix.courseCode, effectiveReg);
      const hasBetterLocal = betterMatch?.matrix && betterMatch.matrix.id !== matrix.id && betterMatch.isExactVersionMatch;
      const legacyRefs = CE.getLegacyReferencesForCourse(state.legacyReferencesIndex, matrix.courseCode, studentEntryTerm);
      const bannerNodes = [];

      if (hasBetterLocal) {
        bannerNodes.push(
          el("div", null,
            el("strong", { textContent: `Matriz compatível encontrada para ingresso ${CE.formatTermLabel(studentEntryTerm)}: ` }),
            `${betterMatch.matrix.curriculumLabel} (Vigência ${CE.formatValidityLabel(betterMatch.matrix)}).`
          ),
          el("div", { className: "grade-validity-links" },
            el("button", {
              type: "button",
              className: "btn-primary-va btn-sm",
              textContent: `Trocar para ${betterMatch.matrix.curriculumLabel}`,
              onClick: async () => {
                state.gradePersisted.selectedMatrixId = betterMatch.matrix.id;
                state.gradeFeedback = null;
                await saveGradeState();
                showToast(`Matriz atualizada para ${betterMatch.matrix.curriculumLabel}.`);
                renderGradeView();
              }
            })
          )
        );
      } else {
        bannerNodes.push(
          el("div", null,
            el("strong", { textContent: `Atenção à vigência curricular: ` }),
            `seu ingresso (${CE.formatTermLabel(studentEntryTerm)}) é anterior à vigência desta matriz (${CE.formatValidityLabel(matrix)}). ` +
            (legacyRefs.length > 0
              ? "Consulte abaixo as referências oficiais do currículo anterior:"
              : "Use 'Trocar curso / matriz' para verificar outras versões disponíveis.")
          )
        );
        if (legacyRefs.length > 0) {
          bannerNodes.push(
            el(
              "div",
              { className: "grade-validity-links" },
              legacyRefs.slice(0, 3).map((ref) =>
                el("a", {
                  className: "grade-validity-link",
                  href: ref.url,
                  target: "_blank",
                  rel: "noopener noreferrer",
                  title: ref.details || ref.entryRuleSummary,
                  textContent: `${ref.versionTitle}${ref.entryRuleSummary ? " · " + ref.entryRuleSummary : ""} ↗`
                })
              )
            )
          );
        }
      }

      dom.gradeValidityBanner.replaceChildren(...bannerNodes);
      dom.gradeValidityBanner.hidden = false;
    } else {
      dom.gradeValidityBanner.hidden = true;
    }

    dom.gradeTitle.textContent = matrix.courseName;
    dom.gradeMeta.textContent =
      `${matrix.totalPeriods} períodos · ${matrix.totalGridHours}h em disciplinas` +
      (matrix.requiredActivitiesHours > 0
        ? ` + ${matrix.requiredActivitiesHours}h em atividades (total ${matrix.totalCourseHours}h)`
        : "");

    dom.gradePercent.textContent = `${summary.completionPercent}%`;
    dom.gradeHours.textContent = `${summary.completedHours}h / ${summary.totalGridHours}h na grade`;
    dom.gradeCounts.textContent = `${summary.completedCount} / ${summary.totalCount} disciplinas`;
    if (dom.gradeRemainingPill) {
      dom.gradeRemainingPill.textContent =
        remaining.remainingCount === 0
          ? "Grade 100% concluída!"
          : `Faltam ${remaining.remainingCount} disciplina${remaining.remainingCount === 1 ? "" : "s"} · ${remaining.remainingHours}h`;
    }
    if (dom.filterPillRemaining) {
      dom.filterPillRemaining.textContent = `Faltam cursar (${remaining.remainingCount})`;
    }
    dom.gradeProgressFill.style.width = `${summary.completionPercent}%`;
    updateCacheIndicator();

    // Layout toggle buttons
    const layout = state.gradePersisted.layoutMode === "vertical" ? "vertical" : "horizontal";
    dom.btnLayoutHoriz.classList.toggle("is-active", layout === "horizontal");
    dom.btnLayoutVert.classList.toggle("is-active", layout === "vertical");
    dom.gradeBoard.className = `grade-board is-${layout}`;

    // Feedback banner
    if (state.gradeFeedback) {
      dom.gradeFeedback.textContent = state.gradeFeedback.message;
      dom.gradeFeedback.classList.toggle("is-blocked", Boolean(state.gradeFeedback.isBlocked));
      dom.gradeFeedback.hidden = false;
    } else {
      dom.gradeFeedback.hidden = true;
    }

    // Highlight chain for hovered/selected course
    const rels = state.gradeHighlightCode
      ? CE.getCourseRelationships(matrix, state.gradeHighlightCode)
      : null;

    const searchNorm = CE.stripDiacriticsLower(state.gradeSearch.trim());
    const periodMap = new Map();
    matrix.courses.forEach((course) => {
      if (!periodMap.has(course.period)) periodMap.set(course.period, []);
      periodMap.get(course.period).push(course);
    });

    const columns = [];
    summary.periods.forEach((pInfo) => {
      const periodCourses = (periodMap.get(pInfo.period) || []).filter((c) => {
        const st = statusByCode.get(CE.normalizeCode(c.code))?.status || "LOCKED";
        if (state.gradeStatusFilter === "REMAINING") {
          if (st === "COMPLETED") return false;
        } else if (state.gradeStatusFilter !== "all" && st !== state.gradeStatusFilter) {
          return false;
        }
        if (searchNorm) {
          const hay = CE.stripDiacriticsLower(`${c.code} ${c.name}`);
          if (!hay.includes(searchNorm)) return false;
        }
        return true;
      });

      if (periodCourses.length === 0 && (searchNorm || state.gradeStatusFilter !== "all")) {
        return;
      }

      const completeBtn = el("button", {
        type: "button",
        className: "period-complete-btn",
        textContent: pInfo.completedCount === pInfo.totalCount ? "Concluído ✓" : "Concluir",
        title: `Marcar disciplinas liberadas do ${pInfo.period}º período`,
        onClick: () => handleCompletePeriodPrompt(matrix, pInfo.period, completed)
      });

      const miniFill = el("div", { className: "period-mini-fill" });
      miniFill.style.width = `${pInfo.completionPercent}%`;

      const courseCards = periodCourses.map((course) => {
        const normCode = CE.normalizeCode(course.code);
        const evalSt = statusByCode.get(normCode) || { status: "LOCKED", missingPrerequisites: [], missingHours: 0 };
        const isPrereq = rels?.allPrereqs.has(normCode);
        const isDep = rels?.allDependents.has(normCode);

        let metaText = "";
        if (evalSt.status === "COMPLETED") {
          metaText = "✓ Concluída";
        } else if (evalSt.status === "AVAILABLE") {
          metaText = course.isElective ? "Optativa / Eletiva · Liberada" : "Disponível para cursar";
        } else {
          const parts = [];
          if (evalSt.missingPrerequisites.length > 0) {
            parts.push("Falta: " + evalSt.missingPrerequisites.slice(0, 4).join(", ") + (evalSt.missingPrerequisites.length > 4 ? "…" : ""));
          }
          if (evalSt.missingHours > 0) {
            parts.push(`+${evalSt.missingHours}h mín.`);
          }
          metaText = "🔒 " + (parts.join(" · ") || "Bloqueada");
        }

        const card = el(
          "button",
          {
            type: "button",
            className:
              `course-node-card status-${evalSt.status}` +
              (isPrereq ? " is-prereq-highlight" : "") +
              (isDep ? " is-dependent-highlight" : ""),
            onClick: () => handleToggleCourse(matrix, course.code, completed),
            onMouseenter: () => {
              if (state.gradeHighlightCode !== normCode) {
                state.gradeHighlightCode = normCode;
                applyCourseHighlightClasses(matrix);
              }
            },
            onMouseleave: () => {
              if (state.gradeHighlightCode !== null) {
                state.gradeHighlightCode = null;
                applyCourseHighlightClasses(matrix);
              }
            },
            dataset: { code: normCode }
          },
          el(
            "div",
            { className: "course-node-top" },
            el("span", { className: "course-node-code", textContent: course.code }),
            el("span", { className: "course-node-hours", textContent: `${course.workloadHours}h` })
          ),
          el("span", { className: "course-node-name", textContent: formatName(course.name) }),
          el("span", { className: "course-node-meta", textContent: metaText })
        );
        return card;
      });

      const col = el(
        "article",
        { className: "period-column" },
        el(
          "div",
          { className: "period-header" },
          el(
            "div",
            null,
            el("div", { className: "period-title", textContent: `${pInfo.period}º Período` }),
            el("div", {
              className: "period-sub",
              textContent: `${pInfo.completedCount}/${pInfo.totalCount} · ${pInfo.completedHours}h/${pInfo.totalHours}h`
            })
          ),
          completeBtn
        ),
        el("div", { className: "period-mini-bar" }, miniFill),
        el("div", { className: "period-courses" }, courseCards)
      );

      columns.push(col);
    });

    if (columns.length === 0) {
      dom.gradeBoard.replaceChildren(
        el("div", { className: "empty-state", textContent: "Nenhuma disciplina encontrada para esse filtro." })
      );
    } else {
      dom.gradeBoard.replaceChildren(...columns);
    }
    requestAnimationFrame(updateGradeScrollButtons);
  }

  function updateGradeScrollButtons() {
    if (!dom.gradeBoard || !dom.btnGradeScrollLeft || !dom.btnGradeScrollRight) return;
    const isHorizontal = dom.gradeBoard.classList.contains("is-horizontal");
    if (!isHorizontal) {
      dom.btnGradeScrollLeft.hidden = true;
      dom.btnGradeScrollRight.hidden = true;
      return;
    }
    const maxScroll = dom.gradeBoard.scrollWidth - dom.gradeBoard.clientWidth;
    if (maxScroll <= 8) {
      dom.btnGradeScrollLeft.hidden = true;
      dom.btnGradeScrollRight.hidden = true;
      return;
    }
    dom.btnGradeScrollLeft.hidden = dom.gradeBoard.scrollLeft <= 6;
    dom.btnGradeScrollRight.hidden = dom.gradeBoard.scrollLeft >= maxScroll - 6;
  }

  function applyCourseHighlightClasses(matrix) {
    const rels = state.gradeHighlightCode
      ? CE.getCourseRelationships(matrix, state.gradeHighlightCode)
      : null;
    dom.gradeBoard.querySelectorAll(".course-node-card").forEach((card) => {
      const code = card.dataset.code || "";
      card.classList.toggle("is-prereq-highlight", Boolean(rels?.allPrereqs.has(code)));
      card.classList.toggle("is-dependent-highlight", Boolean(rels?.allDependents.has(code)));
    });
  }

  async function handleToggleCourse(matrix, code, currentCompleted) {
    const res = CE.toggleCourse(matrix, code, currentCompleted);
    if (res.action === "MARKED_COMPLETED") {
      state.gradePersisted.completedByMatrix[matrix.id] = res.updatedCompletedCodes;
      state.gradeFeedback = null;
      await saveGradeState();
      renderGradeView();
    } else if (res.action === "UNMARKED_WITH_CASCADE") {
      state.gradePersisted.completedByMatrix[matrix.id] = res.updatedCompletedCodes;
      if (res.cascadeRemovedCodes.length > 0) {
        state.gradeFeedback = {
          message: `Desmarcada com ${res.cascadeRemovedCodes.length} dependente(s) em cascata: ${res.cascadeRemovedCodes.join(", ")}`,
          isBlocked: false
        };
      } else {
        state.gradeFeedback = null;
      }
      await saveGradeState();
      renderGradeView();
    } else if (res.action === "BLOCKED_BY_PREREQUISITES") {
      const parts = [];
      if (res.missingPrerequisites.length > 0) {
        parts.push(res.missingPrerequisites.join(", "));
      }
      if (res.missingHours > 0) {
        parts.push(`${res.missingHours}h mínimas pendentes`);
      }
      state.gradeFeedback = {
        message: `Bloqueada (${code}) · Conclua primeiro: ${parts.join(" e ") || "pré-requisitos pendentes"}`,
        isBlocked: true
      };
      renderGradeView();
    }
  }

  function handleCompletePeriodPrompt(matrix, period, currentCompleted) {
    const preview = CE.completePeriod(matrix, period, currentCompleted);
    if (preview.newlyCompletedCodes.length === 0) {
      if (preview.blockedCodes.length > 0) {
        state.gradeFeedback = {
          message: `Nenhuma disciplina liberada no ${period}º período (${preview.blockedCodes.length} bloqueada(s) por pré-requisitos).`,
          isBlocked: true
        };
      } else {
        showToast(`O ${period}º período já está 100% concluído!`);
      }
      renderGradeView();
      return;
    }

    const body = [
      el("p", {
        textContent: `Marcar ${preview.newlyCompletedCodes.length} disciplina(s) disponível(is) do ${period}º período como concluída(s):`
      }),
      el(
        "div",
        { className: "pill-group" },
        preview.newlyCompletedCodes.map((c) => el("span", { className: "badge-va is-success", textContent: c }))
      )
    ];

    if (preview.blockedCodes.length > 0) {
      body.push(
        el("p", {
          textContent: `Continuarão bloqueadas por pré-requisitos (${preview.blockedCodes.length}): ${preview.blockedCodes.join(", ")}`
        })
      );
    }

    openModal({
      title: `Concluir ${period}º Período`,
      bodyNodes: body,
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal }),
        el("button", {
          type: "button",
          className: "btn-primary-va",
          textContent: "Confirmar conclusão",
          onClick: async () => {
            state.gradePersisted.completedByMatrix[matrix.id] = preview.updatedCompletedCodes;
            state.gradeFeedback = null;
            await saveGradeState();
            closeModal();
            showToast(`${preview.newlyCompletedCodes.length} disciplina(s) marcada(s) no ${period}º período.`);
            renderGradeView();
          }
        })
      ]
    });
  }

  function openEditRaModal() {
    const currentReg = getEffectiveRegistration();
    const input = el("input", {
      type: "text",
      className: "va-input",
      placeholder: "Ex: 24.2.1165 ou 2024/2",
      value: currentReg,
      autocomplete: "off"
    });

    const submitRa = async () => {
      const val = input.value.trim();
      if (val && !CE.parseSemesterTerm(val)) {
        showToast("Formato inválido. Use algo como 24.2.1165 ou 2024/2.", true);
        return;
      }
      state.gradePersisted.manualRegistration = val;
      const active = getActiveMatrix();
      let switchedMsg = "";
      if (active && val) {
        const best = CE.resolveBestMatrixForCourse(state.matrices, active.courseCode, val);
        if (best?.matrix && best.matrix.id !== active.id && best.isExactVersionMatch) {
          state.gradePersisted.selectedMatrixId = best.matrix.id;
          state.gradeFeedback = null;
          switchedMsg = ` Matriz ajustada para ${best.matrix.curriculumLabel}.`;
        }
      }
      await saveGradeState();
      closeModal();
      const term = CE.parseSemesterTerm(val);
      showToast(
        term
          ? `Ingresso ${CE.formatTermLabel(term)} salvo!${switchedMsg}`
          : "RA removido."
      );
      if (state.activeTab === "grade") renderGradeView();
      else renderPlannerView();
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitRa();
      }
    });

    const footer = [
      el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal })
    ];
    if (state.gradePersisted.manualRegistration) {
      footer.push(
        el("button", {
          type: "button",
          className: "btn-ghost-va",
          textContent: "Limpar RA",
          onClick: async () => {
            state.gradePersisted.manualRegistration = "";
            state.gradeFeedback = null;
            await saveGradeState();
            closeModal();
            showToast("RA removido.");
            if (state.activeTab === "grade") renderGradeView();
            else renderPlannerView();
          }
        })
      );
    }
    footer.push(
      el("button", {
        type: "button",
        className: "btn-primary-va",
        textContent: "Salvar RA",
        onClick: submitRa
      })
    );

    openModal({
      title: "Matrícula (RA) e Vigência Curricular",
      bodyNodes: [
        el("p", {
          textContent:
            "Informe sua matrícula da UFOP (ex.: 24.2.1165) ou período de ingresso (ex.: 2024/2). Usamos apenas localmente no seu navegador para selecionar a versão correta da matriz do seu curso."
        }),
        input
      ],
      footerNodes: footer
    });
  }

  function openMatrixPickerModal() {
    const active = getActiveMatrix();
    const effectiveReg = getEffectiveRegistration();
    const studentEntryTerm = effectiveReg ? CE.parseSemesterTerm(effectiveReg) : null;

    const input = el("input", {
      type: "search",
      className: "va-input",
      placeholder: "Filtrar por curso, código, campus ou ano (ex: AUT, BCC, Direito, Ouro Preto)...",
      autocomplete: "off"
    });
    const listWrap = el("div", { className: "matrix-picker-list" });

    function renderList() {
      const matches = CE.searchMatrices(state.matrices, input.value);
      listWrap.replaceChildren();
      if (matches.length === 0) {
        listWrap.appendChild(el("div", { className: "empty-state", textContent: "Nenhuma matriz encontrada." }));
        return;
      }
      matches.forEach((m) => {
        const isSelected = active && m.id === active.id;
        const isEntryMatch = studentEntryTerm && CE.isTermWithinMatrixValidity(studentEntryTerm, m);
        const item = el(
          "button",
          {
            type: "button",
            className: "matrix-picker-item" + (isSelected ? " is-selected" : ""),
            onClick: async () => {
              state.gradePersisted.selectedMatrixId = m.id;
              state.gradeFeedback = null;
              await saveGradeState();
              closeModal();
              showToast(`Matriz selecionada: ${m.courseName} (${m.curriculumLabel})`);
              if (state.activeTab === "grade") {
                renderGradeView();
              } else {
                renderPlannerView();
              }
            }
          },
          el(
            "div",
            { className: "matrix-picker-item-top" },
            el("strong", { textContent: `${m.courseName} (${m.courseCode})` }),
            el(
              "span",
              {
                className: "badge-va" + (isEntryMatch ? " is-success" : " is-muted"),
                textContent: isEntryMatch ? `Seu ingresso · ${CE.formatValidityLabel(m)}` : CE.formatValidityLabel(m)
              }
            )
          ),
          el("span", {
            className: "offering-sub",
            textContent: `${m.curriculumLabel} · ${m.campus || "UFOP"} · ${m.courses.length} disciplinas (${m.totalGridHours}h)`
          })
        );
        listWrap.appendChild(item);
      });
    }

    input.addEventListener("input", renderList);
    renderList();

    openModal({
      title: `Escolher Curso e Matriz (${state.matrices.length} versões)`,
      bodyNodes: [
        studentEntryTerm
          ? el("div", {
              className: "badge-va is-success",
              textContent: `Ingresso ativo: ${effectiveReg} (${CE.formatTermLabel(studentEntryTerm)})`
            })
          : null,
        input,
        listWrap
      ],
      footerNodes: [
        el("button", {
          type: "button",
          className: "btn-ghost-va",
          textContent: studentEntryTerm ? "Editar RA" : "Informar RA",
          onClick: () => openEditRaModal()
        }),
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
    requestAnimationFrame(() => input.focus());
  }

  // ==========================================================================
  // RENDER: ABA 2 — PLANEJAMENTO DE SEMESTRE
  // ==========================================================================

  function populateDepartmentsSelect(scopeContext) {
    const allDepts = state.catalog?.departments || [];
    const restrictToCourse =
      scopeContext &&
      state.plannerScope !== "facultatives" &&
      scopeContext.courseDepartments.size > 0;
    const depts = restrictToCourse
      ? allDepts.filter((d) => scopeContext.courseDepartments.has(PE.normalizeCode(d.code)))
      : allDepts;

    const labelAll = restrictToCourse
      ? `Departamentos do curso (${depts.length})`
      : `Todos os departamentos (${depts.length})`;

    dom.deptSelect.replaceChildren(el("option", { value: "ALL", textContent: labelAll }));
    depts.forEach((d) => {
      dom.deptSelect.appendChild(
        el("option", { value: d.code, textContent: `${d.code} · ${formatName(d.name)}` })
      );
    });
    if (state.plannerDept !== "ALL" && !depts.some((d) => d.code === state.plannerDept)) {
      state.plannerDept = "ALL";
    }
    dom.deptSelect.value = state.plannerDept;
  }

  function renderPlannerView() {
    if (!state.catalog) return;
    const scenario = getActiveScenario();
    const offerings = state.catalog.offerings || [];
    const activeMatrix = getActiveMatrix();
    const completedCodes = getCompletedCodesForMatrix(activeMatrix);

    const occupancy = PE.getPlanOccupancy(scenario, offerings);
    const conflicts = PE.getConflicts(occupancy);
    const totalHours = PE.computeTotalWeeklyHours(scenario, offerings);

    // Scenario selector
    dom.scenarioSelect.replaceChildren();
    (state.plannerPersisted.scenarios || []).forEach((sc) => {
      dom.scenarioSelect.appendChild(el("option", { value: sc.id, textContent: sc.name }));
    });
    dom.scenarioSelect.value = scenario.id;
    dom.btnScenarioDelete.disabled = (state.plannerPersisted.scenarios || []).length <= 1;

    // Metrics
    dom.hoursLabel.textContent = `${totalHours}h / ${scenario.maxHours}h sem`;
    dom.btnMaxHours.classList.toggle("is-over", totalHours > scenario.maxHours);
    dom.countChip.textContent =
      scenario.items.length === 1 ? "1 disciplina" : `${scenario.items.length} disciplinas`;

    if (conflicts.length > 0) {
      dom.conflictsLabel.textContent =
        conflicts.length === 1 ? "1 conflito" : `${conflicts.length} conflitos`;
      dom.btnConflicts.hidden = false;
    } else {
      dom.btnConflicts.hidden = true;
    }

    // Combinations bar
    if (Array.isArray(state.plannerCombinations) && state.plannerCombinations.length > 0) {
      dom.comboInfo.textContent = `Combinação sem conflito ${state.plannerComboIndex + 1} de ${state.plannerCombinations.length}`;
      dom.combosBar.hidden = false;
    } else {
      dom.combosBar.hidden = true;
    }

    // Mobile subtabs
    dom.plannerWorkspace.setAttribute("data-mobile-pane", state.plannerMobilePane);
    dom.mobileTabs.querySelectorAll(".mobile-subtab").forEach((btn) => {
      const active = btn.dataset.subtab === state.plannerMobilePane;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    // Block mode & slot filter chip
    dom.btnBlockMode.setAttribute("aria-pressed", state.plannerBlockMode ? "true" : "false");
    if (state.plannerSlotFilter) {
      dom.btnClearSlotFilter.textContent = `Horário: ${PE.dayLabel(state.plannerSlotFilter.day)} ${state.plannerSlotFilter.time} ×`;
      dom.btnClearSlotFilter.hidden = false;
    } else {
      dom.btnClearSlotFilter.hidden = true;
    }

    renderPlannerTimetable(scenario, occupancy);
    renderPlannerCatalog(scenario, offerings, occupancy, activeMatrix, completedCodes);
  }

  function renderPlannerTimetable(scenario, occupancy) {
    const blockedSet = new Set(scenario.blockedSlots || []);
    const hasSaturday = Array.from(occupancy.keys()).some((k) => k.startsWith("SAB_"));
    const days = hasSaturday ? [...PE.DAYS, { key: "SAB", label: "Sáb", dayOfWeek: 6 }] : PE.DAYS;
    const slots = PE.visibleSlots(state.plannerTurno);

    dom.timetable.style.gridTemplateColumns = `56px repeat(${days.length}, minmax(0, 1fr))`;
    const nodes = [el("div", { className: "tt-head", textContent: "Hora" })];
    days.forEach((d) => nodes.push(el("div", { className: "tt-head", textContent: d.label })));

    slots.forEach((slot) => {
      nodes.push(
        el(
          "div",
          { className: "tt-time" },
          el("span", { textContent: slot.time }),
          el("span", { className: "tt-time-end", textContent: slot.end })
        )
      );

      days.forEach((day) => {
        const key = PE.slotKey(day.key, slot.time);
        const entries = occupancy.get(key) || [];
        const isBlocked = blockedSet.has(key);
        const isFiltered =
          state.plannerSlotFilter &&
          state.plannerSlotFilter.day === day.key &&
          state.plannerSlotFilter.time === slot.time;

        let cls = "tt-cell";
        const cellChildren = [];

        if (entries.length > 1) {
          cls += " is-conflict";
          cellChildren.push(
            el("span", { className: "tt-cell-code", textContent: `${entries.length} aulas` }),
            el("span", {
              className: "tt-cell-sub",
              textContent: entries.map((e) => e.item.code).slice(0, 2).join(" × ")
            })
          );
        } else if (entries.length === 1) {
          const entry = entries[0];
          const isEnrolled = entry.item.status === "ENROLLED";
          cls += isEnrolled ? " is-enrolled" : " is-planned";
          cellChildren.push(
            el("span", {
              className: "tt-cell-code",
              textContent: (isEnrolled ? "🔒 " : "") + entry.item.code
            }),
            el("span", { className: "tt-cell-sub", textContent: `T.${entry.turma.label}` })
          );
        } else if (isBlocked) {
          cls += " is-blocked";
          cellChildren.push(el("span", { textContent: "Bloq." }));
        }

        if (isFiltered) cls += " is-slot-filtered";

        nodes.push(
          el(
            "button",
            {
              type: "button",
              className: cls,
              title:
                entries.length > 0
                  ? entries.map((e) => `${e.item.code} (${e.turma.label})`).join(" / ")
                  : state.plannerBlockMode
                  ? `Clique para ${isBlocked ? "desbloquear" : "bloquear"} ${day.label} ${slot.time}`
                  : `Clique para filtrar turmas em ${day.label} ${slot.time}`,
              onClick: () => handleTimetableCellClick(scenario, day.key, slot.time, entries)
            },
            cellChildren
          )
        );
      });
    });

    dom.timetable.replaceChildren(...nodes);
  }

  function handleTimetableCellClick(scenario, dayKey, time, entries) {
    if (entries.length > 1) {
      openConflictModal(scenario, dayKey, time, entries);
      return;
    }
    if (entries.length === 1) {
      openTurmaDetailModal(scenario, entries[0]);
      return;
    }
    if (state.plannerBlockMode) {
      const { scenario: next, isNowBlocked } = PE.toggleBlockedSlot(scenario, dayKey, time);
      updateActiveScenario(next);
      showToast(`${PE.dayLabel(dayKey)} ${time} ${isNowBlocked ? "bloqueado" : "liberado"}.`);
      renderPlannerView();
      return;
    }
    // Toggle slot filter
    if (
      state.plannerSlotFilter &&
      state.plannerSlotFilter.day === dayKey &&
      state.plannerSlotFilter.time === time
    ) {
      state.plannerSlotFilter = null;
    } else {
      state.plannerSlotFilter = { day: dayKey, time };
      if (window.innerWidth <= 980) {
        state.plannerMobilePane = "catalog";
      }
    }
    state.plannerCatalogLimit = 50;
    renderPlannerView();
  }

  function renderPlannerCatalog(scenario, offerings, occupancy, activeMatrix, completedCodes) {
    const scopeContext = PE.buildCourseScopeContext(activeMatrix);
    populateDepartmentsSelect(scopeContext);

    const remainingSummary = PE.summarizeRemainingVsOfferings(
      activeMatrix,
      completedCodes,
      offerings,
      scenario.items
    );

    if (dom.scopePillRemaining) {
      dom.scopePillRemaining.textContent = `Faltam cursar (${remainingSummary.totalRemainingMandatory})`;
    }

    if (dom.plannerRemainingBanner) {
      if (activeMatrix && remainingSummary.totalRemainingMandatory > 0) {
        const missingCount = remainingSummary.notOffered.length;
        const summaryText =
          `Grade (${activeMatrix.courseCode}): faltam ${remainingSummary.totalRemainingMandatory} obrigatórias · ` +
          `${remainingSummary.offeredAvailable.length} liberadas` +
          (remainingSummary.inPlan.length > 0 ? ` · ${remainingSummary.inPlan.length} no plano` : "") +
          (remainingSummary.offeredBlocked.length > 0 ? ` · ${remainingSummary.offeredBlocked.length} bloqueadas` : "") +
          (missingCount > 0 ? ` · ${missingCount} sem oferta agora` : "");

        const bannerChildren = [
          el(
            "div",
            { className: "planner-remaining-banner-top" },
            el("span", { textContent: summaryText }),
            missingCount > 0
              ? el("button", {
                  type: "button",
                  className: "catalog-course-btn",
                  textContent: state.showMissingOfferings
                    ? "Ocultar sem oferta"
                    : `Ver ${missingCount} sem oferta`,
                  onClick: () => {
                    state.showMissingOfferings = !state.showMissingOfferings;
                    renderPlannerView();
                  }
                })
              : null
          )
        ];

        if (state.showMissingOfferings && missingCount > 0) {
          bannerChildren.push(
            el(
              "div",
              { className: "planner-remaining-missing-list" },
              remainingSummary.notOffered.map((rec) =>
                el("span", {
                  className: "badge-va is-muted",
                  title: `${rec.code} · ${formatName(rec.name)} (${rec.period}º período)`,
                  textContent: `${rec.code} (${rec.period}º)`
                })
              )
            )
          );
        }
        dom.plannerRemainingBanner.replaceChildren(...bannerChildren);
        dom.plannerRemainingBanner.hidden = false;
      } else {
        dom.plannerRemainingBanner.hidden = true;
      }
    }

    const evaluationsByCode = new Map();
    const classificationByCode = new Map();
    offerings.forEach((off) => {
      const norm = PE.normalizeCode(off.code);
      evaluationsByCode.set(
        norm,
        PE.evaluateCurriculumStatus(off.code, activeMatrix, completedCodes, scenario.items)
      );
      classificationByCode.set(norm, PE.classifyOffering(off, scopeContext));
    });

    const filtered = PE.filterOfferings(offerings, scenario, occupancy, evaluationsByCode, {
      query: state.plannerSearch,
      catalogFilter: state.plannerCatalogFilter,
      deptFilter: state.plannerDept,
      slotFilter: state.plannerSlotFilter,
      scopeFilter: state.plannerScope,
      scopeContext
    });

    const relationRank = { MANDATORY: 0, ELECTIVE: 1, FACULTATIVE: 2 };

    // Sort: in-plan first, then mandatory (by period), then elective, then facultative, then code
    filtered.sort((a, b) => {
      const ea = evaluationsByCode.get(a.code);
      const eb = evaluationsByCode.get(b.code);
      const aSel = ea?.status === "ENROLLED" || ea?.status === "PLANNED" ? 0 : 1;
      const bSel = eb?.status === "ENROLLED" || eb?.status === "PLANNED" ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      const ra = relationRank[classificationByCode.get(a.code)?.relation || "FACULTATIVE"];
      const rb = relationRank[classificationByCode.get(b.code)?.relation || "FACULTATIVE"];
      if (ra !== rb) return ra - rb;
      const pa = ea?.period ?? 99;
      const pb = eb?.period ?? 99;
      if (pa !== pb) return pa - pb;
      return a.code.localeCompare(b.code);
    });

    dom.mobileTabCatalog.textContent = `Catálogo (${filtered.length})`;
    dom.catalogStatusLine.replaceChildren(
      el("span", { textContent: `${filtered.length} disciplina(s)` }),
      el("button", {
        type: "button",
        className: "catalog-course-btn",
        title: "Clique para trocar o curso ou a versão da matriz",
        textContent: activeMatrix
          ? `${activeMatrix.courseName} (${activeMatrix.courseCode}) · Trocar`
          : "Escolher curso / matriz",
        onClick: openMatrixPickerModal
      })
    );

    const itemsByCode = new Map((scenario.items || []).map((i) => [PE.normalizeCode(i.code), i]));
    const blockedSet = new Set(scenario.blockedSlots || []);
    const slice = filtered.slice(0, state.plannerCatalogLimit);

    if (slice.length === 0) {
      dom.catalogList.replaceChildren(
        el("div", { className: "empty-state", textContent: "Nenhuma oferta encontrada para os filtros atuais." })
      );
      return;
    }

    const cards = slice.map((offering) => {
      const evalObj = evaluationsByCode.get(offering.code);
      const clsObj = classificationByCode.get(offering.code);
      const selectedItem = itemsByCode.get(offering.code);
      const isExpanded = state.plannerExpandedCode === offering.code;

      let statusBadge = null;
      if (evalObj?.status === "ENROLLED") {
        statusBadge = el("span", { className: "badge-va is-success", textContent: `Travada · T.${selectedItem.turmaId}` });
      } else if (evalObj?.status === "PLANNED") {
        statusBadge = el("span", { className: "badge-va", textContent: `No plano · T.${selectedItem.turmaId}` });
      } else if (evalObj?.status === "COMPLETED") {
        statusBadge = el("span", { className: "badge-va is-success", textContent: "Concluída" });
      } else if (evalObj?.status === "BLOCKED") {
        statusBadge = el("span", { className: "badge-va is-danger", textContent: "Bloqueada" });
      } else if (clsObj?.relation === "MANDATORY" && evalObj?.period) {
        statusBadge = el("span", { className: "badge-va", textContent: `Obrigatória · ${evalObj.period}º Per.` });
      } else if (clsObj?.relation === "ELECTIVE") {
        statusBadge = el("span", { className: "badge-va is-muted", textContent: "Eletiva" });
      } else if (clsObj?.relation === "FACULTATIVE") {
        statusBadge = el("span", { className: "badge-va is-muted", textContent: "Facultativa" });
      }

      const cardChildren = [
        el(
          "button",
          {
            type: "button",
            className: "offering-head",
            onClick: () => {
              state.plannerExpandedCode = isExpanded ? null : offering.code;
              renderPlannerView();
            }
          },
          el(
            "div",
            { className: "offering-head-top" },
            el("span", { className: "offering-code", textContent: `${offering.code} · ${offering.hoursWeek}h/sem` }),
            statusBadge
          ),
          el("span", { className: "offering-name", textContent: formatName(offering.name) }),
          el("span", {
            className: "offering-sub",
            textContent:
              `${offering.department} · ${offering.turmas.length} turma(s)` +
              (clsObj?.isReservedForOtherCourse && clsObj.reservations.length > 0
                ? ` · Reservada (${clsObj.reservations.join(", ")})`
                : "") +
              (evalObj?.note ? ` · ${evalObj.note}` : "")
          })
        )
      ];

      if (isExpanded) {
        const turmaRows = offering.turmas.map((turma) => {
          const isChosen = selectedItem && selectedItem.turmaId.toUpperCase() === turma.id.toUpperCase();
          const conflictHits = PE.getTurmaConflictsWithPlan(offering.code, turma, occupancy, blockedSet);
          const profText = turma.professors.length > 0 ? formatName(turma.professors.join(", ")) : "Docente não informado";
          const resCode = PE.normalizeCode(turma.reservation);
          const isOtherCourseRes = Boolean(resCode && scopeContext?.courseCode && resCode !== scopeContext.courseCode);

          return el(
            "div",
            { className: "turma-row" + (isChosen ? " is-selected" : "") },
            el(
              "div",
              { className: "turma-info" },
              el(
                "div",
                { className: "turma-title" },
                el("span", { textContent: `Turma ${turma.label}` }),
                el("span", {
                  className: "badge-va " + (turma.vacanciesRemaining > 0 ? "is-success" : "is-warn"),
                  textContent: `${turma.vacanciesRemaining}/${turma.vacanciesTotal} vagas`
                }),
                isOtherCourseRes
                  ? el("span", { className: "badge-va is-warn", textContent: `Reserva: ${resCode}` })
                  : null
              ),
              el("span", { className: "turma-schedule", textContent: turma.rawSchedule || "Sem horário fixo" }),
              el("span", { className: "turma-meta", textContent: `${profText}${turma.building ? " · " + formatName(turma.building) : ""}` }),
              conflictHits.length > 0
                ? el("span", { className: "turma-conflict-note", textContent: `Conflita com: ${conflictHits.join(", ")}` })
                : null
            ),
            el("button", {
              type: "button",
              className: isChosen ? "btn-ghost-va btn-sm btn-danger-ghost" : "btn-primary-va btn-sm",
              textContent: isChosen ? "Remover" : selectedItem ? "Trocar" : "Adicionar",
              onClick: () => {
                const { scenario: next, message } = PE.toggleTurmaInScenario(scenario, offering.code, turma.id);
                updateActiveScenario(next);
                showToast(message);
                renderPlannerView();
              }
            })
          );
        });
        cardChildren.push(el("div", { className: "offering-turmas" }, turmaRows));
      }

      return el("article", { className: "offering-card" + (selectedItem ? " is-in-plan" : "") }, cardChildren);
    });

    if (filtered.length > state.plannerCatalogLimit) {
      cards.push(
        el("button", {
          type: "button",
          className: "btn-ghost-va",
          textContent: `Carregar mais (${filtered.length - state.plannerCatalogLimit} restantes)`,
          onClick: () => {
            state.plannerCatalogLimit += 60;
            renderPlannerView();
          }
        })
      );
    }

    dom.catalogList.replaceChildren(...cards);
  }

  function openTurmaDetailModal(scenario, entry) {
    const { item, offering, turma } = entry;
    const isLocked = item.status === "ENROLLED";
    const occupancy = PE.getPlanOccupancy(scenario, state.catalog.offerings);
    const blockedSet = new Set(scenario.blockedSlots || []);

    const otherTurmas = offering.turmas.map((t) => {
      const isCur = t.id.toUpperCase() === turma.id.toUpperCase();
      const hits = PE.getTurmaConflictsWithPlan(offering.code, t, occupancy, blockedSet);
      return el("button", {
        type: "button",
        className: isCur ? "filter-pill is-active" : "filter-pill",
        textContent: `T.${t.label}${hits.length > 0 && !isCur ? " ⚠" : ""}`,
        onClick: () => {
          if (isCur) return;
          const { scenario: next, message } = PE.toggleTurmaInScenario(scenario, offering.code, t.id);
          updateActiveScenario(next);
          closeModal();
          showToast(message);
          renderPlannerView();
        }
      });
    });

    openModal({
      title: `${offering.code} · Turma ${turma.label}`,
      bodyNodes: [
        el("strong", { textContent: formatName(offering.name) }),
        el("div", { className: "turma-schedule", textContent: turma.rawSchedule || "Sem horário fixo" }),
        el("div", {
          className: "offering-sub",
          textContent: `Docente: ${turma.professors.length ? formatName(turma.professors.join(", ")) : "Não informado"}`
        }),
        el("div", {
          className: "offering-sub",
          textContent: `Local: ${turma.building ? formatName(turma.building) : "UFOP"} · Vagas: ${turma.vacanciesRemaining}/${turma.vacanciesTotal} · ${offering.hoursWeek}h/sem`
        }),
        offering.turmas.length > 1
          ? el("div", null, el("div", { className: "offering-sub", textContent: "Trocar turma:" }), el("div", { className: "pill-group" }, otherTurmas))
          : null
      ],
      footerNodes: [
        el("button", {
          type: "button",
          className: "btn-ghost-va",
          textContent: isLocked ? "Destravar (Planejada)" : "Travar como Matriculada",
          onClick: () => {
            const next = PE.toggleItemStatus(scenario, offering.code);
            updateActiveScenario(next);
            closeModal();
            showToast(isLocked ? `${offering.code} marcada como planejada.` : `${offering.code} travada no combinador.`);
            renderPlannerView();
          }
        }),
        el("button", {
          type: "button",
          className: "btn-ghost-va btn-danger-ghost",
          textContent: "Remover do plano",
          onClick: () => {
            const next = PE.removeDisciplineFromScenario(scenario, offering.code);
            updateActiveScenario(next);
            closeModal();
            showToast(`${offering.code} removida do plano.`);
            renderPlannerView();
          }
        }),
        el("button", { type: "button", className: "btn-primary-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
  }

  function openConflictModal(scenario, dayKey, time, entries) {
    const rows = entries.map((entry) =>
      el(
        "div",
        { className: "turma-row" },
        el(
          "div",
          { className: "turma-info" },
          el("strong", { textContent: `${entry.item.code} · Turma ${entry.turma.label}` }),
          el("span", { className: "turma-meta", textContent: formatName(entry.offering.name) })
        ),
        el("button", {
          type: "button",
          className: "btn-ghost-va btn-sm btn-danger-ghost",
          textContent: "Remover",
          onClick: () => {
            const next = PE.removeDisciplineFromScenario(scenario, entry.item.code);
            updateActiveScenario(next);
            closeModal();
            showToast(`${entry.item.code} removida para resolver conflito.`);
            renderPlannerView();
          }
        })
      )
    );

    openModal({
      title: `Conflito em ${PE.dayLabel(dayKey)} · ${time}`,
      bodyNodes: [
        el("p", { textContent: "Escolha qual disciplina remover ou use 'Combinar turmas' para testar outras turmas automaticamente:" }),
        ...rows
      ],
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
  }

  function openAllConflictsModal() {
    const scenario = getActiveScenario();
    const occupancy = PE.getPlanOccupancy(scenario, state.catalog.offerings);
    const conflicts = PE.getConflicts(occupancy);
    if (conflicts.length === 0) return;

    const nodes = conflicts.map((c) =>
      el(
        "div",
        { className: "data-action-card" },
        el(
          "div",
          { className: "data-action-copy" },
          el("strong", { textContent: `${PE.dayLabel(c.day)} · ${c.time}` }),
          el("span", { textContent: c.entries.map((e) => `${e.item.code} (T.${e.turma.label})`).join(" × ") })
        ),
        el("button", {
          type: "button",
          className: "btn-ghost-va btn-sm",
          textContent: "Resolver",
          onClick: () => openConflictModal(scenario, c.day, c.time, c.entries)
        })
      )
    );

    openModal({
      title: `Conflitos de Horário (${conflicts.length})`,
      bodyNodes: nodes,
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
  }

  // ── Live UFOP Offerings Sync Modal (Zeppelin10 via SSE) ──────────────────
  async function copyToClipboard(text, successMsg) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(successMsg || "Copiado!");
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMsg || "Copiado!");
      return true;
    } catch (_) {
      showToast("Não foi possível copiar automaticamente.", true);
      return false;
    }
  }

  function openUfopSyncModal() {
    const semSelect = el("select", { className: "va-select" });
    const currentSem = state.catalog?.semester || "2026/2";
    semSelect.appendChild(el("option", { value: currentSem, textContent: `${currentSem} (atual)` }));

    const progressWrap = el("div", { className: "ufop-sync-progress-wrap", hidden: true });
    const progressFill = el("div", { className: "ufop-sync-fill" });
    const statusText = el("div", { className: "ufop-sync-status", textContent: "Pronto para sincronizar com o Zeppelin10." });
    progressWrap.append(el("div", { className: "ufop-sync-bar" }, progressFill), statusText);

    const forceCheck = el("input", { type: "checkbox", id: "ufop-sync-force" });
    const forceLabel = el(
      "label",
      { className: "offering-sub ufop-sync-force-label" },
      forceCheck,
      "Forçar nova leitura completa no site da UFOP (ignorar cache recente de 30 min)"
    );

    const btnStart = el("button", {
      type: "button",
      className: "btn-primary-va",
      textContent: "Puxar ofertas da UFOP"
    });

    const startSync = () => {
      if (activeSyncEventSource) {
        try {
          activeSyncEventSource.close();
        } catch (_) {}
        activeSyncEventSource = null;
      }

      const chosenSem = semSelect.value || currentSem;
      const force = forceCheck.checked ? "1" : "0";
      const url = `./api/offerings/sync?semester=${encodeURIComponent(chosenSem)}&force=${force}`;

      btnStart.disabled = true;
      semSelect.disabled = true;
      progressWrap.hidden = false;
      progressFill.style.width = "6%";
      statusText.textContent = "Conectando ao Zeppelin10 (site oficial da UFOP)...";
      dom.btnSyncUfop?.classList.add("is-syncing");

      const es = new EventSource(url);
      activeSyncEventSource = es;

      es.addEventListener("progress", (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (data.total > 0) {
            const pct = Math.max(8, Math.min(98, Math.round((data.done / data.total) * 100)));
            progressFill.style.width = `${pct}%`;
          }
          if (data.message) statusText.textContent = data.message;
        } catch (_) {}
      });

      es.addEventListener("complete", async (evt) => {
        try {
          es.close();
        } catch (_) {}
        activeSyncEventSource = null;
        dom.btnSyncUfop?.classList.remove("is-syncing");

        try {
          const data = JSON.parse(evt.data);
          const parsed = PE.parseCatalogStrict(data.catalog);
          if (!parsed || parsed.offerings.length === 0) {
            throw new Error("Catálogo retornado pelo site da UFOP está vazio.");
          }
          progressFill.style.width = "100%";
          statusText.textContent = `Salvando ${parsed.courseCount} disciplinas (${parsed.sectionCount} turmas) no cache do navegador...`;

          const persisted = await VAStorage.saveLargeData("liveCatalog", data.catalog);
          await VAStorage.saveLargeData("importedCatalog", null);
          state.catalog = parsed;
          state.catalogSource = "ufop_live";
          state.catalogFetchedAt = data.fetchedAt || parsed.generatedAt || new Date().toISOString();
          state.hasImportedCatalog = false;
          state.plannerCombinations = null;
          VAStorage.updateCacheMeta({
            catalogSource: "ufop_live",
            catalogFetchedAt: state.catalogFetchedAt,
            catalogSemester: parsed.semester
          });

          updateSemesterSubtitle();
          updateCacheIndicator();
          closeModal();
          showToast(
            persisted.ok
              ? `Ofertas ${parsed.semester} puxadas da UFOP e salvas no cache (${parsed.sectionCount} turmas)!`
              : `Ofertas ${parsed.semester} carregadas da UFOP (${parsed.sectionCount} turmas).`
          );
          renderPlannerView();
        } catch (err) {
          btnStart.disabled = false;
          semSelect.disabled = false;
          statusText.textContent = err instanceof Error ? err.message : "Erro ao processar ofertas da UFOP.";
          showToast("Falha ao salvar ofertas puxadas da UFOP.", true);
        }
      });

      const handleErr = (msg) => {
        try {
          es.close();
        } catch (_) {}
        activeSyncEventSource = null;
        dom.btnSyncUfop?.classList.remove("is-syncing");
        btnStart.disabled = false;
        semSelect.disabled = false;
        statusText.textContent = msg || "Não foi possível conectar ao site da UFOP agora. O catálogo em cache continua disponível.";
        showToast("Falha ao puxar ofertas da UFOP (mantendo catálogo local).", true);
      };

      es.addEventListener("sync_error", (evt) => {
        let msg = "";
        try {
          msg = JSON.parse(evt.data)?.message || "";
        } catch (_) {}
        handleErr(msg);
      });

      es.onerror = () => {
        if (activeSyncEventSource === es) {
          handleErr("Conexão interrompida ao consultar o Zeppelin10 UFOP.");
        }
      };
    };

    btnStart.addEventListener("click", startSync);

    openModal({
      title: "Puxar Ofertas do Site da UFOP",
      bodyNodes: [
        el("p", {
          textContent:
            "Busca as turmas, horários, professores e vagas diretamente do sistema oficial de Horário de Aulas da UFOP (zeppelin10.ufop.br) e guarda tudo no cache local do navegador."
        }),
        el(
          "div",
          { className: "data-action-card" },
          el(
            "div",
            { className: "data-action-copy" },
            el("strong", { textContent: "Semestre letivo" }),
            el("span", { textContent: "Carregando semestres disponíveis no Zeppelin10..." })
          ),
          semSelect
        ),
        forceLabel,
        progressWrap
      ],
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal }),
        btnStart
      ]
    });

    // Discover available semesters from UFOP Zeppelin10 in background
    fetch("./api/offerings/semesters")
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info || !Array.isArray(info.semesters) || info.semesters.length === 0) return;
        semSelect.replaceChildren();
        info.semesters.forEach((sem) => {
          semSelect.appendChild(
            el("option", {
              value: sem,
              textContent: sem === info.selected ? `${sem} (mais recente na UFOP)` : sem
            })
          );
        });
        if (info.selected) semSelect.value = info.selected;
      })
      .catch(() => {});
  }

  // ── MCP / AI Planning Modal & #import Deep-Link ──────────────────────────
  function getMcpEndpointUrl() {
    if (location.protocol === "http:" || location.protocol === "https:") {
      return `${location.origin}/mcp`;
    }
    return "https://vida-academica-ufop.cloud.run/mcp";
  }

  function buildStudentAiContextPrompt() {
    const matrix = getActiveMatrix();
    const completed = getCompletedCodesForMatrix(matrix);
    const remaining = CE.getRemainingCourses(matrix, completed);
    const scenario = getActiveScenario();
    const reg = getEffectiveRegistration();

    const lines = [
      "Quero planejar meu próximo semestre na UFOP usando o servidor MCP do Vida Acadêmica.",
      ""
    ];
    if (matrix) {
      lines.push(`- Curso / Matriz: ${matrix.courseName} (${matrix.courseCode}) · ${matrix.curriculumLabel}`);
      lines.push(`- matrixId: ${matrix.id}`);
    }
    if (reg) {
      lines.push(`- Matrícula / RA: ${reg}`);
    }
    lines.push(`- Semestre das ofertas: ${state.catalog?.semester || "2026/2"}`);
    lines.push(`- Disciplinas concluídas (${completed.length}): ${completed.length > 0 ? completed.join(", ") : "nenhuma marcada ainda"}`);
    lines.push(
      `- Faltam cursar (${remaining.remainingCount} · ${remaining.remainingHours}h): ` +
        (remaining.available.length > 0
          ? `liberadas agora -> ${remaining.available.map((c) => c.code).join(", ")}`
          : "verifique get_remaining_offerings")
    );
    if ((scenario.blockedSlots || []).length > 0) {
      lines.push(`- Horários bloqueados: ${scenario.blockedSlots.join(", ")}`);
    }
    if ((scenario.items || []).length > 0) {
      lines.push(
        `- Itens já no cenário "${scenario.name}": ${scenario.items
          .map((i) => `${i.code} T.${i.turmaId}${i.status === "ENROLLED" ? " (travada)" : ""}`)
          .join(", ")}`
      );
    }
    lines.push(`- Limite semanal desejado: ${scenario.maxHours || 24}h`);
    lines.push("");
    lines.push(
      "Use as ferramentas MCP (get_remaining_offerings, plan_semester e generate_webapp_import_link) para sugerir opções sem conflito e me devolver o link 1-clique para importar a grade no Web App."
    );
    return lines.join("\n");
  }

  function openMcpModal() {
    const mcpUrl = getMcpEndpointUrl();
    const endpointInput = el("input", {
      type: "text",
      className: "va-input",
      value: mcpUrl,
      readOnly: true
    });

    const remoteConfigJson = JSON.stringify(
      {
        mcpServers: {
          "vida-academica-ufop": {
            url: mcpUrl
          }
        }
      },
      null,
      2
    );

    const claudeDesktopJson = JSON.stringify(
      {
        mcpServers: {
          "vida-academica-ufop": {
            command: "npx",
            args: ["-y", "mcp-remote", mcpUrl]
          }
        }
      },
      null,
      2
    );

    openModal({
      title: "Planejar com IA · Servidor MCP",
      bodyNodes: [
        el("p", {
          textContent:
            "Conecte sua IA favorita (Claude, Cursor, Antigravity, VS Code Copilot ou ChatGPT) ao servidor MCP do Vida Acadêmica UFOP. A IA consulta sua matriz, vê quais disciplinas faltam cursar ofertadas neste semestre, monta grades sem conflito e devolve um link 1-clique para aplicar aqui."
        }),
        el(
          "div",
          { className: "data-action-card" },
          el(
            "div",
            { className: "data-action-copy" },
            el("strong", { textContent: "1. Copie o contexto da sua Grade Dinâmica" }),
            el("span", { textContent: "Gera um prompt pronto com sua matriz, disciplinas concluídas, pendentes e horários bloqueados (100% privado no seu navegador)." })
          ),
          el("button", {
            type: "button",
            className: "btn-primary-va btn-sm",
            textContent: "Copiar contexto para IA",
            onClick: () => copyToClipboard(buildStudentAiContextPrompt(), "Contexto da grade copiado! Cole na sua IA.")
          })
        ),
        el(
          "div",
          { className: "field-group" },
          el("strong", { textContent: "2. Endpoint MCP Remoto (Streamable HTTP)" }),
          el(
            "div",
            { className: "mcp-endpoint-row" },
            endpointInput,
            el("button", {
              type: "button",
              className: "btn-ghost-va btn-sm",
              textContent: "Copiar URL",
              onClick: () => copyToClipboard(mcpUrl, "URL do servidor MCP copiada!")
            })
          )
        ),
        el(
          "div",
          { className: "field-group" },
          el(
            "div",
            { className: "planner-remaining-banner-top" },
            el("strong", { textContent: "Cursor / Antigravity / VS Code (HTTP MCP)" }),
            el("button", {
              type: "button",
              className: "catalog-course-btn",
              textContent: "Copiar JSON",
              onClick: () => copyToClipboard(remoteConfigJson, "Configuração MCP copiada!")
            })
          ),
          el("pre", { className: "mcp-code-block", textContent: remoteConfigJson })
        ),
        el(
          "div",
          { className: "field-group" },
          el(
            "div",
            { className: "planner-remaining-banner-top" },
            el("strong", { textContent: "Claude Desktop (via mcp-remote)" }),
            el("button", {
              type: "button",
              className: "catalog-course-btn",
              textContent: "Copiar JSON",
              onClick: () => copyToClipboard(claudeDesktopJson, "Configuração Claude Desktop copiada!")
            })
          ),
          el("pre", { className: "mcp-code-block", textContent: claudeDesktopJson })
        )
      ],
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
  }

  function decodeBase64UrlUtf8(encoded) {
    const clean = String(encoded || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function handleImportHashIfPresent() {
    const hash = String(location.hash || "");
    if (!hash.startsWith("#import=") || !state.catalog) return false;
    const rawParam = hash.slice("#import=".length).trim();
    if (!rawParam || rawParam.length > 32768) {
      history.replaceState(null, "", "#planner");
      return false;
    }

    let payload;
    try {
      payload = JSON.parse(decodeBase64UrlUtf8(rawParam));
    } catch (_) {
      history.replaceState(null, "", "#planner");
      showToast("Link de importação da IA inválido.", true);
      return false;
    }

    if (!payload || payload.v !== 1 || !Array.isArray(payload.i)) {
      history.replaceState(null, "", "#planner");
      showToast("Formato de planejamento importado não reconhecido.", true);
      return false;
    }

    const offeringsByCode = new Map(state.catalog.offerings.map((o) => [PE.normalizeCode(o.code), o]));
    const validItems = [];
    const ignored = [];
    for (const raw of payload.i) {
      const code = PE.normalizeCode(raw?.c || raw?.code);
      const turmaId = String(raw?.t || raw?.turmaId || "").trim();
      const off = offeringsByCode.get(code);
      const turma = off ? PE.findTurma(off, turmaId) : null;
      if (!off || !turma) {
        if (code) ignored.push(`${code}${turmaId ? "-" + turmaId : ""}`);
        continue;
      }
      validItems.push({
        code,
        turmaId: turma.id,
        status: raw?.s === "E" || raw?.status === "ENROLLED" ? "ENROLLED" : "PLANNED",
        offering: off,
        turma
      });
    }

    history.replaceState(null, "", "#planner");
    if (validItems.length === 0) {
      showToast("Nenhuma turma válida encontrada neste link de importação.", true);
      return false;
    }

    const scenarioName = String(payload.n || `Plano IA ${state.catalog.semester}`).slice(0, 60);
    const maxHours = Math.max(4, Math.min(48, Number(payload.h) || 24));
    const blockedSlots = Array.isArray(payload.b) ? payload.b.map((s) => String(s || "").trim().toUpperCase()).filter(Boolean) : [];
    const scenarioItems = validItems.map(({ code, turmaId, status }) => ({ code, turmaId, status }));
    const previewScenario = { id: "preview", name: scenarioName, maxHours, items: scenarioItems, blockedSlots };
    const totalHours = PE.computeTotalWeeklyHours(previewScenario, state.catalog.offerings);
    const conflicts = PE.getConflicts(PE.getPlanOccupancy(previewScenario, state.catalog.offerings));

    const applyImported = async (asNewScenario) => {
      if (payload.m) {
        const matchedMatrix = state.matrices.find(
          (m) => m.id === payload.m || (m.legacyIds || []).includes(payload.m)
        );
        if (matchedMatrix) {
          state.gradePersisted.selectedMatrixId = matchedMatrix.id;
          if (payload.r && CE.parseSemesterTerm(payload.r)) {
            state.gradePersisted.manualRegistration = String(payload.r).trim();
          }
          await saveGradeState();
        }
      }

      if (asNewScenario) {
        const nextScenario = {
          id: `plan-ia-${Date.now()}`,
          name: scenarioName,
          maxHours,
          items: scenarioItems,
          blockedSlots
        };
        state.plannerPersisted.scenarios.push(nextScenario);
        state.plannerPersisted.activeScenarioId = nextScenario.id;
      } else {
        const cur = getActiveScenario();
        const updated = {
          ...cur,
          maxHours,
          items: scenarioItems,
          blockedSlots: blockedSlots.length > 0 ? blockedSlots : cur.blockedSlots
        };
        state.plannerPersisted.scenarios = state.plannerPersisted.scenarios.map((s) =>
          s.id === cur.id ? updated : s
        );
      }

      state.plannerCombinations = null;
      await savePlannerState();
      closeModal();
      setActiveTab("planner");
      showToast(`Planejamento "${scenarioName}" salvo no cache do navegador!`);
    };

    const previewRows = validItems.map(({ offering, turma, status }) =>
      el(
        "div",
        { className: "turma-row" },
        el(
          "div",
          { className: "turma-info" },
          el(
            "div",
            { className: "turma-title" },
            el("span", { textContent: `${offering.code} · T.${turma.label}` }),
            status === "ENROLLED" ? el("span", { className: "badge-va is-success", textContent: "Travada" }) : null
          ),
          el("span", { className: "turma-meta", textContent: formatName(offering.name) }),
          el("span", { className: "turma-schedule", textContent: turma.rawSchedule || "Sem horário fixo" })
        )
      )
    );

    openModal({
      title: `Importar Planejamento da IA`,
      bodyNodes: [
        el("p", {
          textContent: `Cenário sugerido: "${scenarioName}" · ${validItems.length} disciplina(s) · ${totalHours}h/sem` +
            (conflicts.length > 0 ? ` · ⚠ ${conflicts.length} conflito(s)` : " · Sem conflitos!")
        }),
        ...previewRows,
        ignored.length > 0
          ? el("span", { className: "offering-sub", textContent: `Ignoradas (não ofertadas): ${ignored.join(", ")}` })
          : null
      ],
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal }),
        el("button", {
          type: "button",
          className: "btn-ghost-va",
          textContent: "Aplicar no cenário atual",
          onClick: () => applyImported(false)
        }),
        el("button", {
          type: "button",
          className: "btn-primary-va",
          textContent: "Criar novo cenário",
          onClick: () => applyImported(true)
        })
      ]
    });
    return true;
  }

  // ── Export / Import Data Modal ────────────────────────────────────────────
  function downloadJsonFile(filename, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function openDataModal() {
    const scenario = getActiveScenario();
    const matrix = getActiveMatrix();

    openModal({
      title: "Dados, Backup e Compatibilidade",
      bodyNodes: [
        el(
          "div",
          { className: "data-action-card" },
          el(
            "div",
            { className: "data-action-copy" },
            el("strong", { textContent: "Exportar .ufopgrade (App Vida Acadêmica)" }),
            el("span", { textContent: `Gera a grade do cenário "${scenario.name}" no formato ufopgrade-v1 compatível com o app Android/iOS.` })
          ),
          el("button", {
            type: "button",
            className: "btn-primary-va btn-sm",
            textContent: "Baixar .ufopgrade",
            onClick: () => {
              if ((scenario.items || []).length === 0) {
                showToast("Adicione ao menos 1 disciplina ao cenário antes de exportar.", true);
                return;
              }
              const payload = PE.exportUfopGradeV1(scenario, state.catalog.offerings, {
                studentName: scenario.name,
                courseName: matrix?.courseName || "",
                semester: state.catalog.semester
              });
              downloadJsonFile("grade_vida_academica.ufopgrade", payload);
              showToast("Arquivo .ufopgrade exportado!");
            }
          })
        ),
        el(
          "div",
          { className: "data-action-card" },
          el(
            "div",
            { className: "data-action-copy" },
            el("strong", { textContent: "Backup completo (Grade + Planejamento)" }),
            el("span", { textContent: "Salve ou restaure seu progresso da Grade Dinâmica e todos os cenários do Planejamento." })
          ),
          el(
            "div",
            { className: "pill-group" },
            el("button", {
              type: "button",
              className: "btn-ghost-va btn-sm",
              textContent: "Exportar JSON",
              onClick: () => {
                downloadJsonFile("vida_academica_backup.json", {
                  format: "va-ext-backup-v1",
                  exportedAt: new Date().toISOString(),
                  dynamicGrid: state.gradePersisted,
                  planner: {
                    activeScenarioId: state.plannerPersisted.activeScenarioId,
                    scenarios: state.plannerPersisted.scenarios
                  }
                });
                showToast("Backup exportado!");
              }
            }),
            el("button", {
              type: "button",
              className: "btn-ghost-va btn-sm",
              textContent: "Importar Backup",
              onClick: () => {
                pendingFileMode = "backup";
                dom.fileInput.value = "";
                dom.fileInput.click();
              }
            })
          )
        ),
        el(
          "div",
          { className: "data-action-card" },
          el(
            "div",
            { className: "data-action-copy" },
            el("strong", { textContent: `Catálogo de Ofertas (${state.catalog?.semester || "2026/2"})` }),
            el("span", {
              textContent:
                `${state.catalog?.courseCount || 0} disciplinas · ${state.catalog?.sectionCount || 0} turmas` +
                (state.catalogSource === "ufop_live"
                  ? ` (puxado do site da UFOP${state.catalogFetchedAt ? " em " + formatShortTimestamp(state.catalogFetchedAt) : ""})`
                  : state.hasImportedCatalog
                  ? " (JSON importado pelo usuário)"
                  : " (embutido offline)")
            })
          ),
          el(
            "div",
            { className: "pill-group" },
            el("button", {
              type: "button",
              className: "btn-primary-va btn-sm",
              textContent: "Puxar do site da UFOP",
              onClick: () => openUfopSyncModal()
            }),
            el("button", {
              type: "button",
              className: "btn-ghost-va btn-sm",
              textContent: "Importar ofertas JSON",
              onClick: () => {
                pendingFileMode = "offerings";
                dom.fileInput.value = "";
                dom.fileInput.click();
              }
            }),
            state.hasImportedCatalog || state.catalogSource === "ufop_live"
              ? el("button", {
                  type: "button",
                  className: "btn-ghost-va btn-sm btn-danger-ghost",
                  textContent: "Restaurar padrão",
                  onClick: async () => {
                    await VAStorage.saveLargeData("importedCatalog", null);
                    await VAStorage.saveLargeData("liveCatalog", null);
                    state.hasImportedCatalog = false;
                    state.catalogSource = "bundled";
                    state.catalogFetchedAt = "";
                    state.plannerCombinations = null;
                    VAStorage.updateCacheMeta({ catalogSource: "bundled", catalogFetchedAt: "" });
                    closeModal();
                    await reloadBundledCatalog();
                    showToast("Catálogo embutido restaurado.");
                    renderPlannerView();
                  }
                })
              : null
          )
        )
      ],
      footerNodes: [
        el("button", { type: "button", className: "btn-ghost-va", textContent: "Fechar", onClick: closeModal })
      ]
    });
  }

  // ── Event Binding ─────────────────────────────────────────────────────────
  function bindEvents() {
    dom.tabGrade.addEventListener("click", () => setActiveTab("grade"));
    dom.tabPlanner.addEventListener("click", () => setActiveTab("planner"));
    [dom.tabGrade, dom.tabPlanner].forEach((tabEl) => {
      tabEl.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const nextTab = tabEl === dom.tabGrade ? dom.tabPlanner : dom.tabGrade;
          setActiveTab(nextTab.dataset.tab);
          nextTab.focus();
        }
      });
    });
    window.addEventListener("hashchange", () => {
      if (location.hash.startsWith("#import=")) {
        handleImportHashIfPresent();
        return;
      }
      setActiveTab(location.hash === "#planner" ? "planner" : "grade");
    });

    dom.btnOpenMcp?.addEventListener("click", openMcpModal);
    dom.btnOpenData.addEventListener("click", openDataModal);
    dom.btnSyncUfop?.addEventListener("click", openUfopSyncModal);

    dom.btnPlanRemaining?.addEventListener("click", () => {
      state.plannerScope = "remaining";
      state.plannerCatalogFilter = "available";
      state.plannerCatalogLimit = 50;
      setActiveTab("planner");
      showToast("Mostrando as disciplinas que faltam cursar na sua Grade Dinâmica.");
    });

    dom.gradeBoard?.addEventListener("scroll", updateGradeScrollButtons, { passive: true });
    window.addEventListener("resize", updateGradeScrollButtons, { passive: true });
    dom.btnGradeScrollLeft?.addEventListener("click", () => {
      dom.gradeBoard.scrollBy({ left: -Math.max(280, Math.round(dom.gradeBoard.clientWidth * 0.65)), behavior: "smooth" });
    });
    dom.btnGradeScrollRight?.addEventListener("click", () => {
      dom.gradeBoard.scrollBy({ left: Math.max(280, Math.round(dom.gradeBoard.clientWidth * 0.65)), behavior: "smooth" });
    });
    dom.btnPaletteTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = dom.paletteMenu.hidden;
      dom.paletteMenu.hidden = !willOpen;
      dom.btnPaletteTrigger.setAttribute("aria-expanded", willOpen ? "true" : "false");
      if (willOpen) {
        const selected = dom.paletteMenu.querySelector('[aria-selected="true"]') || dom.paletteMenu.querySelector("button");
        selected?.focus?.();
      }
    });
    dom.paletteMenu.addEventListener("keydown", (e) => {
      const options = Array.from(dom.paletteMenu.querySelectorAll("button[role='option']"));
      if (options.length === 0) return;
      const idx = options.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        options[(idx + 1 + options.length) % options.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        options[(idx - 1 + options.length) % options.length].focus();
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#tools-palette-wrap")) {
        closePaletteMenu(false);
      }
    });

    dom.btnThemeToggle.addEventListener("click", async () => {
      const cur = document.documentElement.getAttribute("data-va-theme") || "light";
      await VAStorage.updateSettings({ theme: cur === "dark" ? "light" : "dark" });
    });

    dom.modalClose.addEventListener("click", closeModal);
    dom.modalBackdrop.addEventListener("mousedown", (e) => {
      if (e.target === dom.modalBackdrop) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!dom.modalBackdrop.hidden) {
          e.preventDefault();
          closeModal();
          return;
        }
        if (!dom.paletteMenu.hidden) {
          e.preventDefault();
          closePaletteMenu(true);
        }
      } else if (e.key === "Tab" && !dom.modalBackdrop.hidden) {
        const focusables = getModalFocusables();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !dom.modalBackdrop.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    // Grade Dinâmica controls
    dom.btnEditRa.addEventListener("click", openEditRaModal);
    dom.btnPickMatrix.addEventListener("click", openMatrixPickerModal);
    dom.btnClearGrid.addEventListener("click", () => {
      const matrix = getActiveMatrix();
      if (!matrix) return;
      openModal({
        title: "Limpar progresso da matriz",
        bodyNodes: el("p", { textContent: `Deseja desmarcar todas as disciplinas concluídas em "${matrix.courseName}"?` }),
        footerNodes: [
          el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal }),
          el("button", {
            type: "button",
            className: "btn-primary-va",
            textContent: "Limpar tudo",
            onClick: async () => {
              state.gradePersisted.completedByMatrix[matrix.id] = [];
              state.gradeFeedback = null;
              await saveGradeState();
              closeModal();
              showToast("Progresso da matriz limpo.");
              renderGradeView();
            }
          })
        ]
      });
    });

    dom.gradeSearch.addEventListener("input", () => {
      state.gradeSearch = dom.gradeSearch.value;
      renderGradeView();
    });

    dom.gradeStatusFilters.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-status]");
      if (!btn) return;
      state.gradeStatusFilter = btn.dataset.status;
      dom.gradeStatusFilters.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("is-active", b === btn)
      );
      saveUiPrefs();
      renderGradeView();
    });

    [dom.btnLayoutHoriz, dom.btnLayoutVert].forEach((btn) => {
      btn.addEventListener("click", async () => {
        state.gradePersisted.layoutMode = btn.dataset.layout;
        await saveGradeState();
        renderGradeView();
      });
    });

    // Planejamento controls
    dom.scenarioSelect.addEventListener("change", async () => {
      state.plannerPersisted.activeScenarioId = dom.scenarioSelect.value;
      state.plannerCombinations = null;
      await savePlannerState();
      renderPlannerView();
    });

    dom.btnScenarioNew.addEventListener("click", async () => {
      const n = (state.plannerPersisted.scenarios || []).length + 1;
      const next = {
        id: `plan-${Date.now()}`,
        name: `Plano Alternativo ${n}`,
        maxHours: 24,
        items: [],
        blockedSlots: []
      };
      state.plannerPersisted.scenarios.push(next);
      state.plannerPersisted.activeScenarioId = next.id;
      state.plannerCombinations = null;
      await savePlannerState();
      showToast(`Cenário "${next.name}" criado.`);
      renderPlannerView();
    });

    dom.btnScenarioDup.addEventListener("click", async () => {
      const cur = getActiveScenario();
      const copy = {
        id: `plan-${Date.now()}`,
        name: `${cur.name} (Cópia)`,
        maxHours: cur.maxHours,
        items: (cur.items || []).map((i) => ({ ...i })),
        blockedSlots: [...(cur.blockedSlots || [])]
      };
      state.plannerPersisted.scenarios.push(copy);
      state.plannerPersisted.activeScenarioId = copy.id;
      state.plannerCombinations = null;
      await savePlannerState();
      showToast(`Cenário duplicado: "${copy.name}".`);
      renderPlannerView();
    });

    dom.btnScenarioRename.addEventListener("click", () => {
      const cur = getActiveScenario();
      const input = el("input", { type: "text", className: "va-input", value: cur.name });
      const submitRename = () => {
        const name = input.value.trim();
        if (!name) return;
        updateActiveScenario({ ...cur, name });
        closeModal();
        renderPlannerView();
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitRename();
        }
      });
      openModal({
        title: "Renomear cenário",
        bodyNodes: input,
        footerNodes: [
          el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal }),
          el("button", { type: "button", className: "btn-primary-va", textContent: "Salvar", onClick: submitRename })
        ]
      });
    });

    dom.btnScenarioDelete.addEventListener("click", async () => {
      const list = state.plannerPersisted.scenarios || [];
      if (list.length <= 1) return;
      const cur = getActiveScenario();
      state.plannerPersisted.scenarios = list.filter((s) => s.id !== cur.id);
      state.plannerPersisted.activeScenarioId = state.plannerPersisted.scenarios[0].id;
      state.plannerCombinations = null;
      await savePlannerState();
      showToast(`Cenário "${cur.name}" excluído.`);
      renderPlannerView();
    });

    dom.btnMaxHours.addEventListener("click", () => {
      const cur = getActiveScenario();
      const input = el("input", {
        type: "number",
        className: "va-input",
        min: 4,
        max: 48,
        value: cur.maxHours || 24
      });
      const submitMax = () => {
        const val = Math.max(4, Math.min(48, Number(input.value) || 24));
        updateActiveScenario({ ...cur, maxHours: val });
        closeModal();
        renderPlannerView();
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitMax();
        }
      });
      openModal({
        title: "Limite de horas semanais",
        bodyNodes: [
          el("p", { textContent: "Defina a meta máxima de horas-aula semanais para este cenário (padrão: 24h)." }),
          input
        ],
        footerNodes: [
          el("button", { type: "button", className: "btn-ghost-va", textContent: "Cancelar", onClick: closeModal }),
          el("button", { type: "button", className: "btn-primary-va", textContent: "Atualizar", onClick: submitMax })
        ]
      });
    });

    dom.btnConflicts.addEventListener("click", openAllConflictsModal);

    dom.btnCombine.addEventListener("click", () => {
      const scenario = getActiveScenario();
      if ((scenario.items || []).length === 0) {
        showToast("Adicione disciplinas ao plano antes de combinar turmas.", true);
        return;
      }
      const combos = PE.computeValidCombinations(scenario, state.catalog.offerings, 24);
      if (combos.length === 0) {
        state.plannerCombinations = null;
        showToast("Nenhuma combinação sem conflito encontrada para essas disciplinas/bloqueios.", true);
        renderPlannerView();
        return;
      }
      state.plannerCombinations = combos;
      const curIdx = PE.currentCombinationIndex(scenario, combos);
      state.plannerComboIndex = curIdx >= 0 ? curIdx : 0;
      const applied = PE.applyCombination(scenario, combos[state.plannerComboIndex]);
      state.plannerPersisted.scenarios = state.plannerPersisted.scenarios.map((s) =>
        s.id === applied.id ? applied : s
      );
      savePlannerState();
      showToast(`${combos.length} combinação(ões) sem conflito encontrada(s)!`);
      renderPlannerView();
    });

    dom.btnComboPrev.addEventListener("click", () => {
      if (!state.plannerCombinations?.length) return;
      state.plannerComboIndex =
        (state.plannerComboIndex - 1 + state.plannerCombinations.length) % state.plannerCombinations.length;
      const applied = PE.applyCombination(getActiveScenario(), state.plannerCombinations[state.plannerComboIndex]);
      state.plannerPersisted.scenarios = state.plannerPersisted.scenarios.map((s) =>
        s.id === applied.id ? applied : s
      );
      savePlannerState();
      renderPlannerView();
    });

    dom.btnComboNext.addEventListener("click", () => {
      if (!state.plannerCombinations?.length) return;
      state.plannerComboIndex = (state.plannerComboIndex + 1) % state.plannerCombinations.length;
      const applied = PE.applyCombination(getActiveScenario(), state.plannerCombinations[state.plannerComboIndex]);
      state.plannerPersisted.scenarios = state.plannerPersisted.scenarios.map((s) =>
        s.id === applied.id ? applied : s
      );
      savePlannerState();
      renderPlannerView();
    });

    dom.btnComboClose.addEventListener("click", () => {
      state.plannerCombinations = null;
      renderPlannerView();
    });

    dom.mobileTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-subtab]");
      if (!btn) return;
      state.plannerMobilePane = btn.dataset.subtab;
      renderPlannerView();
    });

    dom.turnoFilters.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-turno]");
      if (!btn) return;
      state.plannerTurno = btn.dataset.turno;
      dom.turnoFilters.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("is-active", b === btn)
      );
      saveUiPrefs();
      renderPlannerView();
    });

    dom.btnBlockMode.addEventListener("click", () => {
      state.plannerBlockMode = !state.plannerBlockMode;
      showToast(
        state.plannerBlockMode
          ? "Modo bloquear horários ativo: clique em células vazias."
          : "Modo bloquear horários desativado."
      );
      renderPlannerView();
    });

    dom.btnClearSlotFilter.addEventListener("click", () => {
      state.plannerSlotFilter = null;
      renderPlannerView();
    });

    dom.plannerSearch.addEventListener("input", () => {
      state.plannerSearch = dom.plannerSearch.value;
      state.plannerCatalogLimit = 50;
      renderPlannerView();
    });

    dom.scopeFilters.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-scope]");
      if (!btn) return;
      state.plannerScope = btn.dataset.scope;
      state.plannerCatalogLimit = 50;
      dom.scopeFilters.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("is-active", b === btn)
      );
      saveUiPrefs();
      renderPlannerView();
    });

    dom.catalogFilters.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-cfilter]");
      if (!btn) return;
      state.plannerCatalogFilter = btn.dataset.cfilter;
      state.plannerCatalogLimit = 50;
      dom.catalogFilters.querySelectorAll("button").forEach((b) =>
        b.classList.toggle("is-active", b === btn)
      );
      saveUiPrefs();
      renderPlannerView();
    });

    dom.deptSelect.addEventListener("change", () => {
      state.plannerDept = dom.deptSelect.value;
      state.plannerCatalogLimit = 50;
      saveUiPrefs();
      renderPlannerView();
    });

    // File import handler (backup or updated offerings catalog)
    dom.fileInput.addEventListener("change", async () => {
      const file = dom.fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        if (pendingFileMode === "offerings") {
          const parsed = PE.parseCatalogStrict(text);
          if (!parsed || parsed.offerings.length === 0) {
            showToast("JSON de ofertas inválido (esperado schemaVersion 1 com offerings).", true);
            return;
          }
          const rawObj = JSON.parse(text);
          const persisted = await VAStorage.saveLargeData("importedCatalog", rawObj);
          if (!persisted.ok) {
            showToast("Catálogo muito grande para o armazenamento local deste navegador.", true);
            return;
          }
          await VAStorage.saveLargeData("liveCatalog", null);
          state.catalog = parsed;
          state.hasImportedCatalog = true;
          state.catalogSource = "imported";
          state.catalogFetchedAt = new Date().toISOString();
          state.plannerCombinations = null;
          VAStorage.updateCacheMeta({ catalogSource: "imported", catalogFetchedAt: state.catalogFetchedAt });
          populateDepartmentsSelect();
          updateSemesterSubtitle();
          closeModal();
          showToast(`Ofertas ${parsed.semester} importadas (${parsed.sectionCount} turmas)!`);
          renderPlannerView();
        } else if (pendingFileMode === "backup") {
          const parsed = JSON.parse(text);
          if (parsed?.format === "ufopgrade-v1") {
            showToast("Arquivos .ufopgrade servem para importar no app Android/iOS. Selecione um JSON de backup completo.", true);
            return;
          }
          const hasValidGrade =
            parsed?.dynamicGrid &&
            typeof parsed.dynamicGrid === "object" &&
            !Array.isArray(parsed.dynamicGrid);
          const validScenarios =
            parsed?.planner && Array.isArray(parsed.planner.scenarios)
              ? parsed.planner.scenarios
                  .filter((s) => s && typeof s === "object" && typeof s.id === "string" && typeof s.name === "string")
                  .map((s) => ({
                    id: s.id,
                    name: s.name,
                    maxHours: Math.max(4, Math.min(48, Number(s.maxHours) || 24)),
                    items: Array.isArray(s.items) ? s.items : [],
                    blockedSlots: Array.isArray(s.blockedSlots) ? s.blockedSlots : []
                  }))
              : [];

          if (!hasValidGrade && validScenarios.length === 0) {
            showToast("Arquivo JSON não reconhecido como backup do Vida Acadêmica.", true);
            return;
          }

          if (hasValidGrade) {
            const cbm =
              parsed.dynamicGrid.completedByMatrix &&
              typeof parsed.dynamicGrid.completedByMatrix === "object" &&
              !Array.isArray(parsed.dynamicGrid.completedByMatrix)
                ? parsed.dynamicGrid.completedByMatrix
                : {};
            state.gradePersisted = {
              selectedMatrixId: String(parsed.dynamicGrid.selectedMatrixId || state.gradePersisted.selectedMatrixId || ""),
              manualRegistration: String(parsed.dynamicGrid.manualRegistration || ""),
              layoutMode: parsed.dynamicGrid.layoutMode === "vertical" ? "vertical" : "horizontal",
              completedByMatrix: cbm
            };
            state.gradeFeedback = null;
            await saveGradeState();
          }
          if (validScenarios.length > 0) {
            const desiredId = parsed.planner.activeScenarioId;
            state.plannerPersisted.scenarios = validScenarios;
            state.plannerPersisted.activeScenarioId = validScenarios.some((s) => s.id === desiredId)
              ? desiredId
              : validScenarios[0].id;
            state.plannerCombinations = null;
            await savePlannerState();
          }
          closeModal();
          showToast("Backup restaurado com sucesso!");
          setActiveTab(state.activeTab);
        }
      } catch (_) {
        showToast("Falha ao ler o arquivo JSON selecionado.", true);
      }
    });
  }

  // ── Initialization ────────────────────────────────────────────────────────
  async function reloadBundledCatalog() {
    const offeringsUrl = VAStorage.getRuntimeUrl("assets/data/ufop_ofertas_2026_2.json");
    const resp = await fetch(offeringsUrl);
    const json = await resp.json();
    state.catalog = PE.parseCatalogStrict(json);
    state.hasImportedCatalog = false;
    state.catalogSource = "bundled";
    state.catalogFetchedAt = state.catalog?.generatedAt || "";
    populateDepartmentsSelect();
    updateSemesterSubtitle();
  }

  async function init() {
    // Apply synchronous theme immediately before async storage/data loads (Zero-FOUC)
    const syncCached = VAStorage.readSyncCache();
    applyThemeSettings(syncCached || VAStorage.DEFAULTS);
    VAStorage.requestPersistentStorage?.();

    const settings = await VAStorage.getSettings();
    applyThemeSettings(settings);
    VAStorage.onChanged(applyThemeSettings);

    VAStorage.onToolDataChanged((key, value) => {
      if (key === "dynamicGrid" && value && typeof value === "object") {
        state.gradePersisted = {
          selectedMatrixId: value.selectedMatrixId || state.gradePersisted.selectedMatrixId,
          manualRegistration: value.manualRegistration || "",
          layoutMode: value.layoutMode || state.gradePersisted.layoutMode,
          completedByMatrix:
            value.completedByMatrix && typeof value.completedByMatrix === "object"
              ? value.completedByMatrix
              : {}
        };
        state.gradeFeedback = null;
        if (state.activeTab === "grade") renderGradeView();
        else renderPlannerView();
      } else if (key === "planner" && value && Array.isArray(value.scenarios) && value.scenarios.length > 0) {
        state.plannerPersisted.scenarios = value.scenarios;
        state.plannerPersisted.activeScenarioId = value.activeScenarioId || value.scenarios[0].id;
        state.plannerCombinations = null;
        if (state.activeTab === "planner") renderPlannerView();
      }
    });

    bindEvents();

    try {
      const [savedGrade, savedPlanner, savedUiPrefs, liveCatalogRaw, importedCatalogRaw, currentMatResp, histMatResp] =
        await Promise.all([
          VAStorage.getToolData("dynamicGrid", null),
          VAStorage.getToolData("planner", null),
          VAStorage.getToolData("uiPrefs", null),
          VAStorage.getLargeData("liveCatalog"),
          VAStorage.getLargeData("importedCatalog"),
          fetch(VAStorage.getRuntimeUrl("assets/data/ufop_matrizes_2026_2.json")),
          fetch(VAStorage.getRuntimeUrl("assets/data/ufop_matrizes_antigas.json"))
        ]);

      const [currentMatJson, histMatJson] = await Promise.all([currentMatResp.json(), histMatResp.json()]);
      state.matrices = CE.buildAllMatrices(currentMatJson, histMatJson);
      state.legacyReferencesIndex = CE.buildLegacyReferencesIndex(histMatJson);

      if (savedGrade && typeof savedGrade === "object") {
        state.gradePersisted = {
          selectedMatrixId: savedGrade.selectedMatrixId || "",
          manualRegistration: savedGrade.manualRegistration || "",
          layoutMode: savedGrade.layoutMode || (window.innerWidth < 768 ? "vertical" : "horizontal"),
          completedByMatrix:
            savedGrade.completedByMatrix && typeof savedGrade.completedByMatrix === "object"
              ? savedGrade.completedByMatrix
              : {}
        };
      }

      if (!state.gradePersisted.selectedMatrixId && state.matrices.length > 0) {
        const resolved = CE.resolveMatrixVersion(state.matrices, {
          registrationNumber: getEffectiveRegistration()
        });
        state.gradePersisted.selectedMatrixId = resolved?.matrix?.id || state.matrices[0].id;
      }

      if (savedPlanner && typeof savedPlanner === "object") {
        state.plannerPersisted = {
          activeScenarioId: savedPlanner.activeScenarioId || "plan-principal",
          scenarios:
            Array.isArray(savedPlanner.scenarios) && savedPlanner.scenarios.length > 0
              ? savedPlanner.scenarios
              : [PE.createDefaultScenario("2026/2")]
        };
      }

      if (savedUiPrefs && typeof savedUiPrefs === "object") {
        if (["all", "REMAINING", "AVAILABLE", "COMPLETED", "LOCKED"].includes(savedUiPrefs.gradeStatusFilter)) {
          state.gradeStatusFilter = savedUiPrefs.gradeStatusFilter;
        }
        if (["remaining", "course_electives", "course", "electives", "facultatives"].includes(savedUiPrefs.plannerScope)) {
          state.plannerScope = savedUiPrefs.plannerScope;
        }
        if (["available", "no_conflict", "selected", "all"].includes(savedUiPrefs.plannerCatalogFilter)) {
          state.plannerCatalogFilter = savedUiPrefs.plannerCatalogFilter;
        }
        if (["all", "manha", "tarde", "noite"].includes(savedUiPrefs.plannerTurno)) {
          state.plannerTurno = savedUiPrefs.plannerTurno;
        }
        if (typeof savedUiPrefs.plannerDept === "string" && savedUiPrefs.plannerDept) {
          state.plannerDept = savedUiPrefs.plannerDept;
        }
        if (!location.hash && (savedUiPrefs.activeTab === "grade" || savedUiPrefs.activeTab === "planner")) {
          state.activeTab = savedUiPrefs.activeTab;
        }
      }

      const cacheMeta = VAStorage.readCacheMeta?.() || {};
      if (liveCatalogRaw) {
        const parsedLive = PE.parseCatalogStrict(liveCatalogRaw);
        if (parsedLive && parsedLive.offerings.length > 0) {
          state.catalog = parsedLive;
          state.catalogSource = "ufop_live";
          state.catalogFetchedAt = cacheMeta.catalogFetchedAt || parsedLive.generatedAt || "";
          state.hasImportedCatalog = false;
        }
      }
      if (!state.catalog && importedCatalogRaw) {
        const parsedImported = PE.parseCatalogStrict(importedCatalogRaw);
        if (parsedImported && parsedImported.offerings.length > 0) {
          state.catalog = parsedImported;
          state.catalogSource = "imported";
          state.catalogFetchedAt = cacheMeta.catalogFetchedAt || parsedImported.generatedAt || "";
          state.hasImportedCatalog = true;
        }
      }
      if (!state.catalog) {
        await reloadBundledCatalog();
      } else {
        populateDepartmentsSelect();
        updateSemesterSubtitle();
      }

      dom.loading.hidden = true;
      updateCacheIndicator();
      const importedFromHash = handleImportHashIfPresent();
      setActiveTab(importedFromHash ? "planner" : state.activeTab, false);
    } catch (err) {
      dom.loading.replaceChildren(
        el("p", {
          textContent: "Não foi possível carregar os dados acadêmicos. Verifique sua conexão e recarregue a página."
        })
      );
    }
  }

  init();
})();
