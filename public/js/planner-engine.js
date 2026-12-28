/* ==========================================================================
   Vida Acadêmica · Motor do Planejamento de Semestre UFOP (100% Offline)
   Paridade comportamental com `SemesterPlannerEngine.kt`, `UfopOfferingsCatalog.kt`
   e `grade_codec.rs` (`ufopgrade-v1`) do Vida Acadêmica App:
   - 16 horários oficiais UFOP (07:30–22:40, Manhã/Tarde/Noite) · Seg–Sex (+Sáb)
   - Múltiplos cenários (Principal, duplicar, renomear, excluir, limite semanal)
   - Detecção de conflitos em tempo real + bloqueio de horários pessoais
   - Cruzamento direto com a Grade Dinâmica (pré-requisitos, CH mínima, concluídas)
   - Backtracking de combinações sem conflito (até 24 soluções)
   - Exportação `.ufopgrade` (`ufopgrade-v1`) compatível com o app Android/iOS
   ========================================================================== */
(function () {
  "use strict";

  const SUPPORTED_SCHEMA_VERSION = 1;
  const FORMAT_UFOPGRADE_V1 = "ufopgrade-v1";

  const DAYS = [
    { key: "SEG", label: "Seg", dayOfWeek: 1 },
    { key: "TER", label: "Ter", dayOfWeek: 2 },
    { key: "QUA", label: "Qua", dayOfWeek: 3 },
    { key: "QUI", label: "Qui", dayOfWeek: 4 },
    { key: "SEX", label: "Sex", dayOfWeek: 5 }
  ];

  const TIME_SLOTS = [
    { time: "07:30", end: "08:20", turno: "manha" },
    { time: "08:20", end: "09:10", turno: "manha" },
    { time: "09:20", end: "10:10", turno: "manha" },
    { time: "10:10", end: "11:00", turno: "manha" },
    { time: "11:10", end: "12:00", turno: "manha" },
    { time: "12:00", end: "12:50", turno: "manha" },
    { time: "13:30", end: "14:20", turno: "tarde" },
    { time: "14:20", end: "15:10", turno: "tarde" },
    { time: "15:20", end: "16:10", turno: "tarde" },
    { time: "16:10", end: "17:00", turno: "tarde" },
    { time: "17:10", end: "18:00", turno: "tarde" },
    { time: "18:00", end: "18:50", turno: "tarde" },
    { time: "19:00", end: "19:50", turno: "noite" },
    { time: "19:50", end: "20:40", turno: "noite" },
    { time: "21:00", end: "21:50", turno: "noite" },
    { time: "21:50", end: "22:40", turno: "noite" }
  ];

  const DAY_NUMBER_MAP = { SEG: 1, TER: 2, QUA: 3, QUI: 4, SEX: 5, SAB: 6, DOM: 7 };
  const DAY_LABEL_MAP = { SEG: "Seg", TER: "Ter", QUA: "Qua", QUI: "Qui", SEX: "Sex", SAB: "Sáb", DOM: "Dom" };
  const SLOT_INDEX_MAP = new Map(TIME_SLOTS.map((s, idx) => [s.time, idx]));

  const DEPT_COLORS = [
    "#8C1D35", "#216B4A", "#2557B8", "#B54717", "#5F3DC4",
    "#126E7B", "#9A680E", "#A62660", "#734A34"
  ];

  function normalizeCode(raw) {
    return String(raw || "").trim().toUpperCase();
  }

  function normalizeSearch(raw) {
    return String(raw || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function slotKey(day, time) {
    return `${String(day || "").trim().toUpperCase()}_${String(time || "").trim()}`;
  }

  function dayLabel(dayKey) {
    return DAY_LABEL_MAP[normalizeCode(dayKey)] || dayKey;
  }

  function dayNumber(dayKey) {
    return DAY_NUMBER_MAP[normalizeCode(dayKey)] || 1;
  }

  function visibleSlots(turnoFilter) {
    if (!turnoFilter || turnoFilter === "all") return TIME_SLOTS;
    return TIME_SLOTS.filter((s) => s.turno === turnoFilter);
  }

  function parseCatalogStrict(rawInput) {
    try {
      const root = typeof rawInput === "string" ? JSON.parse(rawInput.trim()) : rawInput;
      if (!root || typeof root !== "object") return null;
      const schemaVersion = Number(root.schemaVersion ?? SUPPORTED_SCHEMA_VERSION);
      if (schemaVersion !== SUPPORTED_SCHEMA_VERSION) return null;
      if (!Array.isArray(root.offerings)) return null;

      const offerings = [];
      for (const rawOff of root.offerings) {
        if (!rawOff || !rawOff.code) continue;
        const code = normalizeCode(rawOff.code);
        const turmas = Array.isArray(rawOff.turmas)
          ? rawOff.turmas.map((t) => {
              const slots = Array.isArray(t.slots)
                ? t.slots.map((s) => ({
                    day: normalizeCode(s.day),
                    time: String(s.time || "").trim(),
                    end: String(s.end || "").trim(),
                    turno: String(s.turno || "").trim().toLowerCase(),
                    kind: String(s.kind || "").trim().toUpperCase(),
                    key: slotKey(s.day, s.time)
                  }))
                : [];
              return {
                id: String(t.id || t.label || "11").trim(),
                label: String(t.label || t.id || "11").trim(),
                type: String(t.type || "").trim(),
                professors: Array.isArray(t.professors)
                  ? t.professors.map((p) => String(p || "").trim()).filter(Boolean)
                  : [],
                building: String(t.building || "").trim(),
                language: String(t.language || "").trim(),
                reservation: String(t.reservation || "").trim(),
                vacanciesTotal: Number(t.vacanciesTotal) || 0,
                vacanciesRemaining: Number(t.vacanciesRemaining) || 0,
                enrolledCount: Number(t.enrolledCount) || 0,
                rawSchedule: String(t.rawSchedule || "").trim(),
                slots
              };
            })
          : [];

        offerings.push({
          code,
          name: String(rawOff.name || code).trim(),
          department: normalizeCode(rawOff.department || ""),
          departmentName: String(rawOff.departmentName || "").trim(),
          modality: String(rawOff.modality || "").trim(),
          hoursWeek: Math.max(1, Number(rawOff.hoursWeek) || 4),
          turmas,
          searchHaystack: normalizeSearch(
            `${code} ${rawOff.name || ""} ${rawOff.department || ""} ${rawOff.departmentName || ""} ` +
              turmas.map((t) => `${t.building} ${t.professors.join(" ")}`).join(" ")
          )
        });
      }

      const rawDepts = Array.isArray(root.departments) ? root.departments : [];
      const departments =
        rawDepts.length > 0
          ? rawDepts.map((d) => ({
              code: normalizeCode(d.code),
              name: String(d.name || d.code).trim()
            }))
          : Array.from(
              new Map(
                offerings
                  .filter((o) => o.department)
                  .map((o) => [o.department, { code: o.department, name: o.departmentName || o.department }])
              ).values()
            ).sort((a, b) => a.code.localeCompare(b.code));

      return {
        schemaVersion,
        semester: String(root.semester || "2026/2").trim(),
        sourceUrl: String(root.sourceUrl || "https://zeppelin10.ufop.br/HorarioAulas/").trim(),
        generatedAt: String(root.generatedAt || "").trim(),
        departmentCount: departments.length,
        courseCount: offerings.length,
        sectionCount: offerings.reduce((s, o) => s + o.turmas.length, 0),
        departments,
        offerings
      };
    } catch (_) {
      return null;
    }
  }

  function createDefaultScenario(semester) {
    const sem = String(semester || "2026/2").trim().replace(".", "/");
    return {
      id: "plan-principal",
      name: `Plano ${sem} · Principal`,
      maxHours: 24,
      items: [],
      blockedSlots: []
    };
  }

  function findOffering(offerings, code) {
    const clean = normalizeCode(code);
    return offerings.find((o) => normalizeCode(o.code) === clean) || null;
  }

  function findTurma(offering, turmaId) {
    if (!offering || !Array.isArray(offering.turmas)) return null;
    const clean = String(turmaId || "").trim().toUpperCase();
    return (
      offering.turmas.find((t) => t.id.toUpperCase() === clean) ||
      offering.turmas.find((t) => t.label.toUpperCase() === clean) ||
      null
    );
  }

  function getPlanOccupancy(scenario, offerings) {
    const byCode = new Map(offerings.map((o) => [normalizeCode(o.code), o]));
    const occupancy = new Map();
    for (const item of scenario.items || []) {
      const offering = byCode.get(normalizeCode(item.code));
      if (!offering) continue;
      const turma = findTurma(offering, item.turmaId);
      if (!turma) continue;
      const entry = { item, offering, turma };
      for (const slot of turma.slots) {
        const key = slot.key || slotKey(slot.day, slot.time);
        if (!occupancy.has(key)) occupancy.set(key, []);
        occupancy.get(key).push(entry);
      }
    }
    return occupancy;
  }

  function getConflicts(occupancy) {
    const conflicts = [];
    for (const [key, entries] of occupancy.entries()) {
      if (entries.length > 1) {
        const idx = key.indexOf("_");
        const day = idx > 0 ? key.slice(0, idx) : "";
        const time = idx > 0 ? key.slice(idx + 1) : "";
        conflicts.push({ key, day, time, entries });
      }
    }
    return conflicts.sort(
      (a, b) => dayNumber(a.day) - dayNumber(b.day) || a.time.localeCompare(b.time)
    );
  }

  function getTurmaConflictsWithPlan(code, turma, occupancy, blockedSlots) {
    const clean = normalizeCode(code);
    const blockedSet = blockedSlots instanceof Set ? blockedSlots : new Set(blockedSlots || []);
    const hits = new Set();
    for (const slot of turma.slots || []) {
      const key = slot.key || slotKey(slot.day, slot.time);
      if (blockedSet.has(key)) {
        hits.add("Bloqueado");
      }
      const existing = occupancy.get(key) || [];
      for (const ex of existing) {
        if (normalizeCode(ex.item.code) !== clean) {
          hits.add(ex.item.code);
        }
      }
    }
    return Array.from(hits);
  }

  function computeTotalWeeklyHours(scenario, offerings) {
    const byCode = new Map(offerings.map((o) => [normalizeCode(o.code), o]));
    return (scenario.items || []).reduce((sum, item) => {
      const off = byCode.get(normalizeCode(item.code));
      return sum + (off ? off.hoursWeek : 4);
    }, 0);
  }

  function evaluateCurriculumStatus(code, matrix, completedCodes, planItems) {
    const cleanCode = normalizeCode(code);
    const normalizedCompleted = new Set((completedCodes || []).map(normalizeCode));
    const node = matrix?.courses?.find((c) => normalizeCode(c.code) === cleanCode) || null;
    const period = node && node.period > 0 ? node.period : null;

    const planItem = (planItems || []).find((i) => normalizeCode(i.code) === cleanCode);
    if (planItem) {
      return {
        status: planItem.status === "ENROLLED" ? "ENROLLED" : "PLANNED",
        period,
        missingPrerequisites: [],
        missingHours: 0,
        note: null
      };
    }

    if (normalizedCompleted.has(cleanCode)) {
      return {
        status: "COMPLETED",
        period,
        missingPrerequisites: [],
        missingHours: 0,
        note: "Já concluída na Grade Dinâmica"
      };
    }

    if (matrix && node) {
      const missingPrerequisites = (node.prerequisites || [])
        .map(normalizeCode)
        .filter((p) => p && !normalizedCompleted.has(p));

      let completedHours = 0;
      for (const c of matrix.courses) {
        if (normalizedCompleted.has(normalizeCode(c.code))) {
          completedHours += c.workloadHours;
        }
      }
      const missingHours = Math.max(0, (node.minHoursRequired || 0) - completedHours);

      if (missingPrerequisites.length > 0 || missingHours > 0) {
        const parts = [];
        if (missingPrerequisites.length > 0) {
          parts.push(`Requer ${missingPrerequisites.join(", ")}`);
        }
        if (missingHours > 0) {
          parts.push(`Requer ${node.minHoursRequired}h concluídas (faltam ${missingHours}h)`);
        }
        return {
          status: "BLOCKED",
          period,
          missingPrerequisites,
          missingHours,
          note: parts.join(" · ")
        };
      }
    }

    return {
      status: "AVAILABLE",
      period,
      missingPrerequisites: [],
      missingHours: 0,
      note: null
    };
  }

  function buildCourseScopeContext(matrix) {
    if (!matrix) return null;
    const courseCode = normalizeCode(matrix.courseCode);
    const mandatoryCodes = new Set();
    const courseDepartments = new Set();

    for (const c of matrix.courses || []) {
      const code = normalizeCode(c.code);
      if (!c.isElective && code) {
        mandatoryCodes.add(code);
      }
      const dept = normalizeCode(c.departmentCode);
      if (dept && dept !== "ATIVIDADES") {
        courseDepartments.add(dept);
      }
    }

    return {
      courseCode,
      mandatoryCodes,
      courseDepartments
    };
  }

  function classifyOffering(offering, scopeContext) {
    const reservations = Array.from(
      new Set(
        (offering?.turmas || [])
          .map((t) => normalizeCode(t.reservation))
          .filter(Boolean)
      )
    );

    if (!scopeContext) {
      return {
        relation: "FACULTATIVE",
        isReservedForOtherCourse: false,
        reservations
      };
    }

    const code = normalizeCode(offering?.code);
    const dept = normalizeCode(offering?.department);
    const relation = scopeContext.mandatoryCodes.has(code)
      ? "MANDATORY"
      : scopeContext.courseDepartments.has(dept)
      ? "ELECTIVE"
      : "FACULTATIVE";

    const turmas = offering?.turmas || [];
    const allTurmasReserved = turmas.length > 0 && turmas.every((t) => Boolean(normalizeCode(t.reservation)));
    const isReservedForOtherCourse =
      allTurmasReserved && Boolean(scopeContext.courseCode) && !reservations.includes(scopeContext.courseCode);

    return {
      relation,
      isReservedForOtherCourse,
      reservations
    };
  }

  function filterOfferings(offerings, scenario, occupancy, evaluationsByCode, filters) {
    const {
      query = "",
      catalogFilter = "available",
      deptFilter = "ALL",
      slotFilter = null,
      scopeFilter = "facultatives",
      scopeContext = null
    } = filters || {};
    const normQuery = normalizeSearch(query);
    const queryTerms = normQuery ? normQuery.split(" ").filter(Boolean) : [];
    const itemsByCode = new Map((scenario.items || []).map((i) => [normalizeCode(i.code), i]));
    const blockedSet = new Set(scenario.blockedSlots || []);
    const targetSlotKey = slotFilter ? slotKey(slotFilter.day, slotFilter.time) : null;

    return offerings.filter((offering) => {
      const selectedItem = itemsByCode.get(normalizeCode(offering.code));

      if (scopeContext && catalogFilter !== "selected") {
        const cls = classifyOffering(offering, scopeContext);
        const evalObjPre = evaluationsByCode?.get(normalizeCode(offering.code));
        if (scopeFilter === "remaining") {
          if (cls.relation !== "MANDATORY") return false;
          if (evalObjPre?.status === "COMPLETED") return false;
        } else if (scopeFilter === "course") {
          if (cls.relation !== "MANDATORY") return false;
        } else if (scopeFilter === "electives") {
          if (cls.relation !== "ELECTIVE" || cls.isReservedForOtherCourse) return false;
        } else if (scopeFilter === "course_electives") {
          const okMandatory = cls.relation === "MANDATORY";
          const okElective = cls.relation === "ELECTIVE" && !cls.isReservedForOtherCourse;
          if (!okMandatory && !okElective) return false;
        }
      }

      if (deptFilter && deptFilter !== "ALL" && offering.department !== deptFilter) {
        return false;
      }

      if (queryTerms.length > 0) {
        const hay = offering.searchHaystack || normalizeSearch(`${offering.code} ${offering.name} ${offering.department}`);
        if (!queryTerms.every((t) => hay.includes(t))) return false;
      }

      if (targetSlotKey) {
        const matchesSlot = offering.turmas.some((turma) =>
          turma.slots.some((s) => (s.key || slotKey(s.day, s.time)) === targetSlotKey)
        );
        if (!matchesSlot) return false;
      }

      const evalObj = evaluationsByCode?.get(normalizeCode(offering.code));
      const evalStatus = evalObj?.status || "AVAILABLE";
      const isBlocked = evalStatus === "BLOCKED";

      if (catalogFilter === "available") {
        if (isBlocked || evalStatus === "COMPLETED") return false;
      } else if (catalogFilter === "selected") {
        if (!selectedItem) return false;
      } else if (catalogFilter === "no_conflict") {
        if (isBlocked || evalStatus === "COMPLETED") return false;
        const hasFreeTurma = offering.turmas.some(
          (turma) => getTurmaConflictsWithPlan(offering.code, turma, occupancy, blockedSet).length === 0
        );
        if (!hasFreeTurma) return false;
      }

      return true;
    });
  }

  function computeValidCombinations(scenario, offerings, maxResults = 24) {
    const items = scenario.items || [];
    if (items.length === 0 || maxResults <= 0) return [];
    const byCode = new Map(offerings.map((o) => [normalizeCode(o.code), o]));

    const optionsPerItem = [];
    for (const item of items) {
      const offering = byCode.get(normalizeCode(item.code));
      if (!offering || offering.turmas.length === 0) return [];

      if (item.status === "ENROLLED") {
        const fixed = findTurma(offering, item.turmaId);
        if (!fixed) return [];
        optionsPerItem.push([
          {
            code: item.code,
            turmaId: fixed.id,
            slotKeys: fixed.slots.map((s) => s.key || slotKey(s.day, s.time)),
            locked: true
          }
        ]);
      } else {
        // Deduplicate turmas that have identical sorted slot signatures to prune search space
        const seenSigs = new Set();
        const deduped = [];
        for (const t of offering.turmas) {
          const keys = t.slots.map((s) => s.key || slotKey(s.day, s.time));
          const sig = [...keys].sort().join(",");
          if (seenSigs.has(sig)) continue;
          seenSigs.add(sig);
          deduped.push({ code: item.code, turmaId: t.id, slotKeys: keys, locked: false });
        }
        optionsPerItem.push(deduped);
      }
    }

    const blocked = new Set(scenario.blockedSlots || []);
    const usedSlots = new Set();

    // Upfront check: fail fast if any locked (ENROLLED) items conflict with blocked slots or each other
    for (const opts of optionsPerItem) {
      if (opts.length === 1 && opts[0].locked) {
        for (const k of opts[0].slotKeys) {
          if (blocked.has(k) || usedSlots.has(k)) {
            return [];
          }
          usedSlots.add(k);
        }
      }
    }
    usedSlots.clear();

    // Order items by fewest options first (MRV heuristic) for much faster pruning
    const indexed = optionsPerItem.map((opts, origIdx) => ({ opts, origIdx }));
    indexed.sort((a, b) => a.opts.length - b.opts.length);

    const results = [];
    const chosen = new Array(optionsPerItem.length);
    const MAX_STEPS = 50000;
    let steps = 0;

    function backtrack(idx) {
      if (results.length >= maxResults || steps >= MAX_STEPS) return;
      steps++;
      if (idx === indexed.length) {
        results.push(chosen.map((c) => ({ ...c })));
        return;
      }
      const { opts, origIdx } = indexed[idx];
      for (const opt of opts) {
        if (results.length >= maxResults || steps >= MAX_STEPS) return;
        let ok = true;
        for (const k of opt.slotKeys) {
          if (usedSlots.has(k) || blocked.has(k)) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        opt.slotKeys.forEach((k) => usedSlots.add(k));
        chosen[origIdx] = { code: opt.code, turmaId: opt.turmaId };
        backtrack(idx + 1);
        opt.slotKeys.forEach((k) => usedSlots.delete(k));
      }
    }

    backtrack(0);
    return results;
  }

  function combinationSignature(items) {
    return (items || []).map((i) => `${normalizeCode(i.code)}:${String(i.turmaId || "").toUpperCase()}`).join("|");
  }

  function currentCombinationIndex(scenario, combinations) {
    if (!Array.isArray(combinations) || combinations.length === 0) return -1;
    const curSig = combinationSignature(scenario.items);
    return combinations.findIndex((c) => combinationSignature(c) === curSig);
  }

  function applyCombination(scenario, combination) {
    const byCode = new Map(combination.map((c) => [normalizeCode(c.code), c.turmaId]));
    return {
      ...scenario,
      items: (scenario.items || []).map((item) => {
        const nextTurma = byCode.get(normalizeCode(item.code));
        return nextTurma ? { ...item, turmaId: nextTurma } : item;
      })
    };
  }

  function toggleTurmaInScenario(scenario, code, turmaId) {
    const cleanCode = normalizeCode(code);
    const items = [...(scenario.items || [])];
    const idx = items.findIndex((i) => normalizeCode(i.code) === cleanCode);
    if (idx >= 0) {
      const current = items[idx];
      if (String(current.turmaId).toUpperCase() === String(turmaId).toUpperCase()) {
        items.splice(idx, 1);
        return { scenario: { ...scenario, items }, message: `${cleanCode} removida do plano` };
      }
      items[idx] = { ...current, turmaId: String(turmaId), status: "PLANNED" };
      return { scenario: { ...scenario, items }, message: `${cleanCode} alterada para turma ${turmaId}` };
    }
    items.push({ code: cleanCode, turmaId: String(turmaId), status: "PLANNED" });
    return { scenario: { ...scenario, items }, message: `${cleanCode}-${turmaId} adicionada ao plano` };
  }

  function removeDisciplineFromScenario(scenario, code) {
    const cleanCode = normalizeCode(code);
    return {
      ...scenario,
      items: (scenario.items || []).filter((i) => normalizeCode(i.code) !== cleanCode)
    };
  }

  function toggleItemStatus(scenario, code) {
    const cleanCode = normalizeCode(code);
    return {
      ...scenario,
      items: (scenario.items || []).map((item) => {
        if (normalizeCode(item.code) !== cleanCode) return item;
        return { ...item, status: item.status === "ENROLLED" ? "PLANNED" : "ENROLLED" };
      })
    };
  }

  function toggleBlockedSlot(scenario, day, time) {
    const key = slotKey(day, time);
    const set = new Set(scenario.blockedSlots || []);
    let isNowBlocked;
    if (set.has(key)) {
      set.delete(key);
      isNowBlocked = false;
    } else {
      set.add(key);
      isNowBlocked = true;
    }
    return { scenario: { ...scenario, blockedSlots: Array.from(set) }, isNowBlocked };
  }

  function colorForCode(code) {
    let hash = 0;
    const str = normalizeCode(code);
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return DEPT_COLORS[hash % DEPT_COLORS.length];
  }

  function mergeTurmaSlots(slots) {
    const sorted = [...(slots || [])].sort((a, b) => {
      const dc = dayNumber(a.day) - dayNumber(b.day);
      if (dc !== 0) return dc;
      return (SLOT_INDEX_MAP.get(a.time) ?? 99) - (SLOT_INDEX_MAP.get(b.time) ?? 99);
    });
    const merged = [];
    for (const s of sorted) {
      const prev = merged[merged.length - 1];
      const prevIdx = prev ? SLOT_INDEX_MAP.get(prev._lastSlotTime) : -10;
      const curIdx = SLOT_INDEX_MAP.get(s.time) ?? -1;
      if (prev && prev.day === s.day && curIdx === prevIdx + 1) {
        prev.endTime = s.end;
        prev.classWeight += 1;
        prev._lastSlotTime = s.time;
      } else {
        merged.push({
          day: s.day,
          dayOfWeek: dayNumber(s.day),
          startTime: s.time,
          endTime: s.end,
          classWeight: 1,
          _lastSlotTime: s.time
        });
      }
    }
    return merged.map(({ _lastSlotTime, ...rest }) => rest);
  }

  /**
   * Exporta o cenário ativo no formato canônico `.ufopgrade` (`ufopgrade-v1`),
   * compatível com o importador do aplicativo Vida Acadêmica (Android e iOS).
   */
  function exportUfopGradeV1(scenario, offerings, meta) {
    const byCode = new Map(offerings.map((o) => [normalizeCode(o.code), o]));
    const courses = [];
    const slots = [];

    for (const item of scenario.items || []) {
      const offering = byCode.get(normalizeCode(item.code));
      if (!offering) continue;
      const turma = findTurma(offering, item.turmaId);
      if (!turma) continue;

      const courseId = `ext_${offering.code.toLowerCase()}_${turma.id.toLowerCase()}`;
      const workloadHours = Math.max(15, offering.hoursWeek * 15);
      const building = turma.building || "UFOP";
      const shortLocation = building.split(/[/-]/)[0].trim().slice(0, 14) || "UFOP";

      courses.push({
        courseId,
        code: offering.code,
        name: offering.name,
        departmentId: (offering.department || "ufop").toLowerCase(),
        departmentName: offering.departmentName || offering.department || "UFOP",
        colorHex: colorForCode(offering.code),
        workloadHours,
        maxAbsences: Math.floor(workloadHours * 0.25),
        professor: turma.professors.join(", "),
        buildingAndRoom: building,
        shortLocation
      });

      const mergedBlocks = mergeTurmaSlots(turma.slots);
      mergedBlocks.forEach((blk, idx) => {
        slots.push({
          slotId: `${courseId}_s${idx + 1}`,
          courseId,
          dayOfWeek: blk.dayOfWeek,
          startTime: blk.startTime,
          endTime: blk.endTime,
          building,
          room: turma.label || turma.id,
          shortLocation,
          classWeight: blk.classWeight
        });
      });
    }

    return {
      format: FORMAT_UFOPGRADE_V1,
      exportedAt: new Date().toISOString(),
      studentName: meta?.studentName || scenario.name || "Estudante UFOP",
      courseName: meta?.courseName || "",
      semester: String(meta?.semester || "2026.2").replace("/", "."),
      campusId: "op_cruzeiro",
      courses,
      slots
    };
  }

  function summarizeRemainingVsOfferings(matrix, completedCodes, offerings, planItems = []) {
    if (!matrix) {
      return {
        totalRemainingMandatory: 0,
        offeredAvailable: [],
        offeredBlocked: [],
        inPlan: [],
        notOffered: []
      };
    }
    const completedSet = new Set((completedCodes || []).map(normalizeCode));
    const offeringsByCode = new Map((offerings || []).map((o) => [normalizeCode(o.code), o]));
    const offeredAvailable = [];
    const offeredBlocked = [];
    const inPlan = [];
    const notOffered = [];

    for (const course of matrix.courses || []) {
      if (course.isElective) continue;
      const code = normalizeCode(course.code);
      if (completedSet.has(code)) continue;
      const evalObj = evaluateCurriculumStatus(code, matrix, completedCodes, planItems);
      const offering = offeringsByCode.get(code) || null;
      const record = {
        code: course.code,
        name: course.name,
        period: course.period,
        workloadHours: course.workloadHours,
        evalStatus: evalObj.status,
        note: evalObj.note,
        missingPrerequisites: evalObj.missingPrerequisites || [],
        missingHours: evalObj.missingHours || 0,
        offering
      };
      if (!offering) {
        notOffered.push(record);
      } else if (evalObj.status === "PLANNED" || evalObj.status === "ENROLLED") {
        inPlan.push(record);
      } else if (evalObj.status === "BLOCKED") {
        offeredBlocked.push(record);
      } else {
        offeredAvailable.push(record);
      }
    }

    const sortFn = (a, b) => a.period - b.period || a.code.localeCompare(b.code);
    offeredAvailable.sort(sortFn);
    offeredBlocked.sort(sortFn);
    inPlan.sort(sortFn);
    notOffered.sort(sortFn);

    return {
      totalRemainingMandatory: offeredAvailable.length + offeredBlocked.length + inPlan.length + notOffered.length,
      offeredAvailable,
      offeredBlocked,
      inPlan,
      notOffered
    };
  }

  globalThis.VAPlannerEngine = {
    SUPPORTED_SCHEMA_VERSION,
    FORMAT_UFOPGRADE_V1,
    DAYS,
    TIME_SLOTS,
    normalizeCode,
    normalizeSearch,
    slotKey,
    dayLabel,
    dayNumber,
    visibleSlots,
    parseCatalogStrict,
    createDefaultScenario,
    findOffering,
    findTurma,
    getPlanOccupancy,
    getConflicts,
    getTurmaConflictsWithPlan,
    computeTotalWeeklyHours,
    evaluateCurriculumStatus,
    buildCourseScopeContext,
    classifyOffering,
    filterOfferings,
    summarizeRemainingVsOfferings,
    computeValidCombinations,
    combinationSignature,
    currentCombinationIndex,
    applyCombination,
    toggleTurmaInScenario,
    removeDisciplineFromScenario,
    toggleItemStatus,
    toggleBlockedSlot,
    colorForCode,
    mergeTurmaSlots,
    exportUfopGradeV1
  };
})();
