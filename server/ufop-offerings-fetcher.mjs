/* ==========================================================================
   Vida Acadêmica · Coletor Ao Vivo de Ofertas da UFOP (Zeppelin10)
   Port zero-dependência em Node.js 22 ESM do coletor oficial:
   https://zeppelin10.ufop.br/HorarioAulas/ (sessão JSF/Mojarra)
   - Gerencia JSESSIONID + javax.faces.ViewState + troca de semestre via AJAX
   - Normaliza todos os horários nos 16 slots oficiais de 50 min da UFOP
   - Cache em memória (TTL 30 min) + single-flight deduplication + cooldown
   ========================================================================== */

export const ZEPPELIN_URL = "https://zeppelin10.ufop.br/HorarioAulas/";
export const ZEPPELIN_ORIGIN = "https://zeppelin10.ufop.br/";
const USER_AGENT = "VidaAcademicaUFOP/1.2 (+https://github.com/NuncaMorto/Vida-Academica-Web-App)";
const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_DELAY_MS = 70;
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000;
const FORCE_COOLDOWN_MS = 5 * 60 * 1000;

export const OFFICIAL_SLOTS = [
  ["07:30", "08:20", "manha"],
  ["08:20", "09:10", "manha"],
  ["09:20", "10:10", "manha"],
  ["10:10", "11:00", "manha"],
  ["11:10", "12:00", "manha"],
  ["12:00", "12:50", "manha"],
  ["13:30", "14:20", "tarde"],
  ["14:20", "15:10", "tarde"],
  ["15:20", "16:10", "tarde"],
  ["16:10", "17:00", "tarde"],
  ["17:10", "18:00", "tarde"],
  ["18:00", "18:50", "tarde"],
  ["19:00", "19:50", "noite"],
  ["19:50", "20:40", "noite"],
  ["21:00", "21:50", "noite"],
  ["21:50", "22:40", "noite"]
];

const DAY_ORDER = { SEG: 0, TER: 1, QUA: 2, QUI: 3, SEX: 4, SAB: 5, DOM: 6 };
const TIME_ORDER = new Map(OFFICIAL_SLOTS.map(([start], idx) => [start, idx]));

function toMinutes(hhmm) {
  const [hh, mm] = String(hhmm).split(":");
  return Number(hh) * 60 + Number(mm);
}

const OFFICIAL_SLOTS_MINUTES = OFFICIAL_SLOTS.map(([start, end, turno]) => ({
  start,
  end,
  turno,
  startMin: toMinutes(start),
  endMin: toMinutes(end)
}));

