/**
 * Camada de dados e persistência no localStorage.
 * Mantém perfis de ciclo, matérias, registros diários, histórico de voltas,
 * aulas e preferências (tema e estado do cronômetro).
 */
(function () {
  "use strict";

  const STORAGE_KEY = "concurso_ciclo_app_v1";
  const SNAPSHOTS_KEY = STORAGE_KEY + "_snapshots";
  const CORRUPT_PREFIX = STORAGE_KEY + "_corrompido_";
  const MAX_SNAPSHOTS = 6;
  const MAX_TOMBSTONES = 4000;

  // Matérias do ciclo SEFAZ-DF (15 h por volta, 1 h por matéria como ponto de partida)
  const DEFAULT_SUBJECTS = [
    "Português",
    "Direito Administrativo",
    "Direito Constitucional",
    "RLM, Estatística e Mat. Financeira",
    "TI e dados",
    "Economia e Finanças Públicas",
    "Direito Tributário",
    "Contabilidade Geral e Custos",
    "Direito Financeiro e AFO",
    "Legislação Tributária do DF",
    "Auditoria Fiscal",
    "Contabilidade Pública",
    "Administração Pública",
    "LODF e Conhecimentos do DF",
    "Civil, Empresarial e Penal",
  ];

  // Informação sobre a última carga (usada pela interface para avisar o usuário)
  let lastLoadInfo = { recovered: false, corruptKey: null };

  /**
   * Cria estado inicial padrão para novos usuários.
   */
  function createDefaultState() {
    const today = AppUtils.getTodayLocalISO();
    const defaultProfileId = "prof_base";
    const subjects = DEFAULT_SUBJECTS.map((name, idx) => ({
      id: "sub_" + String(idx + 1).padStart(2, "0"),
      name,
      targetHours: 1,
    }));

    return {
      version: 1,
      updatedAt: 0,
      theme: getPreferredTheme(),
      deletedIds: {},
      activeProfileId: defaultProfileId,
      profiles: [
        {
          id: defaultProfileId,
          name: "SEFAZ-DF",
          voltaAtual: 1,
          lapStartDate: today,
          subjects,
          registros: [],
          voltasHistorico: [],
          aulas: [],
        },
      ],
      timer: {
        running: false,
        startedAt: null,
        accumulatedMs: 0,
        subjectId: subjects[0].id,
      },
    };
  }

  function getPreferredTheme() {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return "light";
  }

  /**
   * Sanitiza um objeto de estado carregado do localStorage ou importado via JSON.
   */
  function sanitizeState(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.profiles) || raw.profiles.length === 0) {
      throw new Error("Formato de backup inválido: lista de perfis ausente.");
    }

    const today = AppUtils.getTodayLocalISO();
    const profiles = raw.profiles.map((p, idx) => ({
      id: typeof p.id === "string" && p.id.trim() ? p.id.trim() : AppUtils.generateId("prof_" + idx),
      name: typeof p.name === "string" && p.name.trim() ? p.name.trim() : `Ciclo ${idx + 1}`,
      voltaAtual: Number.isInteger(p.voltaAtual) && p.voltaAtual >= 1 ? p.voltaAtual : 1,
      lapStartDate: typeof p.lapStartDate === "string" && p.lapStartDate ? p.lapStartDate : today,
      subjects: Array.isArray(p.subjects)
        ? p.subjects
            .filter((s) => s && typeof s.name === "string" && s.name.trim())
            .map((s) => ({
              id: typeof s.id === "string" && s.id ? s.id : AppUtils.generateId("sub"),
              name: s.name.trim(),
              targetHours: Math.max(0.25, AppUtils.roundHours(Number(s.targetHours) || 1)),
              updatedAt: Number(s.updatedAt) || 0,
            }))
        : [],
      registros: Array.isArray(p.registros)
        ? p.registros
            .filter((r) => r && r.subjectId && Number(r.hours) > 0)
            .map((r) => ({
              id: typeof r.id === "string" && r.id ? r.id : AppUtils.generateId("log"),
              date: typeof r.date === "string" && r.date ? r.date : today,
              subjectId: String(r.subjectId),
              subjectName: typeof r.subjectName === "string" ? r.subjectName : "",
              hours: AppUtils.roundHours(Number(r.hours)),
              volta: Number.isInteger(r.volta) && r.volta >= 1 ? r.volta : 1,
              note: typeof r.note === "string" ? r.note.trim() : "",
              createdAt: Number(r.createdAt) || Date.now(),
              updatedAt: Number(r.updatedAt) || 0,
            }))
        : [],
      voltasHistorico: Array.isArray(p.voltasHistorico) ? p.voltasHistorico : [],
      aulas: Array.isArray(p.aulas)
        ? p.aulas
            .filter((a) => a && typeof a.materia === "string" && typeof a.aula === "string")
            .map((a, aIdx) => ({
              id: typeof a.id === "string" && a.id ? a.id : AppUtils.generateId("aula"),
              materia: a.materia.trim(),
              aula: a.aula.trim(),
              topico: typeof a.topico === "string" ? a.topico.trim() : "",
              materiaCurso: typeof a.materiaCurso === "string" ? a.materiaCurso.trim() : "",
              tags: Array.isArray(a.tags) ? a.tags.filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim()) : [],
              concluida: Boolean(a.concluida),
              order: typeof a.order === "number" ? a.order : aIdx,
              updatedAt: Number(a.updatedAt) || 0,
            }))
        : [],
    }));

    const activeExists = profiles.some((p) => p.id === raw.activeProfileId);
    const activeProfileId = activeExists ? raw.activeProfileId : profiles[0].id;
    const theme = raw.theme === "dark" ? "dark" : "light";

    const timer =
      raw.timer && typeof raw.timer === "object"
        ? {
            running: Boolean(raw.timer.running),
            startedAt: raw.timer.startedAt ? Number(raw.timer.startedAt) : null,
            accumulatedMs: Math.max(0, Number(raw.timer.accumulatedMs) || 0),
            subjectId: typeof raw.timer.subjectId === "string" ? raw.timer.subjectId : "",
          }
        : { running: false, startedAt: null, accumulatedMs: 0, subjectId: "" };

    const deletedIds = {};
    if (raw.deletedIds && typeof raw.deletedIds === "object") {
      for (const [id, ts] of Object.entries(raw.deletedIds)) {
        if (typeof id === "string" && id) deletedIds[id] = Number(ts) || 0;
      }
    }

    return {
      version: 1,
      updatedAt: Number(raw.updatedAt) || 0,
      theme,
      deletedIds,
      activeProfileId,
      profiles,
      timer,
    };
  }

  function loadState() {
    lastLoadInfo = { recovered: false, corruptKey: null };
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      console.warn("localStorage indisponível.", err);
    }

    if (!saved) {
      const fresh = createDefaultState();
      saveState(fresh, { touch: false });
      return fresh;
    }

    try {
      const state = sanitizeState(JSON.parse(saved));
      maybeDailySnapshot(state);
      return state;
    } catch (err) {
      // Nunca descarta dados que não conseguimos ler: guarda o texto original
      // numa chave separada e tenta a cópia automática mais recente.
      console.warn("Erro ao carregar localStorage; preservando conteúdo original.", err);
      const corruptKey = CORRUPT_PREFIX + Date.now();
      try {
        localStorage.setItem(corruptKey, saved);
      } catch (e) {
        console.warn("Não foi possível preservar o conteúdo corrompido.", e);
      }
      lastLoadInfo = { recovered: true, corruptKey };

      const snaps = listSnapshots();
      for (const snap of snaps) {
        try {
          const restored = sanitizeState(JSON.parse(snap.data));
          saveState(restored, { touch: false });
          lastLoadInfo.restoredFrom = snap.at;
          return restored;
        } catch (e) {
          // tenta a próxima cópia
        }
      }

      const fresh = createDefaultState();
      saveState(fresh, { touch: false });
      return fresh;
    }
  }

  function getLastLoadInfo() {
    return lastLoadInfo;
  }

  /**
   * Salva no localStorage. Retorna false se o navegador recusar (ex.: cota cheia).
   */
  function saveState(state, options) {
    const touch = !options || options.touch !== false;
    if (touch) {
      state.updatedAt = Date.now();
    }
    pruneTombstones(state);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.error("Falha ao salvar no localStorage:", err);
      return false;
    }
  }

  /* ------------------------------------------------------------------------
     Cópias automáticas (snapshots) no próprio navegador
     ------------------------------------------------------------------------ */
  function listSnapshots() {
    try {
      const raw = localStorage.getItem(SNAPSHOTS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((s) => s && typeof s.data === "string") : [];
    } catch (err) {
      return [];
    }
  }

  function summarizeState(state) {
    const profiles = state && Array.isArray(state.profiles) ? state.profiles : [];
    return {
      profiles: profiles.length,
      registros: profiles.reduce((acc, p) => acc + (p.registros ? p.registros.length : 0), 0),
      aulas: profiles.reduce((acc, p) => acc + (p.aulas ? p.aulas.length : 0), 0),
      horas: AppUtils.roundHours(
        profiles.reduce((acc, p) => acc + (p.registros || []).reduce((a, r) => a + (Number(r.hours) || 0), 0), 0)
      ),
    };
  }

  /**
   * Guarda uma cópia do estado atual antes de uma operação destrutiva.
   * Mantém as MAX_SNAPSHOTS mais recentes.
   */
  function createSnapshot(state, reason) {
    if (!hasMeaningfulData(state)) return null;
    const snap = {
      id: AppUtils.generateId("snap"),
      at: Date.now(),
      reason: reason || "Cópia manual",
      summary: summarizeState(state),
      data: JSON.stringify(state),
    };
    let list = [snap, ...listSnapshots()].slice(0, MAX_SNAPSHOTS);
    // Se faltar espaço, descarta as mais antigas até caber
    while (list.length > 0) {
      try {
        localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(list));
        return snap;
      } catch (err) {
        list = list.slice(0, -1);
      }
    }
    return null;
  }

  function getSnapshotState(snapId) {
    const snap = listSnapshots().find((s) => s.id === snapId);
    if (!snap) throw new Error("Cópia não encontrada.");
    return sanitizeState(JSON.parse(snap.data));
  }

  function maybeDailySnapshot(state) {
    const last = listSnapshots()[0];
    const dayMs = 20 * 60 * 60 * 1000;
    if (!last || Date.now() - last.at > dayMs) {
      createSnapshot(state, "Cópia diária automática");
    }
  }

  /* ------------------------------------------------------------------------
     Exclusões (tombstones) para a sincronização não "ressuscitar" itens
     ------------------------------------------------------------------------ */
  function markDeleted(state, ids) {
    if (!state.deletedIds) state.deletedIds = {};
    const now = Date.now();
    for (const id of [].concat(ids)) {
      if (id) state.deletedIds[id] = now;
    }
  }

  function pruneTombstones(state) {
    const entries = Object.entries(state.deletedIds || {});
    if (entries.length <= MAX_TOMBSTONES) return;
    entries.sort((a, b) => b[1] - a[1]);
    state.deletedIds = Object.fromEntries(entries.slice(0, MAX_TOMBSTONES));
  }

  /* ------------------------------------------------------------------------
     Junção de dois estados (aparelho x nuvem)
     ------------------------------------------------------------------------ */
  function itemTime(item) {
    return Math.max(Number(item.updatedAt) || 0, Number(item.createdAt) || 0);
  }

  /**
   * Une duas listas por id. Itens excluídos em qualquer lado são removidos.
   * Quando o item existe nos dois lados, vence o de alteração mais recente
   * (empate: o lado "primary", que é o estado salvo mais recentemente).
   * A ordem segue a lista primary; itens só do outro lado vão para o fim.
   */
  function mergeById(primaryList, secondaryList, deleted) {
    const secondaryById = new Map((secondaryList || []).map((it) => [it.id, it]));
    const result = [];
    const seen = new Set();
    for (const it of primaryList || []) {
      if (deleted[it.id]) continue;
      const other = secondaryById.get(it.id);
      result.push(other && itemTime(other) > itemTime(it) ? other : it);
      seen.add(it.id);
    }
    for (const it of secondaryList || []) {
      if (seen.has(it.id) || deleted[it.id]) continue;
      result.push(it);
    }
    return result;
  }

  function mergeStates(localState, remoteState) {
    const local = sanitizeState(JSON.parse(JSON.stringify(localState)));
    const remote = sanitizeState(JSON.parse(JSON.stringify(remoteState)));
    const localIsNewer = (local.updatedAt || 0) >= (remote.updatedAt || 0);
    const primary = localIsNewer ? local : remote;
    const secondary = localIsNewer ? remote : local;

    const deleted = { ...secondary.deletedIds, ...primary.deletedIds };

    const secondaryProfiles = new Map(secondary.profiles.map((p) => [p.id, p]));
    const profiles = [];
    const seen = new Set();

    for (const p of primary.profiles) {
      if (deleted[p.id]) continue;
      seen.add(p.id);
      const other = secondaryProfiles.get(p.id);
      if (!other) {
        profiles.push(p);
        continue;
      }
      const merged = {
        ...p,
        subjects: mergeById(p.subjects, other.subjects, deleted),
        registros: mergeById(p.registros, other.registros, deleted),
        aulas: mergeById(p.aulas, other.aulas, deleted).sort((a, b) => a.order - b.order),
      };
      // Volta mais adiantada vence, com o histórico correspondente
      if (other.voltaAtual > p.voltaAtual) {
        merged.voltaAtual = other.voltaAtual;
        merged.lapStartDate = other.lapStartDate;
        merged.voltasHistorico = other.voltasHistorico;
      }
      for (const lap of merged.voltasHistorico) {
        recalculateArchivedLap(merged, lap.volta);
      }
      profiles.push(merged);
    }
    for (const p of secondary.profiles) {
      if (!seen.has(p.id) && !deleted[p.id]) profiles.push(p);
    }

    if (profiles.length === 0) {
      return primary;
    }

    const activeProfileId = profiles.some((p) => p.id === local.activeProfileId)
      ? local.activeProfileId
      : profiles[0].id;

    return {
      ...primary,
      // Tema, perfil ativo e cronômetro são preferências deste aparelho
      theme: local.theme,
      activeProfileId,
      timer: local.timer,
      deletedIds: deleted,
      profiles,
      updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
    };
  }

  /**
   * Assinatura do conteúdo sincronizável (ignora carimbos de tempo e preferências locais).
   */
  function contentSignature(state) {
    return JSON.stringify({ profiles: state.profiles, deletedIds: state.deletedIds || {} });
  }

  function hasMeaningfulData(state) {
    if (!state || !Array.isArray(state.profiles)) return false;
    if (state.profiles.length > 1) return true;
    return state.profiles.some(
      (p) =>
        p.voltaAtual > 1 ||
        (p.registros && p.registros.length > 0) ||
        (p.aulas && p.aulas.length > 0) ||
        (p.voltasHistorico && p.voltasHistorico.length > 0)
    );
  }

  function getActiveProfile(state) {
    return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  }

  /**
   * Calcula as horas estudadas por matéria na volta atual do perfil.
   */
  function getCurrentLapHoursBySubject(profile) {
    const totals = {};
    for (const s of profile.subjects) {
      totals[s.id] = 0;
    }
    for (const reg of profile.registros) {
      if (reg.volta === profile.voltaAtual) {
        totals[reg.subjectId] = AppUtils.roundHours((totals[reg.subjectId] || 0) + reg.hours);
      }
    }
    return totals;
  }

  /**
   * Retorna a próxima aula não concluída para uma matéria (casamento por nome normalizado).
   */
  /**
   * Chave estável de uma aula (usada para preservar o progresso ao reimportar o CSV).
   */
  function lessonKey(a) {
    return [a.materia, a.materiaCurso || "", a.aula, a.topico || ""].map(AppUtils.normalizeText).join("::");
  }

  /**
   * Descobre a qual volta pertence uma data: volta atual se for a partir do início dela;
   * senão, a volta arquivada cujo período contém a data.
   */
  function getLapForDate(profile, date) {
    if (!date || !profile.lapStartDate || date >= profile.lapStartDate) {
      return profile.voltaAtual;
    }
    const laps = [...profile.voltasHistorico].sort((a, b) => b.volta - a.volta);
    for (const lap of laps) {
      if (lap.inicio && date >= lap.inicio) return lap.volta;
    }
    return laps.length > 0 ? laps[laps.length - 1].volta : profile.voltaAtual;
  }

  function getNextLessonForSubject(profile, subjectName) {
    if (!profile || !Array.isArray(profile.aulas) || profile.aulas.length === 0) {
      return null;
    }
    const target = AppUtils.normalizeText(subjectName);
    const matching = profile.aulas
      .filter((a) => AppUtils.normalizeText(a.materia) === target)
      .sort((a, b) => a.order - b.order);

    if (matching.length === 0) return null;
    const pending = matching.find((a) => !a.concluida);
    if (!pending) {
      return { allDone: true, total: matching.length };
    }
    return { allDone: false, lesson: pending, total: matching.length };
  }

  /**
   * Inicia uma nova volta: arquiva o resumo da volta atual no histórico e avança o contador.
   */
  function startNewLap(state) {
    const profile = getActiveProfile(state);
    const hoursMap = getCurrentLapHoursBySubject(profile);
    const today = AppUtils.getTodayLocalISO();

    const materiasSnapshot = profile.subjects.map((s) => ({
      id: s.id,
      name: s.name,
      targetHours: s.targetHours,
      doneHours: hoursMap[s.id] || 0,
    }));

    const totalHoras = AppUtils.roundHours(
      materiasSnapshot.reduce((acc, item) => acc + item.doneHours, 0)
    );
    const metaTotal = AppUtils.roundHours(
      materiasSnapshot.reduce((acc, item) => acc + item.targetHours, 0)
    );

    profile.voltasHistorico.unshift({
      volta: profile.voltaAtual,
      inicio: profile.lapStartDate || today,
      fim: today,
      totalHoras,
      metaTotal,
      materias: materiasSnapshot,
    });

    profile.voltaAtual += 1;
    profile.lapStartDate = today;
    saveState(state);
  }

  /**
   * Recalcula os totais de uma volta já arquivada caso o usuário edite/apague
   * um registro antigo pertencente àquela volta.
   */
  function recalculateArchivedLap(profile, voltaNum) {
    const entry = profile.voltasHistorico.find((v) => v.volta === voltaNum);
    if (!entry) return;

    const bySubject = {};
    for (const reg of profile.registros) {
      if (reg.volta === voltaNum) {
        bySubject[reg.subjectId] = AppUtils.roundHours((bySubject[reg.subjectId] || 0) + reg.hours);
      }
    }

    entry.materias = entry.materias.map((m) => ({
      ...m,
      doneHours: bySubject[m.id] || 0,
    }));
    entry.totalHoras = AppUtils.roundHours(
      profile.registros
        .filter((r) => r.volta === voltaNum)
        .reduce((acc, r) => acc + r.hours, 0)
    );
  }

  window.AppStorage = {
    STORAGE_KEY,
    DEFAULT_SUBJECTS,
    createDefaultState,
    getLastLoadInfo,
    listSnapshots,
    createSnapshot,
    getSnapshotState,
    summarizeState,
    markDeleted,
    mergeStates,
    contentSignature,
    lessonKey,
    getLapForDate,
    sanitizeState,
    loadState,
    saveState,
    hasMeaningfulData,
    getActiveProfile,
    getCurrentLapHoursBySubject,
    getNextLessonForSubject,
    startNewLap,
    recalculateArchivedLap,
  };
})();
