/* ==========================================================================
   Vida Acadêmica · Ferramentas, Prompts e Resources do Servidor MCP
   Permite que qualquer IA (Claude, Cursor, Antigravity, VS Code, ChatGPT)
   consulte matrizes UFOP, analise disciplinas restantes, gere grades sem
   conflito e produza links 1-clique (#import=...) para o Web App.
   ========================================================================== */

const DEFAULT_PUBLIC_BASE_URL = "https://vida-academica-ufop.cloud.run";

function compactTurma(t) {
  return {
    id: t.id,
    label: t.label,
    type: t.type,
    schedule: t.rawSchedule,
    slots: (t.slots || []).map((s) => `${s.day}_${s.time}`),
    turnos: Array.from(new Set((t.slots || []).map((s) => s.turno).filter(Boolean))),
    professors: t.professors || [],
    building: t.building || "",
    reservation: t.reservation || "",
    vacanciesRemaining: t.vacanciesRemaining,
    vacanciesTotal: t.vacanciesTotal
  };
}

function compactOffering(off, evalObj = null, clsObj = null) {
  return {
    code: off.code,
    name: off.name,
    department: off.department,
    hoursWeek: off.hoursWeek,
    modality: off.modality,
    relation: clsObj?.relation || undefined,
    period: evalObj?.period ?? undefined,
    curriculumStatus: evalObj?.status || undefined,
    note: evalObj?.note || undefined,
    turmas: (off.turmas || []).map(compactTurma)
  };
}

function expandBlockedTurnos(PE, blockedSlots = [], blockedTurnos = []) {
  const out = new Set((blockedSlots || []).map((s) => String(s || "").trim().toUpperCase()).filter(Boolean));
  const turnoSet = new Set((blockedTurnos || []).map((t) => String(t || "").trim().toLowerCase()));
  if (turnoSet.size > 0) {
    for (const day of PE.DAYS) {
      for (const slot of PE.TIME_SLOTS) {
        if (turnoSet.has(slot.turno)) {
          out.add(PE.slotKey(day.key, slot.time));
        }
      }
    }
  }
  return Array.from(out);
}

function formatReadableTimetable(PE, scenario, offerings) {
  const byCode = new Map(offerings.map((o) => [PE.normalizeCode(o.code), o]));
  const byDay = new Map(PE.DAYS.map((d) => [d.key, []]));
  byDay.set("SAB", []);

  for (const item of scenario.items || []) {
    const off = byCode.get(PE.normalizeCode(item.code));
    const turma = off ? PE.findTurma(off, item.turmaId) : null;
    if (!off || !turma) continue;
    const blocks = PE.mergeTurmaSlots(turma.slots);
    for (const b of blocks) {
      const list = byDay.get(b.day) || [];
      list.push({
        startTime: b.startTime,
        endTime: b.endTime,
        code: off.code,
        name: off.name,
        turma: turma.label,
        building: turma.building || ""
      });
      byDay.set(b.day, list);
    }
  }

  const lines = [];
  for (const [dayKey, entries] of byDay.entries()) {
    if (entries.length === 0) continue;
    entries.sort((a, b) => a.startTime.localeCompare(b.startTime));
    const formatted = entries
      .map((e) => `${e.startTime}-${e.endTime} ${e.code} (T.${e.turma})`)
      .join(" | ");
    lines.push(`${PE.dayLabel(dayKey)}: ${formatted}`);
  }
  return lines.join("\n");
}

function scoreCombination(PE, combination, offeringsByCode, preferredTurno) {
  let score = 0;
  const daysUsed = new Set();
  for (const pick of combination) {
    const off = offeringsByCode.get(PE.normalizeCode(pick.code));
    const turma = off ? PE.findTurma(off, pick.turmaId) : null;
    if (!turma) continue;
    if (turma.vacanciesRemaining > 0) score += 20;
    else score -= 15;
    for (const s of turma.slots || []) {
      daysUsed.add(s.day);
      if (preferredTurno && s.turno === preferredTurno) score += 10;
    }
  }
  // Slightly prefer compact schedules (fewer distinct days)
  score -= daysUsed.size * 3;
  return score;
}