const FORM_ACTION_RE = /<form\b[^>]*\bid=["']formPrincipal["'][^>]*\baction=["']([^"']+)["']/i;
const VIEWSTATE_INPUT_RE = /<input\b[^>]*\bname=["']javax\.faces\.ViewState["'][^>]*\bvalue=["']([^"']+)["']/i;
const VIEWSTATE_AJAX_RE = /<update\s+id=["'][^"']*javax\.faces\.ViewState[^"']*["']><!\[CDATA\[([^\]]+)\]\]><\/update>/i;
const SEMESTER_SELECT_RE = /<select\b[^>]*\bid=["']formPrincipal:anoSemestre["'][^>]*>([\s\S]*?)<\/select>/i;
const OPTION_RE = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
const DEPT_ROW_RE =
  /formPrincipal:tabela:(\d+):(j_idt\d+)['"][\s\S]*?id=["']formPrincipal:tabela:\1:codigoDepartamento["'][^>]*>([\s\S]*?)<\/span>[\s\S]*?id=["']formPrincipal:tabela:\1:descricao["'][^>]*>([\s\S]*?)<\/span>/gi;
const OFFERING_TABLE_RE = /<table\b[^>]*\bid=["']formPrincipal:tabela["'][^>]*>([\s\S]*?)<\/table>/i;
const TR_ROW_RE = /<tr\b[^>]*\bclass=["'](?:impar|par)["'][^>]*>([\s\S]*?)<\/tr>/gi;
const SPAN_FIELD_RE = /<span\b[^>]*\bid=["']formPrincipal:tabela:\d+:([a-zA-Z0-9_]+)["'][^>]*>([\s\S]*?)<\/span>/gi;
const SCHEDULE_PART_RE = /^(SEG|TER|QUA|QUI|SEX|SAB|DOM)\s+(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})(?:\(([A-Z+]+)\))?$/i;
const PROF_KIND_SUFFIX_RE = /\s*\((T\+P|T|P)\)\s*$/i;
const TAG_STRIP_RE = /<[^>]+>/g;

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á", Aacute: "Á",
  agrave: "à", Agrave: "À",
  acirc: "â", Acirc: "Â",
  atilde: "ã", Atilde: "Ã",
  eacute: "é", Eacute: "É",
  ecirc: "ê", Ecirc: "Ê",
  iacute: "í", Iacute: "Í",
  oacute: "ó", Oacute: "Ó",
  ocirc: "ô", Ocirc: "Ô",
  otilde: "õ", Otilde: "Õ",
  uacute: "ú", Uacute: "Ú",
  uuml: "ü", Uuml: "Ü",
  ccedil: "ç", Ccedil: "Ç",
  ordm: "º", ordf: "ª",
  ndash: "–", mdash: "—"
};

export function decodeHtmlEntities(str) {
  return String(str || "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity) ? NAMED_ENTITIES[entity] : match;
  });
}

export function cleanHtmlText(raw) {
  return decodeHtmlEntities(String(raw || "").replace(TAG_STRIP_RE, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeModality(raw) {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim().toUpperCase();
  if (!cleaned) return "";
  if (cleaned === "PRESENCIAL") return "Presencial";
  if (cleaned === "ENSINO À DISTÂNCIA" || cleaned === "ENSINO A DISTANCIA" || cleaned === "EAD") {
    return "Ensino à Distância";
  }
  if (cleaned === "SEMI PRESENCIAL" || cleaned === "SEMIPRESENCIAL" || cleaned === "SEMI-PRESENCIAL") {
    return "Semipresencial";
  }
  return cleaned.charAt(0) + cleaned.slice(1).toLowerCase();
}

function normalizeLanguage(raw) {
  const cleaned = String(raw || "").replace(/\s+/g, " ").trim().toUpperCase();
  const map = {
    PORTUGUES: "Português",
    "PORTUGUÊS": "Português",
    INGLES: "Inglês",
    "INGLÊS": "Inglês",
    ESPANHOL: "Espanhol",
    FRANCES: "Francês",
    "FRANCÊS": "Francês",
    ALEMAO: "Alemão",
    "ALEMÃO": "Alemão",
    ITALIANO: "Italiano"
  };
  if (!cleaned) return "";
  return map[cleaned] || cleaned.charAt(0) + cleaned.slice(1).toLowerCase();
}

function combineKinds(existing, incoming) {
  const parts = new Set();
  for (const val of [existing, incoming]) {
    const up = String(val || "").trim().toUpperCase();
    if (up === "T+P") {
      parts.add("T");
      parts.add("P");
    } else if (up) {
      parts.add(up);
    }
  }
  if (parts.has("T") && parts.has("P")) return "T+P";
  if (parts.has("T")) return "T";
  if (parts.has("P")) return "P";
  return Array.from(parts).sort()[0] || "";
}

export function parseProfessors(rawProfessors) {
  const names = [];
  const seen = new Set();
  const inferredKinds = new Set();
  for (const part of String(rawProfessors || "").split("/")) {
    let token = part.replace(/\s+/g, " ").trim();
    if (!token) continue;
    const mKind = token.match(PROF_KIND_SUFFIX_RE);
    if (mKind) {
      const rawK = mKind[1].toUpperCase();
      if (rawK === "T+P") {
        inferredKinds.add("T");
        inferredKinds.add("P");
      } else {
        inferredKinds.add(rawK);
      }
      token = token.replace(PROF_KIND_SUFFIX_RE, "").trim();
    }
    const key = token.toLowerCase();
    if (token && !seen.has(key)) {
      seen.add(key);
      names.push(token);
    }
  }
  return { names, inferredKinds };
}

export function parseScheduleSlots(rawSchedule) {
  if (!String(rawSchedule || "").trim()) return [];
  const slotMap = new Map();

  for (const rawPart of String(rawSchedule).split("/")) {
    const part = rawPart.replace(/\s+/g, " ").trim();
    if (!part) continue;
    const m = part.match(SCHEDULE_PART_RE);
    if (!m) continue;

    const day = m[1].toUpperCase();
    const startMin = toMinutes(m[2]);
    const endMin = toMinutes(m[3]);
    const kind = (m[4] || "T").toUpperCase();

    let matched = OFFICIAL_SLOTS_MINUTES.filter((s) => s.startMin >= startMin && s.endMin <= endMin);
    if (matched.length === 0) {
      matched = OFFICIAL_SLOTS_MINUTES.filter((s) => s.startMin < endMin && s.endMin > startMin);
    }

    for (const s of matched) {
      const key = `${day}_${s.start}`;
      const existing = slotMap.get(key);
      if (existing) {
        existing.kind = combineKinds(existing.kind, kind);
      } else {
        slotMap.set(key, {
          day,
          time: s.start,
          end: s.end,
          turno: s.turno,
          kind
        });
      }
    }
  }

  return Array.from(slotMap.values()).sort(
    (a, b) => (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99) || (TIME_ORDER.get(a.time) ?? 99) - (TIME_ORDER.get(b.time) ?? 99)
  );
}

function parseIntSafe(raw) {
  const digits = String(raw || "").replace(/[^\d-]/g, "");
  if (!digits) return 0;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function turmaSortCompare(a, b) {
  const numA = /^\d+/.exec(a)?.[0];
  const numB = /^\d+/.exec(b)?.[0];
  if (numA && numB) {
    const diff = Number(numA) - Number(numB);
    if (diff !== 0) return diff;
  } else if (numA) {
    return -1;
  } else if (numB) {
    return 1;
  }
  return a.localeCompare(b);
}

function mergeDistinctText(existing, incoming) {
  if (!incoming) return existing;
  if (!existing) return incoming;
  const parts = existing.split(" / ").map((p) => p.trim()).filter(Boolean);
  for (const inc of incoming.split(" / ").map((p) => p.trim()).filter(Boolean)) {
    if (!parts.includes(inc)) parts.push(inc);
  }
  return parts.join(" / ");
}

export function parseSemestersFromHtml(pageHtml) {
  const selectMatch = String(pageHtml || "").match(SEMESTER_SELECT_RE);
  if (!selectMatch) return { selected: "", semesters: [] };
  const body = selectMatch[1];
  const semesters = [];
  let selected = "";
  OPTION_RE.lastIndex = 0;
  let m;
  while ((m = OPTION_RE.exec(body)) !== null) {
    const attrs = m[1] || "";
    const label = cleanHtmlText(m[2] || "");
    const valMatch = attrs.match(/\bvalue=["']([^"']+)["']/i);
    const value = valMatch ? decodeHtmlEntities(valMatch[1]).trim() : label;
    if (!value) continue;
    if (!semesters.includes(value)) semesters.push(value);
    if (/\bselected\b/i.test(attrs)) selected = value;
  }
  return { selected: selected || semesters[0] || "", semesters };
}

export function parseDepartmentsFromHtml(sourceHtml) {
  const depts = [];
  DEPT_ROW_RE.lastIndex = 0;
  let m;
  while ((m = DEPT_ROW_RE.exec(String(sourceHtml || ""))) !== null) {
    depts.push({
      code: cleanHtmlText(m[3]).toUpperCase(),
      name: cleanHtmlText(m[4]),
      rowIndex: Number.parseInt(m[1], 10),
      buttonId: m[2]
    });
  }
  depts.sort((a, b) => a.rowIndex - b.rowIndex);
  return depts;
}

export function parseDepartmentRows(deptHtml) {
  const tableMatch = String(deptHtml || "").match(OFFERING_TABLE_RE);
  const tableBody = tableMatch ? tableMatch[1] : String(deptHtml || "");
  const rows = [];
  TR_ROW_RE.lastIndex = 0;
  let trMatch;
  while ((trMatch = TR_ROW_RE.exec(tableBody)) !== null) {
    const trHtml = trMatch[1];
    const fields = {};
    SPAN_FIELD_RE.lastIndex = 0;
    let spanMatch;
    while ((spanMatch = SPAN_FIELD_RE.exec(trHtml)) !== null) {
      fields[spanMatch[1]] = cleanHtmlText(spanMatch[2]);
    }
    if (fields.codigo || fields.disciplina) {
      rows.push(fields);
    }
  }
  return rows;
}

export function buildOfferingsFromRows(dept, rows, offeringsByCode) {
  for (const row of rows) {
    const code = String(row.codigo || "").toUpperCase().trim();
    if (!code) continue;
    const name = String(row.disciplina || "").trim();
    const turmaId = String(row.turma || "").trim() || "1";
    const rawSchedule = String(row.horario || "").trim();
    const slots = parseScheduleSlots(rawSchedule);
    const modality = normalizeModality(row.oferta || "");
    const vacRemaining = parseIntSafe(row.vagas || "0");
    const enrolled = parseIntSafe(row.matriculados || "0");
    const { names: professors, inferredKinds } = parseProfessors(row.professores || "");
    const building = String(row.predio || "").trim();
    const language = normalizeLanguage(row.idioma || "");
    const reservation = String(row.reserva || "").trim();

    let courseEntry = offeringsByCode.get(code);
    if (!courseEntry) {
      courseEntry = {
        code,
        name,
        department: dept.code,
        departmentName: dept.name,
        _modalities: new Map(),
        _turmas: new Map()
      };
      offeringsByCode.set(code, courseEntry);
    } else if (!courseEntry.name && name) {
      courseEntry.name = name;
    }

    if (modality) {
      courseEntry._modalities.set(modality, (courseEntry._modalities.get(modality) || 0) + 1);
    }

    let turmaEntry = courseEntry._turmas.get(turmaId);
    if (!turmaEntry) {
      turmaEntry = {
        id: turmaId,
        _slotMap: new Map(),
        _inferredKinds: new Set(),
        professors: [],
        _profSeen: new Set(),
        building,
        language,
        reservation,
        vacanciesRemaining: vacRemaining,
        enrolledCount: enrolled,
        rawSchedule
      };
      courseEntry._turmas.set(turmaId, turmaEntry);
    } else {
      turmaEntry.building = mergeDistinctText(turmaEntry.building, building);
      turmaEntry.language = mergeDistinctText(turmaEntry.language, language);
      turmaEntry.reservation = mergeDistinctText(turmaEntry.reservation, reservation);
      turmaEntry.rawSchedule = mergeDistinctText(turmaEntry.rawSchedule, rawSchedule);
      turmaEntry.vacanciesRemaining = Math.max(turmaEntry.vacanciesRemaining, vacRemaining);
      turmaEntry.enrolledCount = Math.max(turmaEntry.enrolledCount, enrolled);
    }

    for (const k of inferredKinds) turmaEntry._inferredKinds.add(k);
    for (const prof of professors) {
      const key = prof.toLowerCase();
      if (!turmaEntry._profSeen.has(key)) {
        turmaEntry._profSeen.add(key);
        turmaEntry.professors.push(prof);
      }
    }
    for (const slot of slots) {
      const sKey = `${slot.day}_${slot.time}`;
      const existing = turmaEntry._slotMap.get(sKey);
      if (existing) {
        existing.kind = combineKinds(existing.kind, slot.kind);
      } else {
        turmaEntry._slotMap.set(sKey, { ...slot });
      }
    }
  }
}

export function finalizeOfferings(offeringsByCode) {
  const finalized = [];
  const sortedCodes = Array.from(offeringsByCode.keys()).sort();

  for (const code of sortedCodes) {
    const rawCourse = offeringsByCode.get(code);
    const turmasOut = [];
    const sortedTurmaIds = Array.from(rawCourse._turmas.keys()).sort(turmaSortCompare);

    for (const turmaId of sortedTurmaIds) {
      const rawTurma = rawCourse._turmas.get(turmaId);
      const sortedSlots = Array.from(rawTurma._slotMap.values()).sort(
        (a, b) =>
          (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99) ||
          (TIME_ORDER.get(a.time) ?? 99) - (TIME_ORDER.get(b.time) ?? 99)
      );

      let kindAcc = "";
      for (const s of sortedSlots) kindAcc = combineKinds(kindAcc, s.kind);
      if (!kindAcc) {
        for (const pk of Array.from(rawTurma._inferredKinds).sort()) {
          kindAcc = combineKinds(kindAcc, pk);
        }
      }

      const label = kindAcc ? `${turmaId}${kindAcc}` : turmaId;
      const vacRem = Number(rawTurma.vacanciesRemaining) || 0;
      const enrolled = Number(rawTurma.enrolledCount) || 0;
      turmasOut.push({
        id: turmaId,
        label,
        type: kindAcc,
        professors: rawTurma.professors,
        building: rawTurma.building,
        language: rawTurma.language,
        reservation: rawTurma.reservation,
        vacanciesTotal: vacRem + enrolled,
        vacanciesRemaining: vacRem,
        enrolledCount: enrolled,
        rawSchedule: rawTurma.rawSchedule,
        slots: sortedSlots
      });
    }

    let modality = "Presencial";
    let topCount = -1;
    for (const [m, count] of rawCourse._modalities.entries()) {
      if (count > topCount) {
        topCount = count;
        modality = m;
      }
    }
    const hoursWeek = turmasOut.reduce((max, t) => Math.max(max, t.slots.length), 0);

    finalized.push({
      code: rawCourse.code,
      name: rawCourse.name,
      department: rawCourse.department,
      departmentName: rawCourse.departmentName,
      modality,
      hoursWeek,
      turmas: turmasOut
    });
  }

  return finalized;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

class ZeppelinSession {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, retries = 3 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.retries = Math.max(1, retries);
    this.cookies = new Map();
    this.postUrl = ZEPPELIN_URL;
    this.viewState = "";
    this.semester = "";
    this.availableSemesters = [];
    this.departments = [];
  }

  _cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  _ingestCookies(headers) {
    for (const raw of extractSetCookies(headers)) {
      const pair = String(raw).split(";")[0];
      const eqIdx = pair.indexOf("=");
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const val = pair.slice(eqIdx + 1).trim();
        if (name) this.cookies.set(name, val);
      }
    }
  }

  async _request(url, { method = "GET", headers = {}, body = undefined, signal = undefined } = {}) {
    let lastError = null;
    for (let attempt = 1; attempt <= this.retries; attempt++) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(new Error("UFOP request timeout")), this.timeoutMs);
      const onOuterAbort = () => ac.abort(signal?.reason || new Error("Aborted"));
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timer);
          throw new Error("Coleta cancelada pelo usuário.");
        }
        signal.addEventListener("abort", onOuterAbort, { once: true });
      }

      try {
        const reqHeaders = {
          "User-Agent": USER_AGENT,
          ...headers
        };
        const cookieStr = this._cookieHeader();
        if (cookieStr) reqHeaders.Cookie = cookieStr;

        const resp = await this.fetchImpl(url, {
          method,
          headers: reqHeaders,
          body,
          signal: ac.signal
        });
        this._ingestCookies(resp.headers);
        if (!resp.ok) {
          throw new Error(`Zeppelin10 HTTP ${resp.status}`);
        }
        return await resp.text();
      } catch (err) {
        lastError = err;
        if (signal?.aborted) throw err;
        if (attempt < this.retries) {
          await sleep(400 * attempt);
        }
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onOuterAbort);
      }
    }
    throw lastError || new Error("Falha ao consultar o Zeppelin10 UFOP.");
  }

  async initialize(targetSemester, { signal } = {}) {
    this.cookies.clear();
    const pageHtml = await this._request(ZEPPELIN_URL, { signal });

    const mAction = pageHtml.match(FORM_ACTION_RE);
    if (!mAction) {
      throw new Error("Não foi possível localizar o formulário principal no Zeppelin10.");
    }
    this.postUrl = new URL(decodeHtmlEntities(mAction[1]), ZEPPELIN_ORIGIN).href;

    const mVs = pageHtml.match(VIEWSTATE_INPUT_RE);
    if (!mVs) {
      throw new Error("Não foi possível localizar javax.faces.ViewState no Zeppelin10.");
    }
    this.viewState = decodeHtmlEntities(mVs[1]);

    const { selected, semesters } = parseSemestersFromHtml(pageHtml);
    this.availableSemesters = semesters;
    const effectiveSemester = targetSemester && String(targetSemester).trim() ? String(targetSemester).trim() : selected || "2026/2";
    this.semester = effectiveSemester;

    let deptSourceHtml = pageHtml;
    if (selected && effectiveSemester !== selected) {
      deptSourceHtml = await this._switchSemester(effectiveSemester, { signal });
    }

    this.departments = parseDepartmentsFromHtml(deptSourceHtml);
    if (this.departments.length === 0) {
      throw new Error(`Nenhum departamento encontrado no Zeppelin10 para o semestre "${effectiveSemester}".`);
    }
    return this.departments;
  }

  async _switchSemester(targetSemester, { signal } = {}) {
    const params = new URLSearchParams({
      "javax.faces.partial.ajax": "true",
      "javax.faces.source": "formPrincipal:anoSemestre",
      "javax.faces.partial.execute": "@all",
      "javax.faces.partial.render": "formPrincipal:caminhoMenu formPrincipal:tabela",
      "javax.faces.behavior.event": "change",
      "javax.faces.partial.event": "change",
      formPrincipal: "formPrincipal",
      "formPrincipal:anoSemestre": targetSemester,
      "javax.faces.ViewState": this.viewState
    });
    const xmlResp = await this._request(this.postUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Faces-Request": "partial/ajax"
      },
      body: params.toString(),
      signal
    });
    const mVs = xmlResp.match(VIEWSTATE_AJAX_RE);
    if (mVs) {
      this.viewState = decodeHtmlEntities(mVs[1]);
    }
    return xmlResp;
  }

  async fetchDepartmentHtml(dept, { signal } = {}) {
    const fieldName = `formPrincipal:tabela:${dept.rowIndex}:${dept.buttonId}`;
    for (let sessionTry = 0; sessionTry < 2; sessionTry++) {
      const params = new URLSearchParams({
        formPrincipal: "formPrincipal",
        "formPrincipal:anoSemestre": this.semester,
        [fieldName]: fieldName,
        "javax.faces.ViewState": this.viewState
      });
      const pageHtml = await this._request(this.postUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
        },
        body: params.toString(),
        signal
      });
      if (pageHtml.includes("formPrincipal:tabela") && (pageHtml.includes(":disciplina") || pageHtml.includes("cabecalhoTabela"))) {
        return pageHtml;
      }
      if (sessionTry === 0) {
        await this.initialize(this.semester, { signal });
      }
    }
    throw new Error(`Resposta HTML inválida do Zeppelin10 ao consultar departamento ${dept.code}.`);
  }
}

