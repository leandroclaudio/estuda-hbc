/**
 * Camada de dados e persistência no localStorage.
 * Mantém perfis de ciclo, matérias, registros diários, histórico de voltas,
 * aulas e preferências (tema e estado do cronômetro).
 */
(function () {
  "use strict";

  const STORAGE_KEY = "concurso_ciclo_app_v1";

  /**
   * Cria estado inicial padrão para novos usuários.
   */
  function createDefaultState() {
    const today = AppUtils.getTodayLocalISO();
    const defaultProfileId = "prof_base";

    return {
      version: 1,
      updatedAt: 0,
      theme: getPreferredTheme(),
      activeProfileId: defaultProfileId,
      profiles: [
        {
          id: defaultProfileId,
          name: "Base Comum",
          voltaAtual: 1,
          lapStartDate: today,
          subjects: [
            { id: "sub_port", name: "Língua Portuguesa", targetHours: 3 },
            { id: "sub_const", name: "Direito Constitucional", targetHours: 2 },
            { id: "sub_adm", name: "Direito Administrativo", targetHours: 2 },
            { id: "sub_rlm", name: "Raciocínio Lógico", targetHours: 1.5 },
          ],
          registros: [],
          voltasHistorico: [],
          aulas: [],
        },
      ],
      timer: {
        running: false,
        startedAt: null,
        accumulatedMs: 0,
        subjectId: "sub_port",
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
              concluida: Boolean(a.concluida),
              order: typeof a.order === "number" ? a.order : aIdx,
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

    return {
      version: 1,
      updatedAt: Number(raw.updatedAt) || 0,
      theme,
      activeProfileId,
      profiles,
      timer,
    };
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        const fresh = createDefaultState();
        saveState(fresh, { touch: false });
        return fresh;
      }
      return sanitizeState(JSON.parse(saved));
    } catch (err) {
      console.warn("Erro ao carregar localStorage; restaurando padrão.", err);
      const fresh = createDefaultState();
      saveState(fresh, { touch: false });
      return fresh;
    }
  }

  function saveState(state, options) {
    const touch = !options || options.touch !== false;
    if (touch) {
      state.updatedAt = Date.now();
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
    createDefaultState,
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
