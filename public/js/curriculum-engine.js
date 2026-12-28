/* ==========================================================================
   Vida Acadêmica · Motor da Grade Dinâmica Interativa UFOP (100% Offline)
   Paridade comportamental com `rust-core/src/domain/curriculum_grid.rs` e
   `DynamicCurriculumGrid.kt` do Vida Acadêmica App:
   - 54 matrizes vigentes (2026/2) + 33 matrizes históricas PROGRAD/UFOP
   - Pré-requisitos por código, carga horária mínima e prevenção de ciclos
   - Remoção em cascata determinística ao desmarcar uma disciplina
   - Conclusão em lote por período (ponto fixo)
   - Resolução automática de versão curricular via matrícula (ex.: 24.2.1165)
   ========================================================================== */
(function () {
  "use strict";

  const PREREQ_CODE_RE = /\b([A-Z]{2,5}\d{3,4}[A-Z]?)\b/g;
  const MIN_HOURS_RE = /\b(\d{1,5})\s*(?:h|hs|hora|horas)\b/gi;
  const CURRICULUM_PAREN_RE = /\(\s*curr[ií]culo\s+(\d+)\s*\)/gi;
  const CURRICULUM_NUM_RE = /curr[ií]culo\s+(\d+)/i;
  const PAREN_SUFFIX_RE = /\s*\([^)]*\)/g;
  const REG_TERM_RE = /(?:^|\D)(\d{2}|\d{4})\s*[./-]\s*([12])\s*[./-]\s*\d{2,6}(?:\D|$)/;
  const COMPACT_9_RE = /^\s*((?:19|20)\d{2})([12])\d{4}\s*$/;
  const COMPACT_7_RE = /^\s*(\d{2})([12])\d{4}\s*$/;
  const FULL_TERM_RE = /\b(19\d{2}|20\d{2})\s*[./-]\s*([12])\b/;
  const SHORT_TERM_RE = /^\s*(\d{2})\s*[./-]\s*([12])\s*$/;

  const CURATED_DEPT_BY_PREFIX = {
    AMB: "DEAMB",
    ARQ: "DEARQ",
    BCC: "DECOM",
    CAT: "DECAT",
    CIV: "DECIV",
    CSO: "DECSO",
    DIR: "DEDIR",
    EST: "DEEST",
    FIS: "DEFIS",
    MEC: "DEMEC",
    MET: "DEMET",
    MIN: "DEMIN",
    MTM: "DEMAT",
    PRO: "DEPRO",
    QUI: "DEQUI"
  };

  function inferDepartmentFromCode(code) {
    const clean = normalizeCode(code);
    if (!clean || clean.startsWith("ELT") || clean.startsWith("OPT")) return "";
    const prefix = clean.replace(/\d.*$/, "");
    return CURATED_DEPT_BY_PREFIX[prefix] || "";
  }

  function curatedNode(code, name, workloadHours, period, prerequisites = [], opts = {}) {
    const clean = normalizeCode(code);
    return {
      code: clean,
      name,
      workloadHours,
      period,
      prerequisites: prerequisites.map(normalizeCode),
      minHoursRequired: opts.minHoursRequired || 0,
      isElective: Boolean(opts.isElective),
      departmentCode: opts.isElective ? "" : inferDepartmentFromCode(clean)
    };
  }

  function buildCuratedMatrices() {
    const autAliases = [
      "AUT",
      "Engenharia de Controle e Automação",
      "Eng. de Controle e Automação",
      "Controle e Automação"
    ];

    const aut2024Courses = [
      // 1º Período
      curatedNode("BCC701", "Programação de Computadores I", 60, 1),
      curatedNode("CSO117", "Metodologia de Pesquisa", 30, 1),
      curatedNode("MTM122", "Cálculo Diferencial e Integral I", 90, 1),
      curatedNode("MTM730", "Geometria Analítica e Álgebra Linear", 60, 1),
      curatedNode("QUI701", "Química Fundamental", 60, 1),
      // 2º Período
      curatedNode("ARQ205", "Representação Gráfica", 60, 2),
      curatedNode("BCC702", "Programação de Computadores II", 60, 2, ["BCC701"]),
      curatedNode("EST202", "Estatística e Probabilidade", 60, 2),
      curatedNode("FIS106", "Fundamentos de Mecânica", 60, 2, ["MTM122", "MTM730"]),
      curatedNode("MTM123", "Cálculo Diferencial e Integral II", 60, 2, ["MTM122"]),
      // 3º Período
      curatedNode("BCC760", "Cálculo Numérico", 60, 3),
      curatedNode("FIS107", "Fundamentos de Termodinâmica", 30, 3, ["FIS106", "MTM123"]),
      curatedNode("FIS108", "Fundamentos de Fluidos, Oscilações e Ondas", 30, 3, ["FIS106", "MTM123"]),
      curatedNode("FIS109", "Fundamentos de Eletromagnetismo", 60, 3, ["FIS106", "MTM123"]),
      curatedNode("MTM124", "Cálculo Diferencial e Integral III", 60, 3, ["MTM123"]),
      curatedNode("MTM125", "Introdução às Equações Diferenciais Ordinárias", 60, 3, ["MTM123"]),
      // 4º Período
      curatedNode("BCC720", "Sistemas de Computação para Controle e Automação", 60, 4, ["BCC702"]),
      curatedNode("CAT176", "Análise de Circuitos Elétricos", 60, 4),
      curatedNode("FIS105", "Fundamentos de Física Experimental", 30, 4, ["FIS109", "MTM124"]),
      curatedNode("FIS110", "Fundamentos de Óptica e Quântica", 30, 4, ["FIS109", "MTM124"]),
      curatedNode("MEC124", "Fenômenos de Transporte", 60, 4, ["FIS107", "FIS108"]),
      curatedNode("MTM146", "Matemática Aplicada à Eng. de Controle e Automação", 60, 4, ["MTM124", "MTM125", "MTM730"]),
      // 5º Período
      curatedNode("BCC721", "Circuitos Digitais", 60, 5, ["BCC720"]),
      curatedNode("CAT141", "Teoria de Controle I", 60, 5),
      curatedNode("CAT164", "Eletrotécnica para Controle e Automação", 60, 5),
      curatedNode("CAT165", "Circuitos e Dispositivos Eletrônicos", 60, 5),
      curatedNode("CIV107", "Resistência dos Materiais e Estruturas", 60, 5),
      // 6º Período
      curatedNode("BCC342", "Introdução à Otimização", 60, 6, ["BCC702", "BCC760"]),
      curatedNode("CAT163", "Instrumentação", 60, 6),
      curatedNode("CAT169", "Acionamentos Elétricos", 60, 6),
      curatedNode("CAT183", "Teoria de Controle II", 60, 6),
      curatedNode("MET702", "Engenharia nos Processos de Metalurgia", 60, 6),
      // 7º Período
      curatedNode("BCC425", "Sistemas Embutidos", 60, 7, ["BCC721"]),
      curatedNode("BCC740", "Inteligência Artificial", 60, 7, ["BCC702"]),
      curatedNode("CAT166", "Teoria de Controle III", 60, 7),
      curatedNode("CAT175", "Informática Industrial", 60, 7),
      curatedNode("MIN107", "Engenharia nos Processos de Mineração", 60, 7),
      // 8º Período
      curatedNode("BCC722", "Programação de Sistemas em Tempo Real", 60, 8, ["BCC425"]),
      curatedNode("CAT167", "Sistemas Integrados de Manufatura", 60, 8),
      curatedNode("CAT181", "Elementos de Robótica", 60, 8),
      curatedNode("CAT490", "Trabalho Final de Curso I", 30, 8),
      curatedNode("DIR250", "Introdução ao Direito e Legislação", 30, 8),
      curatedNode("MEC142", "Acionamentos Fluidomecânicos", 60, 8),
      // 9º Período
      curatedNode("CAT168", "Interfaceamento de Sistemas", 60, 9),
      curatedNode("CAT491", "Trabalho Final de Curso II", 30, 9, ["CAT490"]),
      curatedNode("PRO243", "Organização e Administração I", 30, 9),
      curatedNode("ELT001", "Disciplina Eletiva I", 60, 9, [], { isElective: true }),
      curatedNode("ELT002", "Disciplina Eletiva II", 60, 9, [], { isElective: true }),
      // 10º Período
      curatedNode("AMB111", "Engenharia Ambiental Básica M", 30, 10),
      curatedNode("PRO215", "Planejamento e Controle da Produção I", 60, 10),
      curatedNode("PRO224", "Economia da Engenharia", 60, 10),
      curatedNode("ELT003", "Disciplina Eletiva III", 60, 10, [], { isElective: true }),
      curatedNode("ELT004", "Disciplina Eletiva IV", 60, 10, [], { isElective: true }),
      curatedNode("ELT005", "Disciplina Eletiva V", 60, 10, [], { isElective: true })
    ];

    const aut2026Courses = [
      // 1º Período
      curatedNode("ARQ700", "Expressão Gráfica", 60, 1),
      curatedNode("BCC703", "Fundamentos de Programação", 60, 1),
      curatedNode("CAT410", "Introdução à Eng. de Controle e Automação", 30, 1),
      curatedNode("MTM122", "Cálculo Diferencial e Integral I", 90, 1),
      curatedNode("MTM730", "Geometria Analítica e Álgebra Linear", 60, 1),
      // 2º Período
      curatedNode("BCC704", "Algoritmos e Estruturas de Dados", 60, 2, ["BCC703"]),
      curatedNode("CAT411", "Introdução à Aquisição de Dados e Controle", 30, 2, ["BCC703"]),
      curatedNode("FIS106", "Fundamentos de Mecânica", 60, 2, ["MTM122", "MTM730"]),
      curatedNode("FIS107", "Fundamentos de Termodinâmica", 30, 2),
      curatedNode("MTM123", "Cálculo Diferencial e Integral II", 60, 2, ["MTM122"]),
      curatedNode("QUI022", "Química Geral Experimental AB", 30, 2),
      curatedNode("QUI075", "Química Geral B", 30, 2),
      // 3º Período
      curatedNode("AMB111", "Engenharia Ambiental Básica M", 30, 3),
      curatedNode("BCC721", "Circuitos Digitais", 60, 3),
      curatedNode("BCC760", "Cálculo Numérico", 60, 3, ["BCC704"]),
      curatedNode("FIS108", "Fundamentos de Fluidos, Oscilações e Ondas", 30, 3, ["FIS106"]),
      curatedNode("MTM124", "Cálculo Diferencial e Integral III", 60, 3, ["MTM123"]),
      curatedNode("MTM125", "Introdução às Equações Diferenciais Ordinárias", 60, 3, ["MTM122"]),
      // 4º Período
      curatedNode("BCC705", "Sistemas Computacionais para Engenharia", 30, 4, ["BCC721"]),
      curatedNode("CAT176", "Análise de Circuitos Elétricos", 60, 4),
      curatedNode("FIS105", "Fundamentos de Física Experimental", 30, 4, ["FIS106", "FIS107", "FIS108"]),
      curatedNode("FIS109", "Fundamentos de Eletromagnetismo", 60, 4, ["MTM123"]),
      curatedNode("MEC124", "Fenômenos de Transporte", 60, 4, ["FIS108"]),
      curatedNode("MTM146", "Matemática Aplicada à Eng. de Controle e Automação", 60, 4, ["MTM125"]),
      // 5º Período
      curatedNode("BCC425", "Sistemas Embutidos", 60, 5, ["BCC704"]),
      curatedNode("CAT412", "Teoria de Controle I", 60, 5, ["MTM125"]),
      curatedNode("CAT413", "Eletrotécnica para Controle e Automação", 60, 5, ["CAT176"]),
      curatedNode("CAT414", "Circuitos e Dispositivos Eletrônicos", 60, 5, ["CAT176"]),
      curatedNode("EST202", "Estatística e Probabilidade", 60, 5),
      // 6º Período
      curatedNode("CAT163", "Instrumentação", 60, 6, ["CAT176"]),
      curatedNode("CAT415", "Máquinas Elétricas", 60, 6, ["CAT413"]),
      curatedNode("CAT416", "Acionamentos Elétricos", 60, 6, ["CAT413", "CAT414"]),
      curatedNode("CAT417", "Teoria de Controle II", 60, 6, ["CAT412"]),
      curatedNode("CAT418", "Laboratório de Controle I", 60, 6, ["CAT412"]),
      // 7º Período
      curatedNode("BCC740", "Inteligência Artificial", 60, 7, ["BCC703"]),
      curatedNode("CAT182", "Elementos de Robótica", 60, 7, ["CAT418", "MTM730"]),
      curatedNode("CAT420", "Informática Industrial", 60, 7, ["BCC721", "CAT416"]),
      curatedNode("CAT421", "Teoria de Controle III", 60, 7, ["CAT417"]),
      curatedNode("CAT422", "Sistemas Integrados de Manufatura", 30, 7),
      curatedNode("CIV049", "Resistência dos Materiais para Controle e Automação", 30, 7, ["FIS105"]),
      // 8º Período
      curatedNode("BCC722", "Programação de Sistemas em Tempo Real", 60, 8, ["BCC703", "BCC704", "BCC721"]),
      curatedNode("CAT423", "Instrumentação Inteligente", 60, 8, ["CAT163"]),
      curatedNode("CAT424", "Redes Industriais", 60, 8, ["CAT420"]),
      curatedNode("MEC142", "Acionamentos Fluidomecânicos", 60, 8),
      curatedNode("ELT001", "Disciplina Eletiva I", 60, 8, [], { isElective: true }),
      // 9º Período
      curatedNode("CAT425", "Trabalho Final de Curso I", 30, 9, [], { minHoursRequired: 2000 }),
      curatedNode("DIR250", "Introdução ao Direito e Legislação", 30, 9),
      curatedNode("MET702", "Engenharia nos Processos de Metalurgia", 60, 9),
      curatedNode("MIN107", "Engenharia nos Processos de Mineração", 60, 9),
      curatedNode("PRO224", "Economia da Engenharia", 60, 9),
      curatedNode("ELT002", "Disciplina Eletiva II", 60, 9, [], { isElective: true }),
      // 10º Período
      curatedNode("CAT491", "Trabalho Final de Curso II", 30, 10, ["CAT425"]),
      curatedNode("PRO215", "Planejamento e Controle da Produção I", 60, 10),
      curatedNode("PRO243", "Organização e Administração I", 30, 10),
      curatedNode("ELT003", "Disciplina Eletiva III", 60, 10, [], { isElective: true })
    ];

    return [
      {
        id: "eng_controle_automacao_2024_1",
        courseName: "Engenharia de Controle e Automação",
        curriculumLabel: "2024/1 · Currículo 2",
        totalPeriods: 10,
        requiredActivitiesHours: 640,
        totalCourseHours: 3610,
        totalGridHours: aut2024Courses.reduce((s, n) => s + n.workloadHours, 0),
        courses: aut2024Courses,
        courseCode: "AUT",
        degree: "Bacharelado",
        campus: "Ouro Preto",
        courseAliases: autAliases,
        effectiveFrom: { year: 2024, semester: 1 },
        effectiveUntil: { year: 2025, semester: 2 },
        legacyIds: ["eng_controle_automacao_2023", "ufop_aut_2024_1_c2"],
        isHistorical: true
      },
      {
        id: "eng_controle_automacao_2026_1",
        courseName: "Engenharia de Controle e Automação",
        curriculumLabel: "2026/1 · Currículo 3",
        totalPeriods: 10,
        requiredActivitiesHours: 510,
        totalCourseHours: 3390,
        totalGridHours: aut2026Courses.reduce((s, n) => s + n.workloadHours, 0),
        courses: aut2026Courses,
        courseCode: "AUT",
        degree: "Bacharelado",
        campus: "Ouro Preto",
        courseAliases: autAliases,
        effectiveFrom: { year: 2026, semester: 1 },
        effectiveUntil: null,
        legacyIds: ["ufop_aut_2026_2_c3", "ufop_aut_2026_2"],
        isHistorical: false
      }
    ];
  }

  function stripDiacriticsLower(raw) {
    return String(raw || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function normalizeCode(raw) {
    return String(raw || "").trim().toUpperCase();
  }

  function normalizeLookupText(raw) {
    return stripDiacriticsLower(String(raw || "").trim())
      .replace(/eng\./g, "engenharia")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function normalizeYear(rawYear) {
    const parsed = Number(rawYear);
    if (!Number.isFinite(parsed)) return null;
    const full = String(rawYear).length === 4 ? parsed : parsed >= 69 ? 1900 + parsed : 2000 + parsed;
    return full >= 1969 && full <= 2099 ? full : null;
  }

  function parseSemesterTerm(raw) {
    const clean = String(raw || "").trim();
    if (!clean) return null;

    const regMatch = clean.match(REG_TERM_RE);
    if (regMatch) {
      const year = normalizeYear(regMatch[1]);
      if (year) return { year, semester: Number(regMatch[2]) };
    }

    const fullMatch = clean.match(FULL_TERM_RE);
    if (fullMatch) {
      return { year: Number(fullMatch[1]), semester: Number(fullMatch[2]) };
    }

    const compact9 = clean.match(COMPACT_9_RE);
    if (compact9) {
      return { year: Number(compact9[1]), semester: Number(compact9[2]) };
    }

    const compact7 = clean.match(COMPACT_7_RE);
    if (compact7) {
      const year = normalizeYear(compact7[1]);
      if (year) return { year, semester: Number(compact7[2]) };
    }

    const shortMatch = clean.match(SHORT_TERM_RE);
    if (shortMatch) {
      const year = normalizeYear(shortMatch[1]);
      if (year) return { year, semester: Number(shortMatch[2]) };
    }

    return null;
  }

  function compareTerms(a, b) {
    if (!a && !b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    return a.year !== b.year ? a.year - b.year : a.semester - b.semester;
  }

  function formatTermLabel(term) {
    if (!term) return "";
    return `${term.year}/${term.semester}`;
  }

  function formatValidityLabel(matrix) {
    const from = formatTermLabel(matrix.effectiveFrom);
    if (matrix.effectiveUntil) {
      return `${from}–${formatTermLabel(matrix.effectiveUntil)}`;
    }
    return from ? `${from}+` : "Vigente";
  }

  function splitWorkloadIntoSlots(totalHours) {
    const slots = [];
    let remaining = Number(totalHours) || 0;
    while (remaining >= 60) {
      slots.push(60);
      remaining -= 60;
    }
    if (remaining > 0) {
      slots.push(remaining);
    }
    return slots;
  }

  const ROMANS = [
    "", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
    "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"
  ];

  function toRomanOrDecimal(n) {
    return n >= 1 && n < ROMANS.length ? ROMANS[n] : String(n);
  }

  function formatCurriculumLabel(rawVersion) {
    const trimmed = String(rawVersion || "").trim();
    if (!trimmed) return "2026/2";
    return trimmed
      .replace(CURRICULUM_PAREN_RE, (_m, num) => `· Currículo ${num}`)
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildCourseAliases(courseCode, courseName) {
    const aliases = new Set();
    const cleanCode = String(courseCode || "").trim();
    const cleanName = String(courseName || "").trim();
    if (cleanCode) aliases.add(cleanCode);
    if (cleanName) aliases.add(cleanName);

    const baseName = cleanName.replace(PAREN_SUFFIX_RE, " ").replace(/\s+/g, " ").trim();
    if (baseName) aliases.add(baseName);

    if (/^engenharia\s+/i.test(cleanName)) {
      aliases.add("eng. " + cleanName.replace(/^engenharia\s+/i, "").trim());
    }
    if (/^engenharia\s+/i.test(baseName)) {
      aliases.add("eng. " + baseName.replace(/^engenharia\s+/i, "").trim());
    }
    return Array.from(aliases);
  }

  function extractCurriculumNumber(raw) {
    const m = String(raw || "").match(CURRICULUM_NUM_RE);
    return m ? Number(m[1]) : null;
  }

  function fromRawCourse(course, defaults) {
    if (!course || !Array.isArray(course.subjects) || course.subjects.length === 0) {
      return null;
    }
    const cleanCourseCode = normalizeCode(course.code);
    const cleanCourseName = String(course.name || "").trim();
    if (!cleanCourseCode || !cleanCourseName) return null;

    // Exclude curriculum activities (counted in requiredActivitiesHours) and deduplicate codes
    const seenCodes = new Set();
    const curriculumSubjects = [];
    for (const subj of course.subjects) {
      const typeNorm = String(subj.type || "").trim().toLowerCase();
      if (typeNorm === "atividade" || typeNorm === "atv") continue;
      const code = normalizeCode(subj.code);
      if (!code || seenCodes.has(code)) continue;
      seenCodes.add(code);
      curriculumSubjects.push(subj);
    }
    if (curriculumSubjects.length === 0) return null;

    let maxPeriod = 0;
    for (const s of curriculumSubjects) {
      const p = Number(s.period) || 0;
      if (p > maxPeriod) maxPeriod = p;
    }
    const totalPeriods = maxPeriod > 0 ? maxPeriod : 1;
    const validCodes = new Set(curriculumSubjects.map((s) => normalizeCode(s.code)));

    // Cycle-free prerequisite graph builder
    const acceptedPrereqs = new Map();
    function canReach(start, target) {
      const stack = [start];
      const visited = new Set();
      while (stack.length > 0) {
        const curr = stack.pop();
        if (curr === target) return true;
        if (visited.has(curr)) continue;
        visited.add(curr);
        const nextList = acceptedPrereqs.get(curr);
        if (nextList) {
          for (const next of nextList) {
            if (!visited.has(next)) stack.push(next);
          }
        }
      }
      return false;
    }

    const ordered = curriculumSubjects
      .map((subject, idx) => {
        const rawP = Number(subject.period) || 0;
        const resolvedPeriod = rawP > 0 ? Math.min(rawP, totalPeriods) : totalPeriods;
        return { resolvedPeriod, idx, subject };
      })
      .sort((a, b) => a.resolvedPeriod - b.resolvedPeriod || a.idx - b.idx);

    const nodes = [];
    for (const { resolvedPeriod, subject } of ordered) {
      const nodeCode = normalizeCode(subject.code);
      const chs = Number(subject.chs) || 0;
      const cha = Number(subject.cha) || 0;
      const workloadHours = Math.max(0, chs > 0 ? chs : cha);
      let minHoursRequired = 0;
      const candidatePrereqs = new Set();

      const rawPrereqs = Array.isArray(subject.prerequisites) ? subject.prerequisites : [];
      for (const rawPrereq of rawPrereqs) {
        const str = String(rawPrereq || "");
        const upper = str.toUpperCase();
        PREREQ_CODE_RE.lastIndex = 0;
        let match;
        while ((match = PREREQ_CODE_RE.exec(upper)) !== null) {
          const code = match[1];
          if (code !== nodeCode && validCodes.has(code)) {
            candidatePrereqs.add(code);
          }
        }
        MIN_HOURS_RE.lastIndex = 0;
        let hm;
        while ((hm = MIN_HOURS_RE.exec(str)) !== null) {
          const hours = Number(hm[1]) || 0;
          if (hours > minHoursRequired) minHoursRequired = hours;
        }
      }

      const accepted = [];
      acceptedPrereqs.set(nodeCode, accepted);
      for (const prereq of candidatePrereqs) {
        if (!canReach(prereq, nodeCode)) {
          accepted.push(prereq);
        }
      }

      nodes.push({
        code: nodeCode,
        name: String(subject.name || "").trim(),
        workloadHours,
        period: resolvedPeriod,
        prerequisites: [...accepted],
        minHoursRequired,
        isElective: false,
        departmentCode: String(subject.departmentCode || "").trim()
      });
    }

    // Synthesize OPT001.. / ELT001.. blocks distributed across final periods
    const usedNodeCodes = new Set(nodes.map((n) => n.code));
    const synthesized = [];
    const chOptional = Number(course.chOptional) || 0;
    const chElective = Number(course.chElective) || 0;

    if (chOptional > 0) {
      let nextNum = 1;
      splitWorkloadIntoSlots(chOptional).forEach((hours, idx) => {
        let code;
        do {
          code = "OPT" + String(nextNum++).padStart(3, "0");
        } while (usedNodeCodes.has(code));
        usedNodeCodes.add(code);
        synthesized.push({ code, title: `Disciplina Optativa ${toRomanOrDecimal(idx + 1)}`, hours });
      });
    }

    if (chElective > 0) {
      let nextNum = 1;
      splitWorkloadIntoSlots(chElective).forEach((hours, idx) => {
        let code;
        do {
          code = "ELT" + String(nextNum++).padStart(3, "0");
        } while (usedNodeCodes.has(code));
        usedNodeCodes.add(code);
        synthesized.push({ code, title: `Disciplina Eletiva ${toRomanOrDecimal(idx + 1)}`, hours });
      });
    }

    if (synthesized.length > 0) {
      const windowSize =
        synthesized.length <= 2
          ? Math.min(2, totalPeriods)
          : synthesized.length <= 6
          ? Math.min(3, totalPeriods)
          : Math.min(4, totalPeriods);
      const startPeriod = Math.max(1, totalPeriods - windowSize + 1);
      synthesized.forEach((spec, index) => {
        const targetPeriod = Math.min(
          totalPeriods,
          Math.max(1, startPeriod + Math.floor((index * windowSize) / synthesized.length))
        );
        nodes.push({
          code: spec.code,
          name: spec.title,
          workloadHours: spec.hours,
          period: targetPeriod,
          prerequisites: [],
          minHoursRequired: 0,
          isElective: true,
          departmentCode: ""
        });
      });
    }

    const computedGridHours = nodes.reduce((sum, n) => sum + n.workloadHours, 0);
    const chTotal = Number(course.chTotal) || 0;
    const chActivities = Math.max(0, Number(course.chActivities) || 0);
    let requiredActivitiesHours;
    let totalCourseHours;
    if (chTotal > computedGridHours) {
      requiredActivitiesHours =
        chActivities > 0 && computedGridHours + chActivities === chTotal
          ? chActivities
          : chTotal - computedGridHours;
      totalCourseHours = computedGridHours + requiredActivitiesHours;
    } else {
      requiredActivitiesHours = chActivities;
      totalCourseHours = computedGridHours + requiredActivitiesHours;
    }

    const rawVersion = String(course.curriculumVersion || defaults.semester || "2026/2");
    const versionTerm = parseSemesterTerm(rawVersion);
    const curriculumNum = extractCurriculumNumber(rawVersion);
    const versionSlug = versionTerm
      ? curriculumNum !== null
        ? `${versionTerm.year}_${versionTerm.semester}_c${curriculumNum}`
        : `${versionTerm.year}_${versionTerm.semester}`
      : normalizeLookupText(rawVersion).replace(/\s+/g, "_") || "2026_2";

    const matrixId = `ufop_${cleanCourseCode.toLowerCase()}_${versionSlug}`;
    const legacyIds =
      versionTerm && curriculumNum !== null && !course.effectiveUntilYear
        ? [`ufop_${cleanCourseCode.toLowerCase()}_${versionTerm.year}_${versionTerm.semester}`]
        : [];

    const fromYear = Number(course.effectiveFromYear) || defaults.effectiveFrom.year;
    const fromSem = Number(course.effectiveFromSemester) || defaults.effectiveFrom.semester;
    const defaultFrom = { year: fromYear, semester: fromSem };
    const effectiveFrom =
      versionTerm && compareTerms(versionTerm, defaultFrom) < 0 ? versionTerm : defaultFrom;

    const effectiveUntil = course.effectiveUntilYear
      ? {
          year: Number(course.effectiveUntilYear),
          semester: Number(course.effectiveUntilSemester) || 2
        }
      : null;

    return {
      id: matrixId,
      courseName: cleanCourseName,
      curriculumLabel: formatCurriculumLabel(rawVersion),
      totalPeriods,
      requiredActivitiesHours,
      totalCourseHours,
      totalGridHours: computedGridHours,
      courses: nodes,
      courseCode: cleanCourseCode,
      degree: String(course.degree || "").trim(),
      campus: String(course.campus || "").trim(),
      courseAliases: buildCourseAliases(cleanCourseCode, cleanCourseName),
      effectiveFrom,
      effectiveUntil,
      legacyIds,
      isHistorical: Boolean(defaults.isHistorical)
    };
  }

  function buildAllMatrices(currentJson, historicalJson) {
    const byId = new Map();
    const curated = buildCuratedMatrices();
    const curatedCodes = new Set(curated.map((m) => normalizeCode(m.courseCode)));
    curated.forEach((m) => byId.set(m.id, m));

    const defaultCurrentTerm = parseSemesterTerm(currentJson?.semester) || { year: 2026, semester: 2 };

    const currentCourses = Array.isArray(currentJson?.courses) ? currentJson.courses : [];
    for (const c of currentCourses) {
      if (curatedCodes.has(normalizeCode(c?.code))) continue;
      const built = fromRawCourse(c, {
        semester: currentJson?.semester || "2026/2",
        effectiveFrom: defaultCurrentTerm,
        isHistorical: false
      });
      if (built && !byId.has(built.id)) {
        byId.set(built.id, built);
      }
    }

    const historicalCourses = Array.isArray(historicalJson?.historicalCurricula)
      ? historicalJson.historicalCurricula
      : [];
    for (const c of historicalCourses) {
      if (curatedCodes.has(normalizeCode(c?.code))) continue;
      const built = fromRawCourse(c, {
        semester: c.curriculumVersion || "2020/1",
        effectiveFrom: { year: 2020, semester: 1 },
        isHistorical: true
      });
      if (built && !byId.has(built.id)) {
        byId.set(built.id, built);
      }
    }

    return Array.from(byId.values()).sort((a, b) => {
      const nameCmp = a.courseName.localeCompare(b.courseName, "pt-BR", { sensitivity: "base" });
      if (nameCmp !== 0) return nameCmp;
      // Newest curriculum version first for the same course
      const termCmp = compareTerms(b.effectiveFrom, a.effectiveFrom);
      if (termCmp !== 0) return termCmp;
      return a.id.localeCompare(b.id);
    });
  }

  function buildLegacyReferencesIndex(historicalJson) {
    const map = new Map();
    const refs = Array.isArray(historicalJson?.legacyReferences) ? historicalJson.legacyReferences : [];
    for (const ref of refs) {
      const codes = Array.isArray(ref?.courseCodes) ? ref.courseCodes : [];
      for (const rawCode of codes) {
        const code = normalizeCode(rawCode);
        if (!code) continue;
        if (!map.has(code)) map.set(code, []);
        map.get(code).push({
          id: String(ref.id || ""),
          courseCode: code,
          courseName: String(ref.courseName || ""),
          academicUnit: String(ref.academicUnit || ""),
          versionTitle: String(ref.versionTitle || ""),
          details: String(ref.details || ""),
          accessType: String(ref.accessType || ""),
          url: String(ref.url || ""),
          effectiveFrom: ref.effectiveFromYear
            ? { year: Number(ref.effectiveFromYear), semester: Number(ref.effectiveFromSemester) || 1 }
            : null,
          effectiveUntil: ref.effectiveUntilYear
            ? { year: Number(ref.effectiveUntilYear), semester: Number(ref.effectiveUntilSemester) || 2 }
            : null,
          entryRuleSummary: String(ref.entryRuleSummary || "")
        });
      }
    }
    return map;
  }

  function getLegacyReferencesForCourse(legacyIndex, courseCode, entryTerm) {
    if (!legacyIndex || !courseCode) return [];
    const list = legacyIndex.get(normalizeCode(courseCode)) || [];
    if (!entryTerm || list.length === 0) return list;
    const matching = list.filter((ref) => {
      if (ref.effectiveFrom && compareTerms(entryTerm, ref.effectiveFrom) < 0) return false;
      if (ref.effectiveUntil && compareTerms(entryTerm, ref.effectiveUntil) > 0) return false;
      return true;
    });
    return matching.length > 0 ? matching : list;
  }

  function getMatricesForCourse(matrices, courseCode) {
    const code = normalizeCode(courseCode);
    if (!code || !Array.isArray(matrices)) return [];
    return matrices.filter((m) => normalizeCode(m.courseCode) === code);
  }

  function resolveBestMatrixForCourse(matrices, courseCode, registrationNumber) {
    const candidates = getMatricesForCourse(matrices, courseCode);
    if (candidates.length === 0) return null;
    const entryTerm = parseSemesterTerm(registrationNumber);
    if (entryTerm) {
      const exact = candidates.find((m) => isTermWithinMatrixValidity(entryTerm, m));
      if (exact) {
        return { matrix: exact, studentEntryTerm: entryTerm, isExactVersionMatch: true };
      }
      const earlier = candidates
        .filter((m) => compareTerms(m.effectiveFrom, entryTerm) <= 0)
        .sort((a, b) => compareTerms(b.effectiveFrom, a.effectiveFrom));
      if (earlier.length > 0) {
        return { matrix: earlier[0], studentEntryTerm: entryTerm, isExactVersionMatch: false };
      }
    }
    return { matrix: candidates[0], studentEntryTerm: entryTerm, isExactVersionMatch: false };
  }

  function normalizedCodeSet(codes) {
    const set = new Set();
    if (!codes) return set;
    for (const c of codes) {
      const norm = normalizeCode(c);
      if (norm) set.add(norm);
    }
    return set;
  }

  function completedHoursForSet(matrix, completedUpper) {
    let total = 0;
    for (const c of matrix.courses) {
      if (completedUpper.has(normalizeCode(c.code))) {
        total += c.workloadHours;
      }
    }
    return total;
  }

  function sanitizeCompletedSet(matrix, completedCodes) {
    const normInput = normalizedCodeSet(completedCodes);
    const valid = new Set();
    for (const c of matrix.courses) {
      const code = normalizeCode(c.code);
      if (normInput.has(code)) valid.add(code);
    }

    let didPrune = true;
    while (didPrune) {
      didPrune = false;
      const currentHours = completedHoursForSet(matrix, valid);
      for (const course of matrix.courses) {
        const codeUpper = normalizeCode(course.code);
        if (!valid.has(codeUpper)) continue;

        const hasMissingPrereq = course.prerequisites.some((p) => !valid.has(normalizeCode(p)));
        const hoursExcludingSelf = Math.max(0, currentHours - course.workloadHours);
        const lacksHours = course.minHoursRequired > hoursExcludingSelf;

        if (hasMissingPrereq || lacksHours) {
          valid.delete(codeUpper);
          didPrune = true;
        }
      }
    }
    return valid;
  }

  function orderedCodesFromSet(matrix, validUpper) {
    const result = [];
    for (const c of matrix.courses) {
      if (validUpper.has(normalizeCode(c.code))) {
        result.push(c.code);
      }
    }
    return result;
  }

  function sanitizeCompleted(matrix, completedCodes) {
    return orderedCodesFromSet(matrix, sanitizeCompletedSet(matrix, completedCodes));
  }

  function evaluateAllStatuses(matrix, completedCodes) {
    const sanitized = sanitizeCompletedSet(matrix, completedCodes);
    const currentHours = completedHoursForSet(matrix, sanitized);

    return matrix.courses.map((course) => {
      const codeUpper = normalizeCode(course.code);
      if (sanitized.has(codeUpper)) {
        return {
          code: course.code,
          status: "COMPLETED",
          missingPrerequisites: [],
          missingHours: 0
        };
      }
      const missingPrerequisites = course.prerequisites.filter((p) => !sanitized.has(normalizeCode(p)));
      const missingHours = Math.max(0, course.minHoursRequired - currentHours);
      const status = missingPrerequisites.length === 0 && missingHours === 0 ? "AVAILABLE" : "LOCKED";
      return {
        code: course.code,
        status,
        missingPrerequisites,
        missingHours
      };
    });
  }

  function toggleCourse(matrix, courseCode, completedCodes) {
    const targetUpper = normalizeCode(courseCode);
    const course = matrix.courses.find((c) => normalizeCode(c.code) === targetUpper);
    const sanitized = sanitizeCompletedSet(matrix, completedCodes);

    if (!course) {
      return {
        updatedCompletedCodes: orderedCodesFromSet(matrix, sanitized),
        action: "NO_CHANGE",
        affectedCode: targetUpper,
        cascadeRemovedCodes: [],
        missingPrerequisites: [],
        missingHours: 0
      };
    }

    if (sanitized.has(targetUpper)) {
      const next = new Set(sanitized);
      next.delete(targetUpper);
      const afterCascade = sanitizeCompletedSet(matrix, next);
      const cascadeRemovedCodes = [];
      for (const c of matrix.courses) {
        const cu = normalizeCode(c.code);
        if (cu !== targetUpper && sanitized.has(cu) && !afterCascade.has(cu)) {
          cascadeRemovedCodes.push(c.code);
        }
      }
      return {
        updatedCompletedCodes: orderedCodesFromSet(matrix, afterCascade),
        action: "UNMARKED_WITH_CASCADE",
        affectedCode: course.code,
        cascadeRemovedCodes,
        missingPrerequisites: [],
        missingHours: 0
      };
    }

    const currentHours = completedHoursForSet(matrix, sanitized);
    const missingPrerequisites = course.prerequisites.filter((p) => !sanitized.has(normalizeCode(p)));
    const missingHours = Math.max(0, course.minHoursRequired - currentHours);

    if (missingPrerequisites.length > 0 || missingHours > 0) {
      return {
        updatedCompletedCodes: orderedCodesFromSet(matrix, sanitized),
        action: "BLOCKED_BY_PREREQUISITES",
        affectedCode: course.code,
        cascadeRemovedCodes: [],
        missingPrerequisites,
        missingHours
      };
    }

    const next = new Set(sanitized);
    next.add(targetUpper);
    return {
      updatedCompletedCodes: orderedCodesFromSet(matrix, next),
      action: "MARKED_COMPLETED",
      affectedCode: course.code,
      cascadeRemovedCodes: [],
      missingPrerequisites: [],
      missingHours: 0
    };
  }

  function completePeriod(matrix, period, completedCodes) {
    const sanitizedInitial = sanitizeCompletedSet(matrix, completedCodes);
    const periodCourses = matrix.courses.filter((c) => c.period === period);
    if (periodCourses.length === 0) {
      return {
        period,
        updatedCompletedCodes: orderedCodesFromSet(matrix, sanitizedInitial),
        newlyCompletedCodes: [],
        alreadyCompletedCodes: [],
        blockedCodes: []
      };
    }

    const working = new Set(sanitizedInitial);
    const newlyCompletedSet = new Set();

    let progressed = true;
    while (progressed) {
      progressed = false;
      const currentHours = completedHoursForSet(matrix, working);
      for (const course of periodCourses) {
        const cu = normalizeCode(course.code);
        if (working.has(cu)) continue;
        const prereqsOk = course.prerequisites.every((p) => working.has(normalizeCode(p)));
        const hoursOk = currentHours >= course.minHoursRequired;
        if (prereqsOk && hoursOk) {
          working.add(cu);
          newlyCompletedSet.add(cu);
          progressed = true;
        }
      }
    }

    const alreadyCompletedCodes = periodCourses
      .filter((c) => sanitizedInitial.has(normalizeCode(c.code)))
      .map((c) => c.code);
    const newlyCompletedCodes = periodCourses
      .filter((c) => newlyCompletedSet.has(normalizeCode(c.code)))
      .map((c) => c.code);
    const blockedCodes = periodCourses
      .filter((c) => !working.has(normalizeCode(c.code)))
      .map((c) => c.code);

    return {
      period,
      updatedCompletedCodes: orderedCodesFromSet(matrix, working),
      newlyCompletedCodes,
      alreadyCompletedCodes,
      blockedCodes
    };
  }

  function summarize(matrix, completedCodes) {
    const sanitized = sanitizeCompletedSet(matrix, completedCodes);
    const totalGridHours = matrix.courses.reduce((s, c) => s + c.workloadHours, 0);
    const totalCount = matrix.courses.length;
    let completedHours = 0;
    let completedCount = 0;

    const periodMap = new Map();
    for (const c of matrix.courses) {
      if (!periodMap.has(c.period)) {
        periodMap.set(c.period, {
          period: c.period,
          completedHours: 0,
          totalHours: 0,
          completedCount: 0,
          totalCount: 0,
          completionPercent: 0
        });
      }
      const bucket = periodMap.get(c.period);
      bucket.totalHours += c.workloadHours;
      bucket.totalCount += 1;
      if (sanitized.has(normalizeCode(c.code))) {
        completedHours += c.workloadHours;
        completedCount += 1;
        bucket.completedHours += c.workloadHours;
        bucket.completedCount += 1;
      }
    }

    const periods = Array.from(periodMap.values())
      .sort((a, b) => a.period - b.period)
      .map((p) => ({
        ...p,
        completionPercent: p.totalHours > 0 ? Math.round((p.completedHours * 100) / p.totalHours) : 0
      }));

    return {
      completedHours,
      totalGridHours,
      completionPercent: totalGridHours > 0 ? Math.round((completedHours * 100) / totalGridHours) : 0,
      completedCount,
      totalCount,
      periods
    };
  }

  function getCourseRelationships(matrix, targetCode) {
    const target = normalizeCode(targetCode);
    const directPrereqs = new Set();
    const allPrereqs = new Set();
    const directDependents = new Set();
    const allDependents = new Set();

    const byCode = new Map();
    const reverseAdj = new Map();
    for (const c of matrix.courses) {
      const cu = normalizeCode(c.code);
      byCode.set(cu, c);
      if (!reverseAdj.has(cu)) reverseAdj.set(cu, []);
    }
    for (const c of matrix.courses) {
      const cu = normalizeCode(c.code);
      for (const p of c.prerequisites) {
        const pu = normalizeCode(p);
        if (!reverseAdj.has(pu)) reverseAdj.set(pu, []);
        reverseAdj.get(pu).push(cu);
      }
    }

    const startNode = byCode.get(target);
    if (!startNode) {
      return { directPrereqs, allPrereqs, directDependents, allDependents };
    }

    startNode.prerequisites.forEach((p) => directPrereqs.add(normalizeCode(p)));
    const pStack = [...directPrereqs];
    while (pStack.length > 0) {
      const cur = pStack.pop();
      if (allPrereqs.has(cur)) continue;
      allPrereqs.add(cur);
      const node = byCode.get(cur);
      if (node) {
        node.prerequisites.forEach((pp) => {
          const ppu = normalizeCode(pp);
          if (!allPrereqs.has(ppu)) pStack.push(ppu);
        });
      }
    }

    (reverseAdj.get(target) || []).forEach((d) => directDependents.add(d));
    const dStack = [...directDependents];
    while (dStack.length > 0) {
      const cur = dStack.pop();
      if (allDependents.has(cur)) continue;
      allDependents.add(cur);
      (reverseAdj.get(cur) || []).forEach((dd) => {
        if (!allDependents.has(dd)) dStack.push(dd);
      });
    }

    return { directPrereqs, allPrereqs, directDependents, allDependents };
  }

  function isTermWithinMatrixValidity(term, matrix) {
    if (!term || !matrix) return false;
    if (compareTerms(term, matrix.effectiveFrom) < 0) return false;
    if (matrix.effectiveUntil && compareTerms(term, matrix.effectiveUntil) > 0) return false;
    return true;
  }

  function resolveMatrixVersion(matrices, { courseName, registrationNumber } = {}) {
    if (!Array.isArray(matrices) || matrices.length === 0) return null;
    const entryTerm = parseSemesterTerm(registrationNumber);
    const normCourse = normalizeLookupText(courseName);

    let candidates = matrices;
    let isCourseMatched = false;
    if (normCourse) {
      const matched = matrices.filter((m) => {
        const hay = [m.courseCode, m.courseName, ...(m.courseAliases || [])]
          .map(normalizeLookupText)
          .filter(Boolean);
        return hay.some((h) => h === normCourse || h.includes(normCourse) || normCourse.includes(h));
      });
      if (matched.length > 0) {
        candidates = matched;
        isCourseMatched = true;
      }
    }

    if (entryTerm) {
      const exact = candidates.find((m) => isTermWithinMatrixValidity(entryTerm, m));
      if (exact) {
        return {
          matrix: exact,
          studentEntryTerm: entryTerm,
          isCourseMatched,
          isExactVersionMatch: true
        };
      }
      // Closest effectiveFrom <= entryTerm
      const earlier = candidates
        .filter((m) => compareTerms(m.effectiveFrom, entryTerm) <= 0)
        .sort((a, b) => compareTerms(b.effectiveFrom, a.effectiveFrom));
      if (earlier.length > 0) {
        return {
          matrix: earlier[0],
          studentEntryTerm: entryTerm,
          isCourseMatched,
          isExactVersionMatch: false
        };
      }
    }

    return {
      matrix: candidates[0],
      studentEntryTerm: entryTerm,
      isCourseMatched,
      isExactVersionMatch: false
    };
  }

  function searchMatrices(matrices, query) {
    const norm = normalizeLookupText(query);
    if (!norm) return matrices;
    const terms = norm.split(/\s+/).filter(Boolean);

    return matrices
      .map((m) => {
        const hay = normalizeLookupText(
          `${m.courseCode} ${m.courseName} ${m.campus} ${m.curriculumLabel} ${m.degree}`
        );
        if (!terms.every((t) => hay.includes(t))) return null;
        let score = 0;
        if (normalizeLookupText(m.courseCode) === norm) score += 100;
        if (normalizeLookupText(m.courseName).startsWith(norm)) score += 60;
        if (!m.isHistorical) score += 10;
        return { m, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || a.m.courseName.localeCompare(b.m.courseName, "pt-BR"))
      .map((x) => x.m);
  }

  function getRemainingCourses(matrix, completedCodes) {
    if (!matrix) {
      return {
        remainingCount: 0,
        remainingHours: 0,
        remainingMandatoryCount: 0,
        remainingElectivesCount: 0,
        available: [],
        locked: [],
        allRemaining: [],
        allRemainingCodes: new Set()
      };
    }

    const statuses = evaluateAllStatuses(matrix, completedCodes);
    const statusByCode = new Map(statuses.map((s) => [normalizeCode(s.code), s]));
    const available = [];
    const locked = [];
    const allRemaining = [];
    const allRemainingCodes = new Set();
    let remainingHours = 0;
    let remainingMandatoryCount = 0;
    let remainingElectivesCount = 0;

    for (const course of matrix.courses || []) {
      const norm = normalizeCode(course.code);
      const st = statusByCode.get(norm) || { status: "LOCKED", missingPrerequisites: [], missingHours: 0 };
      if (st.status === "COMPLETED") continue;
      const entry = {
        ...course,
        status: st.status,
        missingPrerequisites: st.missingPrerequisites || [],
        missingHours: st.missingHours || 0
      };
      allRemaining.push(entry);
      allRemainingCodes.add(norm);
      remainingHours += course.workloadHours;
      if (course.isElective) remainingElectivesCount += 1;
      else remainingMandatoryCount += 1;
      if (st.status === "AVAILABLE") available.push(entry);
      else locked.push(entry);
    }

    const byPeriodThenCode = (a, b) => a.period - b.period || a.code.localeCompare(b.code);
    available.sort(byPeriodThenCode);
    locked.sort(byPeriodThenCode);
    allRemaining.sort(byPeriodThenCode);

    return {
      remainingCount: allRemaining.length,
      remainingHours,
      remainingMandatoryCount,
      remainingElectivesCount,
      available,
      locked,
      allRemaining,
      allRemainingCodes
    };
  }

  globalThis.VACurriculumEngine = {
    stripDiacriticsLower,
    normalizeCode,
    parseSemesterTerm,
    compareTerms,
    formatTermLabel,
    formatValidityLabel,
    isTermWithinMatrixValidity,
    buildAllMatrices,
    buildLegacyReferencesIndex,
    getLegacyReferencesForCourse,
    getMatricesForCourse,
    resolveBestMatrixForCourse,
    sanitizeCompleted,
    evaluateAllStatuses,
    toggleCourse,
    completePeriod,
    summarize,
    getRemainingCourses,
    getCourseRelationships,
    resolveMatrixVersion,
    searchMatrices
  };
})();