export function createOfferingsSyncService({
  fetchImpl = globalThis.fetch,
  delayMs = DEFAULT_DELAY_MS,
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  forceCooldownMs = FORCE_COOLDOWN_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  const cacheBySemester = new Map(); // semester -> { catalog, fetchedAtMs }
  const inFlightBySemester = new Map(); // semester -> { promise, listeners: Set<fn>, lastProgress }
  let semestersCache = null; // { selected, semesters, fetchedAtMs }

  function getCachedCatalog(semester) {
    const key = String(semester || "").trim();
    if (!key) {
      // Return most recently cached semester if any
      let latest = null;
      for (const entry of cacheBySemester.values()) {
        if (!latest || entry.fetchedAtMs > latest.fetchedAtMs) latest = entry;
      }
      if (!latest) return null;
      return { ...latest, fresh: Date.now() - latest.fetchedAtMs < cacheTtlMs };
    }
    const entry = cacheBySemester.get(key);
    if (!entry) return null;
    return { ...entry, fresh: Date.now() - entry.fetchedAtMs < cacheTtlMs };
  }

  function getCacheSummary() {
    const cachedSemesters = [];
    for (const [sem, entry] of cacheBySemester.entries()) {
      cachedSemesters.push({
        semester: sem,
        fetchedAt: new Date(entry.fetchedAtMs).toISOString(),
        courseCount: entry.catalog.courseCount,
        sectionCount: entry.catalog.sectionCount,
        fresh: Date.now() - entry.fetchedAtMs < cacheTtlMs
      });
    }
    return {
      sourceUrl: ZEPPELIN_URL,
      cacheTtlMinutes: Math.round(cacheTtlMs / 60000),
      cachedSemesters
    };
  }

  async function listSemesters({ force = false } = {}) {
    if (!force && semestersCache && Date.now() - semestersCache.fetchedAtMs < 10 * 60 * 1000) {
      return {
        selected: semestersCache.selected,
        semesters: semestersCache.semesters,
        sourceUrl: ZEPPELIN_URL,
        fromCache: true
      };
    }
    const session = new ZeppelinSession({ fetchImpl, timeoutMs, retries: 2 });
    const html = await session._request(ZEPPELIN_URL);
    const parsed = parseSemestersFromHtml(html);
    semestersCache = { ...parsed, fetchedAtMs: Date.now() };
    return {
      selected: parsed.selected,
      semesters: parsed.semesters,
      sourceUrl: ZEPPELIN_URL,
      fromCache: false
    };
  }

  async function syncOfferings({ semester = "", force = false, onProgress = null } = {}) {
    const cleanSem = String(semester || "").trim();
    const existing = cleanSem ? getCachedCatalog(cleanSem) : null;
    if (existing) {
      const ageMs = Date.now() - existing.fetchedAtMs;
      if (!force && ageMs < cacheTtlMs) {
        onProgress?.({
          phase: "cached",
          done: existing.catalog.departmentCount,
          total: existing.catalog.departmentCount,
          semester: existing.catalog.semester,
          coursesSoFar: existing.catalog.courseCount,
          message: `Usando cache recente do servidor (${existing.catalog.semester}).`
        });
        return { catalog: existing.catalog, fromCache: true, fetchedAt: new Date(existing.fetchedAtMs).toISOString() };
      }
      if (force && ageMs < forceCooldownMs) {
        onProgress?.({
          phase: "cached",
          done: existing.catalog.departmentCount,
          total: existing.catalog.departmentCount,
          semester: existing.catalog.semester,
          coursesSoFar: existing.catalog.courseCount,
          message: `Ofertas ${existing.catalog.semester} atualizadas há menos de ${Math.round(forceCooldownMs / 60000)} min; retornando versão recente.`
        });
        return { catalog: existing.catalog, fromCache: true, fetchedAt: new Date(existing.fetchedAtMs).toISOString() };
      }
    }

    const flightKey = cleanSem || "__default__";
    const existingFlight = inFlightBySemester.get(flightKey);
    if (existingFlight) {
      if (typeof onProgress === "function") {
        existingFlight.listeners.add(onProgress);
        if (existingFlight.lastProgress) onProgress(existingFlight.lastProgress);
      }
      try {
        return await existingFlight.promise;
      } finally {
        if (typeof onProgress === "function") existingFlight.listeners.delete(onProgress);
      }
    }

    const listeners = new Set();
    if (typeof onProgress === "function") listeners.add(onProgress);

    const flightState = {
      listeners,
      lastProgress: null,
      promise: null
    };

    const emit = (evt) => {
      flightState.lastProgress = evt;
      for (const fn of flightState.listeners) {
        try {
          fn(evt);
        } catch (_) {}
      }
    };

    flightState.promise = (async () => {
      try {
        emit({
          phase: "init",
          done: 0,
          total: 0,
          semester: cleanSem || "atual",
          coursesSoFar: 0,
          message: "Conectando ao Zeppelin10 (site oficial da UFOP)..."
        });

        const session = new ZeppelinSession({ fetchImpl, timeoutMs, retries: 3 });
        const departments = await session.initialize(cleanSem);
        const resolvedSem = session.semester;

        // If default semester resolved to one already fresh in cache, return early unless force
        if (!cleanSem && !force) {
          const hit = getCachedCatalog(resolvedSem);
          if (hit && hit.fresh) {
            emit({
              phase: "cached",
              done: hit.catalog.departmentCount,
              total: hit.catalog.departmentCount,
              semester: resolvedSem,
              coursesSoFar: hit.catalog.courseCount,
              message: `Usando cache recente do servidor (${resolvedSem}).`
            });
            return { catalog: hit.catalog, fromCache: true, fetchedAt: new Date(hit.fetchedAtMs).toISOString() };
          }
        }

        const offeringsByCode = new Map();
        for (let i = 0; i < departments.length; i++) {
          const dept = departments[i];
          emit({
            phase: "fetching",
            done: i,
            total: departments.length,
            semester: resolvedSem,
            departmentCode: dept.code,
            departmentName: dept.name,
            coursesSoFar: offeringsByCode.size,
            message: `Buscando ${dept.code} (${i + 1}/${departments.length}) — ${dept.name}`
          });

          const deptHtml = await session.fetchDepartmentHtml(dept);
          const rows = parseDepartmentRows(deptHtml);
          buildOfferingsFromRows(dept, rows, offeringsByCode);

          if (delayMs > 0 && i + 1 < departments.length) {
            await sleep(delayMs);
          }
        }

        const offerings = finalizeOfferings(offeringsByCode);
        const sectionCount = offerings.reduce((s, o) => s + o.turmas.length, 0);
        const generatedAt = new Date().toISOString();
        const cleanDepartments = departments.map((d) => ({
          code: d.code,
          name: d.name,
          rowIndex: d.rowIndex
        }));

        const catalog = {
          schemaVersion: 1,
          semester: resolvedSem,
          sourceUrl: ZEPPELIN_URL,
          generatedAt,
          departmentCount: cleanDepartments.length,
          courseCount: offerings.length,
          sectionCount,
          departments: cleanDepartments,
          offerings
        };

        const now = Date.now();
        cacheBySemester.set(resolvedSem, { catalog, fetchedAtMs: now });
        emit({
          phase: "done",
          done: departments.length,
          total: departments.length,
          semester: resolvedSem,
          coursesSoFar: offerings.length,
          sectionCount,
          message: `Catálogo ${resolvedSem} atualizado (${offerings.length} disciplinas · ${sectionCount} turmas).`
        });

        return { catalog, fromCache: false, fetchedAt: generatedAt };
      } finally {
        inFlightBySemester.delete(flightKey);
      }
    })();

    inFlightBySemester.set(flightKey, flightState);
    try {
      return await flightState.promise;
    } finally {
      if (typeof onProgress === "function") flightState.listeners.delete(onProgress);
    }
  }

  return {
    getCachedCatalog,
    getCacheSummary,
    listSemesters,
    syncOfferings
  };
}