export function createMcpCapabilities(runtime, { publicBaseUrl = process.env.PUBLIC_BASE_URL || DEFAULT_PUBLIC_BASE_URL } = {}) {
  const cleanBaseUrl = String(publicBaseUrl || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, "");
  const { CE, PE, matrices, offeringsService } = runtime;

  const toolDefinitions = [
    {
      name: "list_courses_and_matrices",
      description:
        "Lista ou pesquisa as matrizes curriculares da UFOP (54 vigentes + 33 históricas) por nome de curso, código (ex: AUT, BCC, ADM), campus ou matrícula/RA (ex: 24.2.1165) para resolver a versão curricular correta.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Texto de busca livre (curso, código, campus ou ano)." },
          courseCode: { type: "string", description: "Código curto do curso na UFOP (ex: AUT, BCC, ADM, ECO, DIR)." },
          registrationNumber: {
            type: "string",
            description: "Matrícula/RA da UFOP (ex: 24.2.1165 ou 2024/2) para identificar automaticamente a vigência compatível."
          },
          limit: { type: "integer", minimum: 1, maximum: 100, description: "Máximo de matrizes retornadas (padrão: 20)." }
        }
      }
    },
    {
      name: "get_curriculum_status",
      description:
        "Avalia a Grade Dinâmica de um estudante da UFOP com base na matriz e disciplinas já concluídas, retornando percentual de progresso, carga horária, disciplinas disponíveis para cursar agora e disciplinas bloqueadas com seus pré-requisitos pendentes.",
      inputSchema: {
        type: "object",
        properties: {
          matrixId: { type: "string", description: "ID da matriz (obtido via list_courses_and_matrices)." },
          courseCode: { type: "string", description: "Código do curso (alternativa a matrixId, ex: AUT)." },
          courseName: { type: "string", description: "Nome do curso (alternativa a matrixId)." },
          registrationNumber: { type: "string", description: "Matrícula/RA para resolver vigência caso use courseCode/courseName." },
          completedCodes: {
            type: "array",
            items: { type: "string" },
            description: "Códigos das disciplinas já concluídas (ex: ['MTM122', 'BCC701'])."
          }
        }
      }
    },
    {
      name: "get_remaining_offerings",
      description:
        "Cruza as disciplinas que ainda FALTAM cursar na Grade Dinâmica do estudante com o catálogo de ofertas do semestre da UFOP, separando obrigatórias ofertadas e liberadas agora, ofertadas porém bloqueadas por pré-requisito e pendentes sem oferta neste semestre.",
      inputSchema: {
        type: "object",
        properties: {
          matrixId: { type: "string", description: "ID da matriz curricular." },
          courseCode: { type: "string", description: "Código do curso (ex: AUT) se não tiver matrixId." },
          registrationNumber: { type: "string", description: "Matrícula/RA opcional." },
          completedCodes: {
            type: "array",
            items: { type: "string" },
            description: "Códigos das disciplinas já concluídas na Grade Dinâmica."
          },
          preferredTurno: {
            type: "string",
            enum: ["manha", "tarde", "noite"],
            description: "Opcional: filtra/prioriza turmas com aulas nesse turno."
          },
          includeBlocked: { type: "boolean", description: "Incluir disciplinas pendentes bloqueadas por pré-requisito (padrão: true)." },
          includeElectives: { type: "boolean", description: "Incluir também eletivas liberadas dos departamentos do curso (padrão: false)." },
          semester: { type: "string", description: "Semestre desejado (ex: 2026/2). Usa o catálogo ativo por padrão." }
        }
      }
    },
    {
      name: "search_offerings",
      description:
        "Pesquisa disciplinas e turmas ofertadas no semestre da UFOP por código, nome, departamento, professor, prédio, turno, dia da semana ou vagas disponíveis, podendo cruzar com a Grade Dinâmica.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Busca textual (código, nome, professor, prédio ou departamento)." },
          codes: { type: "array", items: { type: "string" }, description: "Lista exata de códigos de disciplina para consultar." },
          department: { type: "string", description: "Sigla do departamento (ex: DECOM, DECAT, DEMAT)." },
          turno: { type: "string", enum: ["manha", "tarde", "noite"], description: "Filtrar turmas que tenham aulas neste turno." },
          day: { type: "string", enum: ["SEG", "TER", "QUA", "QUI", "SEX", "SAB"], description: "Filtrar turmas com aula neste dia." },
          onlyWithVacancies: { type: "boolean", description: "Retornar apenas disciplinas com turma contendo vagas > 0." },
          matrixId: { type: "string", description: "Opcional: ID da matriz para classificar obrigatórias/eletivas/pré-requisitos." },
          completedCodes: { type: "array", items: { type: "string" }, description: "Disciplinas já concluídas." },
          scope: {
            type: "string",
            enum: ["remaining", "course", "course_electives", "electives", "all"],
            description: "Escopo em relação à matriz (padrão: all)."
          },
          limit: { type: "integer", minimum: 1, maximum: 60, description: "Máximo de ofertas retornadas (padrão: 25)." }
        }
      }
    },
    {
      name: "plan_semester",
      description:
        "Monta automaticamente combinações de turmas SEM CONFLITO de horário para o semestre da UFOP usando backtracking. Pode receber códigos específicos ou escolher automaticamente as disciplinas pendentes prioritárias da Grade Dinâmica respeitando carga máxima, turno preferido, horários bloqueados e turmas travadas.",
      inputSchema: {
        type: "object",
        properties: {
          desiredCodes: {
            type: "array",
            items: { type: "string" },
            description: "Códigos desejados para o semestre (ex: ['CAT166', 'BCC740', 'CAT175']). Se omitido com matrixId, escolhe automaticamente pendentes liberadas até maxHours."
          },
          lockedItems: {
            type: "array",
            items: {
              type: "object",
              properties: {
                code: { type: "string" },
                turmaId: { type: "string" }
              },
              required: ["code", "turmaId"]
            },
            description: "Turmas travadas/matriculadas que não podem ser alteradas."
          },
          blockedSlots: {
            type: "array",
            items: { type: "string" },
            description: "Slots indisponíveis no formato DIA_HH:MM (ex: ['SEG_07:30', 'SEX_19:00'])."
          },
          blockedTurnos: {
            type: "array",
            items: { type: "string", enum: ["manha", "tarde", "noite"] },
            description: "Turnos inteiros indisponíveis (ex: ['noite'] para evitar aulas noturnas)."
          },
          preferredTurno: {
            type: "string",
            enum: ["manha", "tarde", "noite"],
            description: "Turno preferido para ranquear as combinações sem conflito."
          },
          maxHours: { type: "integer", minimum: 4, maximum: 40, description: "Limite de horas semanais ao sugerir automaticamente (padrão: 24)." },
          maxCombinations: { type: "integer", minimum: 1, maximum: 20, description: "Quantidade máxima de combinações retornadas (padrão: 6)." },
          matrixId: { type: "string", description: "Opcional: ID da matriz curricular do aluno." },
          courseCode: { type: "string", description: "Opcional: código do curso (ex: AUT)." },
          registrationNumber: { type: "string", description: "Opcional: RA para resolver matriz." },
          completedCodes: { type: "array", items: { type: "string" }, description: "Códigos já concluídos na Grade Dinâmica." }
        }
      }
    },
    {
      name: "validate_schedule",
      description:
        "Valida uma proposta de grade semanal da UFOP verificando conflitos de horário, colisões com horários bloqueados, pré-requisitos pendentes, disciplinas já concluídas, vagas e carga horária semanal.",
      inputSchema: {
        type: "object",
        required: ["items"],
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              required: ["code", "turmaId"],
              properties: {
                code: { type: "string" },
                turmaId: { type: "string" },
                status: { type: "string", enum: ["PLANNED", "ENROLLED"] }
              }
            }
          },
          blockedSlots: { type: "array", items: { type: "string" } },
          blockedTurnos: { type: "array", items: { type: "string", enum: ["manha", "tarde", "noite"] } },
          matrixId: { type: "string" },
          completedCodes: { type: "array", items: { type: "string" } }
        }
      }
    },
    {
      name: "refresh_ufop_offerings",
      description:
        "Consulta o site oficial de Horário de Aulas da UFOP (zeppelin10.ufop.br/HorarioAulas/) para listar semestres disponíveis e opcionalmente sincronizar as ofertas ao vivo no cache do servidor.",
      inputSchema: {
        type: "object",
        properties: {
          semester: { type: "string", description: "Semestre alvo (ex: 2026/2). Se omitido, usa o semestre padrão do Zeppelin10." },
          sync: { type: "boolean", description: "Se true, puxa as ofertas completas do Zeppelin10 (usa cache recente se disponível)." },
          force: { type: "boolean", description: "Forçar nova coleta ignorando cache de 30 min (respeita cooldown de 5 min)." }
        }
      }
    },
    {
      name: "generate_webapp_import_link",
      description:
        "Gera um link direto 1-clique (https://vida-academica-ufop.cloud.run/#import=...) para o estudante abrir o planejamento criado pela IA diretamente no Web App Vida Acadêmica e salvá-lo no cache do navegador (além de opcionalmente gerar o JSON .ufopgrade para o app mobile).",
      inputSchema: {
        type: "object",
        required: ["items"],
        properties: {
          scenarioName: { type: "string", description: "Nome do cenário (ex: 'Plano IA · Manhã 20h')." },
          items: {
            type: "array",
            items: {
              type: "object",
              required: ["code", "turmaId"],
              properties: {
                code: { type: "string" },
                turmaId: { type: "string" },
                status: { type: "string", enum: ["PLANNED", "ENROLLED"] }
              }
            }
          },
          blockedSlots: { type: "array", items: { type: "string" } },
          blockedTurnos: { type: "array", items: { type: "string", enum: ["manha", "tarde", "noite"] } },
          maxHours: { type: "integer", minimum: 4, maximum: 48 },
          matrixId: { type: "string", description: "Opcional: matriz para manter sincronizada." },
          registrationNumber: { type: "string", description: "Opcional: RA do estudante." },
          includeUfopGrade: { type: "boolean", description: "Incluir também payload ufopgrade-v1 compatível com o app Android/iOS." }
        }
      }
    }
  ];

  const promptDefinitions = [
    {
      name: "planejar_semestre_ufop",
      description: "Fluxo completo para planejar o próximo semestre de um estudante da UFOP sem conflitos e gerar link de importação para o Web App.",
      arguments: [
        { name: "curso_ou_ra", description: "Curso/código (ex: AUT, BCC) e/ou matrícula/RA (ex: 24.2.1165).", required: true },
        { name: "preferencias", description: "Preferências do estudante (turno, limite de horas, dias livres).", required: false }
      ]
    },
    {
      name: "analisar_progresso_grade",
      description: "Analisa o andamento da Grade Dinâmica, disciplinas que faltam cursar e gargalos de pré-requisitos.",
      arguments: [
        { name: "matrix_id", description: "ID da matriz ou código do curso.", required: true }
      ]
    }
  ];

  const resourceDefinitions = [
    {
      uri: "ufop://catalog/summary",
      name: "Resumo do Catálogo de Ofertas UFOP",
      description: "Semestre ativo, fonte das ofertas, departamentos e estatísticas gerais do catálogo.",
      mimeType: "application/json"
    },
    {
      uri: "ufop://matrices/index",
      name: "Índice de Matrizes Curriculares UFOP",
      description: "Lista compacta de todas as matrizes curriculares vigentes e históricas suportadas.",
      mimeType: "application/json"
    }
  ];

  async function callTool(name, rawArgs = {}) {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};

    if (name === "list_courses_and_matrices") {
      const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
      let list = matrices;
      if (args.courseCode) {
        const cc = CE.normalizeCode(args.courseCode);
        list = matrices.filter((m) => CE.normalizeCode(m.courseCode) === cc);
      }
      if (args.query) {
        list = CE.searchMatrices(list, String(args.query));
      }
      const reg = String(args.registrationNumber || "").trim();
      const parsedTerm = reg ? CE.parseSemesterTerm(reg) : null;
      let resolvedBest = null;
      if (args.courseCode && reg) {
        const best = CE.resolveBestMatrixForCourse(matrices, args.courseCode, reg);
        if (best?.matrix) {
          resolvedBest = {
            matrixId: best.matrix.id,
            courseCode: best.matrix.courseCode,
            courseName: best.matrix.courseName,
            curriculumLabel: best.matrix.curriculumLabel,
            validity: CE.formatValidityLabel(best.matrix),
            isExactVersionMatch: best.isExactVersionMatch
          };
        }
      }

      return {
        totalMatricesInCatalog: matrices.length,
        parsedRegistrationTerm: parsedTerm ? CE.formatTermLabel(parsedTerm) : null,
        recommendedMatrix: resolvedBest,
        matches: list.slice(0, limit).map((m) => ({
          id: m.id,
          courseCode: m.courseCode,
          courseName: m.courseName,
          curriculumLabel: m.curriculumLabel,
          campus: m.campus,
          degree: m.degree,
          validity: CE.formatValidityLabel(m),
          totalPeriods: m.totalPeriods,
          courseCount: m.courses.length,
          totalGridHours: m.totalGridHours,
          compatibleWithRegistration: parsedTerm ? CE.isTermWithinMatrixValidity(parsedTerm, m) : null
        }))
      };
    }

    if (name === "get_curriculum_status") {
      const matrix = runtime.resolveMatrix(args);
      if (!matrix) {
        throw new Error("Matriz curricular não encontrada. Use list_courses_and_matrices para obter um matrixId ou informe courseCode válido.");
      }
      const completed = CE.sanitizeCompleted(matrix, Array.isArray(args.completedCodes) ? args.completedCodes : []);
      const summary = CE.summarize(matrix, completed);
      const remaining = CE.getRemainingCourses(matrix, completed);

      return {
        matrix: {
          id: matrix.id,
          courseCode: matrix.courseCode,
          courseName: matrix.courseName,
          curriculumLabel: matrix.curriculumLabel,
          validity: CE.formatValidityLabel(matrix),
          campus: matrix.campus
        },
        summary: {
          completionPercent: summary.completionPercent,
          completedCount: summary.completedCount,
          totalCount: summary.totalCount,
          completedHours: summary.completedHours,
          totalGridHours: summary.totalGridHours,
          remainingCount: remaining.remainingCount,
          remainingHours: remaining.remainingHours,
          remainingMandatoryCount: remaining.remainingMandatoryCount,
          remainingElectivesCount: remaining.remainingElectivesCount
        },
        availableToTake: remaining.available.map((c) => ({
          code: c.code,
          name: c.name,
          period: c.period,
          workloadHours: c.workloadHours,
          isElective: c.isElective
        })),
        lockedCourses: remaining.locked.map((c) => ({
          code: c.code,
          name: c.name,
          period: c.period,
          workloadHours: c.workloadHours,
          missingPrerequisites: c.missingPrerequisites,
          missingHours: c.missingHours
        })),
        periods: summary.periods
      };
    }

    if (name === "get_remaining_offerings") {
      const matrix = runtime.resolveMatrix(args);
      if (!matrix) {
        throw new Error("Matriz curricular não encontrada. Informe matrixId ou courseCode (ex: AUT).");
      }
      const { catalog, source, fetchedAt } = runtime.getActiveCatalog(args.semester);
      const completed = CE.sanitizeCompleted(matrix, Array.isArray(args.completedCodes) ? args.completedCodes : []);
      const summaryRem = PE.summarizeRemainingVsOfferings(matrix, completed, catalog.offerings, []);
      const preferredTurno = args.preferredTurno ? String(args.preferredTurno).toLowerCase() : "";

      const filterByTurno = (turmas) =>
        preferredTurno
          ? turmas.filter((t) => (t.slots || []).some((s) => s.turno === preferredTurno))
          : turmas;

      const mapRecord = (rec) => {
        const allTurmas = rec.offering ? rec.offering.turmas : [];
        const matchingTurmas = filterByTurno(allTurmas);
        return {
          code: rec.code,
          name: rec.name,
          period: rec.period,
          workloadHours: rec.workloadHours,
          hoursWeek: rec.offering?.hoursWeek ?? Math.round(rec.workloadHours / 15),
          status: rec.evalStatus,
          missingPrerequisites: rec.missingPrerequisites,
          missingHours: rec.missingHours,
          turmas: (matchingTurmas.length > 0 ? matchingTurmas : allTurmas).map(compactTurma),
          matchedPreferredTurno: preferredTurno ? matchingTurmas.length > 0 : true
        };
      };

      const result = {
        semester: catalog.semester,
        catalogSource: source,
        catalogFetchedAt: fetchedAt,
        matrix: {
          id: matrix.id,
          courseCode: matrix.courseCode,
          courseName: matrix.courseName,
          curriculumLabel: matrix.curriculumLabel
        },
        counts: {
          totalRemainingMandatory: summaryRem.totalRemainingMandatory,
          offeredAvailable: summaryRem.offeredAvailable.length,
          offeredBlocked: summaryRem.offeredBlocked.length,
          notOfferedThisSemester: summaryRem.notOffered.length
        },
        offeredAvailable: summaryRem.offeredAvailable.map(mapRecord),
        offeredBlocked: args.includeBlocked === false ? [] : summaryRem.offeredBlocked.map(mapRecord),
        notOfferedThisSemester: summaryRem.notOffered.map((r) => ({
          code: r.code,
          name: r.name,
          period: r.period,
          workloadHours: r.workloadHours,
          status: r.evalStatus,
          missingPrerequisites: r.missingPrerequisites
        }))
      };

      if (args.includeElectives) {
        const scopeCtx = PE.buildCourseScopeContext(matrix);
        const electives = [];
        for (const off of catalog.offerings) {
          const cls = PE.classifyOffering(off, scopeCtx);
          if (cls.relation !== "ELECTIVE" || cls.isReservedForOtherCourse) continue;
          const ev = PE.evaluateCurriculumStatus(off.code, matrix, completed, []);
          if (ev.status !== "AVAILABLE") continue;
          if (preferredTurno && !off.turmas.some((t) => (t.slots || []).some((s) => s.turno === preferredTurno))) {
            continue;
          }
          electives.push(compactOffering(off, ev, cls));
          if (electives.length >= 25) break;
        }
        result.electivesAvailableSample = electives;
      }

      return result;
    }

    if (name === "search_offerings") {
      const { catalog, source } = runtime.getActiveCatalog();
      const matrix = runtime.resolveMatrix(args);
      const completed = matrix && Array.isArray(args.completedCodes)
        ? CE.sanitizeCompleted(matrix, args.completedCodes)
        : [];
      const scopeContext = matrix ? PE.buildCourseScopeContext(matrix) : null;
      const limit = Math.max(1, Math.min(60, Number(args.limit) || 25));
      const codeSet = Array.isArray(args.codes) && args.codes.length > 0
        ? new Set(args.codes.map(PE.normalizeCode))
        : null;
      const turno = args.turno ? String(args.turno).toLowerCase() : "";
      const day = args.day ? PE.normalizeCode(args.day) : "";
      const dept = args.department ? PE.normalizeCode(args.department) : "ALL";
      const scope = args.scope || "all";

      const evalMap = new Map();
      const clsMap = new Map();
      const emptyScenario = PE.createDefaultScenario(catalog.semester);
      const emptyOcc = new Map();

      let pool = catalog.offerings;
      if (codeSet) {
        pool = pool.filter((o) => codeSet.has(PE.normalizeCode(o.code)));
      }

      pool.forEach((o) => {
        evalMap.set(o.code, PE.evaluateCurriculumStatus(o.code, matrix, completed, []));
        clsMap.set(o.code, PE.classifyOffering(o, scopeContext));
      });

      let filtered = PE.filterOfferings(pool, emptyScenario, emptyOcc, evalMap, {
        query: args.query || "",
        catalogFilter: "all",
        deptFilter: dept,
        scopeFilter: scope === "all" ? "facultatives" : scope,
        scopeContext: scope === "all" ? null : scopeContext
      });

      if (turno) {
        filtered = filtered.filter((o) => o.turmas.some((t) => (t.slots || []).some((s) => s.turno === turno)));
      }
      if (day) {
        filtered = filtered.filter((o) => o.turmas.some((t) => (t.slots || []).some((s) => s.day === day)));
      }
      if (args.onlyWithVacancies) {
        filtered = filtered.filter((o) => o.turmas.some((t) => t.vacanciesRemaining > 0));
      }

      return {
        semester: catalog.semester,
        catalogSource: source,
        totalMatches: filtered.length,
        returned: Math.min(filtered.length, limit),
        offerings: filtered
          .slice(0, limit)
          .map((o) => compactOffering(o, evalMap.get(o.code), clsMap.get(o.code)))
      };
    }

    if (name === "plan_semester") {
      const { catalog, source } = runtime.getActiveCatalog();
      const offeringsByCode = new Map(catalog.offerings.map((o) => [PE.normalizeCode(o.code), o]));
      const matrix = runtime.resolveMatrix(args);
      const completed = matrix && Array.isArray(args.completedCodes)
        ? CE.sanitizeCompleted(matrix, args.completedCodes)
        : [];
      const maxHours = Math.max(4, Math.min(40, Number(args.maxHours) || 24));
      const maxCombinations = Math.max(1, Math.min(20, Number(args.maxCombinations) || 6));
      const preferredTurno = args.preferredTurno ? String(args.preferredTurno).toLowerCase() : "";
      const blockedSlots = expandBlockedTurnos(PE, args.blockedSlots, args.blockedTurnos);

      const items = [];
      const seenCodes = new Set();
      const warnings = [];

      for (const locked of Array.isArray(args.lockedItems) ? args.lockedItems : []) {
        const code = PE.normalizeCode(locked.code);
        const off = offeringsByCode.get(code);
        if (!off) {
          warnings.push(`Disciplina travada não encontrada nas ofertas: ${code}`);
          continue;
        }
        const turma = PE.findTurma(off, locked.turmaId);
        if (!turma) {
          warnings.push(`Turma ${locked.turmaId} não encontrada em ${code}`);
          continue;
        }
        items.push({ code, turmaId: turma.id, status: "ENROLLED" });
        seenCodes.add(code);
      }

      let desiredCodes = Array.isArray(args.desiredCodes)
        ? args.desiredCodes.map(PE.normalizeCode).filter(Boolean)
        : [];

      let autoSelectedFromGrid = false;
      if (desiredCodes.length === 0 && matrix) {
        autoSelectedFromGrid = true;
        const remSummary = PE.summarizeRemainingVsOfferings(matrix, completed, catalog.offerings, items);
        let runningHours = PE.computeTotalWeeklyHours({ items }, catalog.offerings);
        for (const rec of remSummary.offeredAvailable) {
          const code = PE.normalizeCode(rec.code);
          if (seenCodes.has(code)) continue;
          const off = rec.offering;
          if (!off) continue;
          const hasNonBlockedTurma = off.turmas.some((t) =>
            (t.slots || []).every((s) => !blockedSlots.includes(s.key || PE.slotKey(s.day, s.time)))
          );
          if (!hasNonBlockedTurma) continue;
          if (runningHours + off.hoursWeek > maxHours) continue;
          desiredCodes.push(code);
          runningHours += off.hoursWeek;
        }
      }

      for (const code of desiredCodes) {
        if (seenCodes.has(code)) continue;
        const off = offeringsByCode.get(code);
        if (!off || off.turmas.length === 0) {
          warnings.push(`Disciplina não ofertada no semestre ${catalog.semester}: ${code}`);
          continue;
        }
        if (matrix) {
          const ev = PE.evaluateCurriculumStatus(code, matrix, completed, []);
          if (ev.status === "COMPLETED") {
            warnings.push(`${code} já consta como concluída na Grade Dinâmica.`);
          } else if (ev.status === "BLOCKED") {
            warnings.push(`${code} está bloqueada na matriz (${ev.note}).`);
          }
        }
        items.push({ code, turmaId: off.turmas[0].id, status: "PLANNED" });
        seenCodes.add(code);
      }

      if (items.length === 0) {
        return {
          semester: catalog.semester,
          catalogSource: source,
          combinationsCount: 0,
          warnings: warnings.length > 0 ? warnings : ["Nenhuma disciplina válida informada ou disponível para planejar."],
          combinations: []
        };
      }

      const baseScenario = {
        id: "mcp-plan",
        name: `Plano IA ${catalog.semester}`,
        maxHours,
        items,
        blockedSlots
      };

      const rawCombos = PE.computeValidCombinations(baseScenario, catalog.offerings, 24);
      const ranked = rawCombos
        .map((combo) => ({
          combo,
          score: scoreCombination(PE, combo, offeringsByCode, preferredTurno)
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, maxCombinations);

      const combinations = ranked.map(({ combo, score }, idx) => {
        const applied = PE.applyCombination(baseScenario, combo);
        const totalWeeklyHours = PE.computeTotalWeeklyHours(applied, catalog.offerings);
        const detailedItems = applied.items.map((it) => {
          const off = offeringsByCode.get(PE.normalizeCode(it.code));
          const turma = off ? PE.findTurma(off, it.turmaId) : null;
          return {
            code: it.code,
            name: off?.name || it.code,
            turmaId: it.turmaId,
            turmaLabel: turma?.label || it.turmaId,
            status: it.status,
            hoursWeek: off?.hoursWeek || 0,
            schedule: turma?.rawSchedule || "",
            professors: turma?.professors || [],
            building: turma?.building || "",
            vacanciesRemaining: turma?.vacanciesRemaining ?? 0,
            vacanciesTotal: turma?.vacanciesTotal ?? 0
          };
        });

        return {
          option: idx + 1,
          score,
          totalWeeklyHours,
          items: detailedItems,
          timetableText: formatReadableTimetable(PE, applied, catalog.offerings)
        };
      });

      return {
        semester: catalog.semester,
        catalogSource: source,
        autoSelectedFromGrid,
        requestedCodes: items.map((i) => i.code),
        blockedSlotsCount: blockedSlots.length,
        warnings,
        combinationsCount: combinations.length,
        combinations
      };
    }

    if (name === "validate_schedule") {
      const { catalog } = runtime.getActiveCatalog();
      const offeringsByCode = new Map(catalog.offerings.map((o) => [PE.normalizeCode(o.code), o]));
      const matrix = runtime.resolveMatrix(args);
      const completed = matrix && Array.isArray(args.completedCodes)
        ? CE.sanitizeCompleted(matrix, args.completedCodes)
        : [];
      const blockedSlots = expandBlockedTurnos(PE, args.blockedSlots, args.blockedTurnos);
      const blockedSet = new Set(blockedSlots);

      const validItems = [];
      const issues = [];
      for (const raw of Array.isArray(args.items) ? args.items : []) {
        const code = PE.normalizeCode(raw.code);
        const off = offeringsByCode.get(code);
        if (!off) {
          issues.push({ type: "NOT_OFFERED", code, message: `${code} não encontrada nas ofertas de ${catalog.semester}.` });
          continue;
        }
        const turma = PE.findTurma(off, raw.turmaId);
        if (!turma) {
          issues.push({
            type: "INVALID_TURMA",
            code,
            message: `Turma ${raw.turmaId} inexistente em ${code}. Disponíveis: ${off.turmas.map((t) => t.id).join(", ")}.`
          });
          continue;
        }
        if (turma.vacanciesRemaining <= 0) {
          issues.push({ type: "NO_VACANCIES", code, turmaId: turma.id, message: `${code} T.${turma.label} está com 0 vagas restantes.` });
        }
        for (const s of turma.slots || []) {
          const k = s.key || PE.slotKey(s.day, s.time);
          if (blockedSet.has(k)) {
            issues.push({ type: "BLOCKED_SLOT", code, slot: k, message: `${code} T.${turma.label} colide com horário bloqueado ${k}.` });
          }
        }
        if (matrix) {
          const ev = PE.evaluateCurriculumStatus(code, matrix, completed, []);
          if (ev.status === "COMPLETED") {
            issues.push({ type: "ALREADY_COMPLETED", code, message: `${code} já concluída na Grade Dinâmica.` });
          } else if (ev.status === "BLOCKED") {
            issues.push({ type: "PREREQ_BLOCKED", code, message: `${code} bloqueada por pré-requisito (${ev.note}).` });
          }
        }
        validItems.push({ code, turmaId: turma.id, status: raw.status === "ENROLLED" ? "ENROLLED" : "PLANNED" });
      }

      const scenario = { id: "validate", name: "Validação", maxHours: 24, items: validItems, blockedSlots };
      const occ = PE.getPlanOccupancy(scenario, catalog.offerings);
      const conflicts = PE.getConflicts(occ).map((c) => ({
        day: c.day,
        time: c.time,
        courses: c.entries.map((e) => `${e.item.code} (T.${e.turma.label})`)
      }));
      const totalWeeklyHours = PE.computeTotalWeeklyHours(scenario, catalog.offerings);

      return {
        semester: catalog.semester,
        valid: conflicts.length === 0 && issues.every((i) => i.type === "NO_VACANCIES"),
        totalWeeklyHours,
        itemCount: validItems.length,
        conflicts,
        issues,
        timetableText: formatReadableTimetable(PE, scenario, catalog.offerings)
      };
    }

    if (name === "refresh_ufop_offerings") {
      if (!offeringsService) {
        const { catalog, source, fetchedAt } = runtime.getActiveCatalog();
        return {
          synced: false,
          source,
          semester: catalog.semester,
          fetchedAt,
          courseCount: catalog.courseCount,
          sectionCount: catalog.sectionCount,
          note: "Serviço de coleta ao vivo indisponível neste ambiente; usando catálogo offline embutido."
        };
      }
      const semInfo = await offeringsService.listSemesters({ force: Boolean(args.force) });
      if (!args.sync) {
        return {
          synced: false,
          availableSemesters: semInfo.semesters,
          defaultSemester: semInfo.selected,
          cache: offeringsService.getCacheSummary()
        };
      }
      const syncRes = await offeringsService.syncOfferings({
        semester: args.semester || semInfo.selected || "",
        force: Boolean(args.force)
      });
      return {
        synced: true,
        fromCache: syncRes.fromCache,
        semester: syncRes.catalog.semester,
        fetchedAt: syncRes.fetchedAt,
        departmentCount: syncRes.catalog.departmentCount,
        courseCount: syncRes.catalog.courseCount,
        sectionCount: syncRes.catalog.sectionCount,
        availableSemesters: semInfo.semesters
      };
    }

    if (name === "generate_webapp_import_link") {
      const { catalog } = runtime.getActiveCatalog();
      const offeringsByCode = new Map(catalog.offerings.map((o) => [PE.normalizeCode(o.code), o]));
      const blockedSlots = expandBlockedTurnos(PE, args.blockedSlots, args.blockedTurnos);
      const cleanItems = [];
      const skipped = [];

      for (const raw of Array.isArray(args.items) ? args.items : []) {
        const code = PE.normalizeCode(raw.code);
        const off = offeringsByCode.get(code);
        const turma = off ? PE.findTurma(off, raw.turmaId) : null;
        if (!off || !turma) {
          skipped.push(`${code}-${raw.turmaId}`);
          continue;
        }
        cleanItems.push({
          c: code,
          t: turma.id,
          s: raw.status === "ENROLLED" ? "E" : "P"
        });
      }

      if (cleanItems.length === 0) {
        throw new Error("Nenhuma disciplina/turma válida para gerar link de importação.");
      }

      const payload = {
        v: 1,
        n: String(args.scenarioName || `Plano IA ${catalog.semester}`).slice(0, 60),
        h: Math.max(4, Math.min(48, Number(args.maxHours) || 24)),
        i: cleanItems
      };
      if (blockedSlots.length > 0) payload.b = blockedSlots;
      if (args.matrixId) payload.m = String(args.matrixId).trim();
      if (args.registrationNumber) payload.r = String(args.registrationNumber).trim();

      const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
      const importUrl = `${cleanBaseUrl}/#import=${encoded}`;

      const scenario = {
        id: "ia-import",
        name: payload.n,
        maxHours: payload.h,
        items: cleanItems.map((x) => ({ code: x.c, turmaId: x.t, status: x.s === "E" ? "ENROLLED" : "PLANNED" })),
        blockedSlots
      };
      const occ = PE.getPlanOccupancy(scenario, catalog.offerings);
      const conflicts = PE.getConflicts(occ);
      const totalWeeklyHours = PE.computeTotalWeeklyHours(scenario, catalog.offerings);

      const response = {
        importUrl,
        scenarioName: payload.n,
        semester: catalog.semester,
        itemCount: cleanItems.length,
        totalWeeklyHours,
        conflictCount: conflicts.length,
        skipped,
        instructions:
          "Envie o link importUrl para o estudante abrir no navegador. O Web App abrirá um modal de confirmação e salvará o planejamento no cache local do navegador com 1 clique."
      };

      if (args.includeUfopGrade) {
        const matrix = runtime.resolveMatrix({ matrixId: args.matrixId });
        response.ufopGradeV1 = PE.exportUfopGradeV1(scenario, catalog.offerings, {
          studentName: payload.n,
          courseName: matrix?.courseName || "",
          semester: catalog.semester
        });
      }

      return response;
    }

    throw new Error(`Ferramenta MCP desconhecida: ${name}`);
  }

  function getPrompt(name, rawArgs = {}) {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    if (name === "planejar_semestre_ufop") {
      const cursoOuRa = args.curso_ou_ra || "(solicitar curso e matrícula/RA ao estudante)";
      const prefs = args.preferencias || "sem preferência informada ainda";
      return {
        description: "Guia para planejar o semestre da UFOP usando o servidor MCP Vida Acadêmica.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text:
                `Ajude o estudante da UFOP a planejar seu próximo semestre.\n` +
                `Curso/RA: ${cursoOuRa}\n` +
                `Preferências: ${prefs}\n\n` +
                `Passos obrigatórios:\n` +
                `1. Use list_courses_and_matrices para resolver a matriz correta.\n` +
                `2. Use get_remaining_offerings com as disciplinas concluídas informadas pelo estudante.\n` +
                `3. Use plan_semester respeitando limite de horas, turno preferido e horários bloqueados.\n` +
                `4. Apresente a grade semanal sem conflitos de forma clara e chame generate_webapp_import_link para entregar o link 1-clique para o Web App.`
            }
          }
        ]
      };
    }

    if (name === "analisar_progresso_grade") {
      const mat = args.matrix_id || "(identificar curso/matriz)";
      return {
        description: "Analisa o progresso na Grade Dinâmica e identifica gargalos de pré-requisitos.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text:
                `Analise o progresso curricular do estudante na matriz ${mat}.\n` +
                `Use get_curriculum_status e get_remaining_offerings para listar o percentual concluído, horas restantes, disciplinas liberadas que desbloqueiam mais pré-requisitos e quais obrigatórias pendentes estão ofertadas no semestre atual.`
            }
          }
        ]
      };
    }

    throw new Error(`Prompt MCP desconhecido: ${name}`);
  }

  function readResource(uri) {
    if (uri === "ufop://catalog/summary") {
      const { catalog, source, fetchedAt } = runtime.getActiveCatalog();
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                semester: catalog.semester,
                source,
                sourceUrl: catalog.sourceUrl,
                fetchedAt,
                departmentCount: catalog.departmentCount,
                courseCount: catalog.courseCount,
                sectionCount: catalog.sectionCount,
                departments: catalog.departments
              },
              null,
              2
            )
          }
        ]
      };
    }

    if (uri === "ufop://matrices/index") {
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(
              matrices.map((m) => ({
                id: m.id,
                courseCode: m.courseCode,
                courseName: m.courseName,
                curriculumLabel: m.curriculumLabel,
                campus: m.campus,
                validity: CE.formatValidityLabel(m),
                totalGridHours: m.totalGridHours
              })),
              null,
              2
            )
          }
        ]
      };
    }

    throw new Error(`Resource MCP desconhecido: ${uri}`);
  }

  return {
    toolDefinitions,
    promptDefinitions,
    resourceDefinitions,
    callTool,
    getPrompt,
    readResource
  };
}
