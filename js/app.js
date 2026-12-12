/**
 * Controlador principal da aplicação:
 * - Ciclo de Estudos & Registro Diário (com cronômetro)
 * - Aulas (importação CSV, marcação de estudada, próxima aula automática)
 * - Resumo (KPIs, gráficos SVG por matéria e por semana, sequência de dias e histórico de voltas)
 * - Perfis de ciclo independentes sem perda de histórico
 */
(function () {
  "use strict";

  let state = AppStorage.loadState();
  let timerApi = null;
  let currentModalSubmitHandler = null;
  let activeTab = "ciclo";
  let subjectChartMode = "lap"; // "lap" | "all"
  let lessonsFilterSubject = "__all__";
  let lessonsFilterTag = "__all__";
  let lessonsHideDone = false;
  let cycleEditing = false;
  let cloudStatus = { configured: false, user: null, syncState: "unconfigured", message: "" };

  // Referências de DOM
  const els = {
    profileSelect: document.getElementById("profile-select"),
    btnManageProfiles: document.getElementById("btn-manage-profiles"),
    btnMenu: document.getElementById("btn-menu"),
    menuSheet: document.getElementById("menu-sheet"),
    menuCloudSub: document.getElementById("menu-cloud-sub"),
    btnRestoreSnapshots: document.getElementById("btn-restore-snapshots"),
    btnExportLogsCsv: document.getElementById("btn-export-logs-csv"),
    cloudStatusBadge: document.getElementById("cloud-status-badge"),
    btnCloudAuth: document.getElementById("btn-cloud-auth"),
    btnTheme: document.getElementById("btn-toggle-theme"),
    btnExportJson: document.getElementById("btn-export-json"),
    inputImportJson: document.getElementById("input-import-json"),
    navTabs: document.querySelectorAll(".nav-tab"),
    tabPanels: document.querySelectorAll(".tab-panel"),

    // Ciclo e Diário
    btnNewLap: document.getElementById("btn-new-lap"),
    btnEditCycle: document.getElementById("btn-edit-cycle"),
    cycleCard: document.getElementById("cycle-card"),
    heroNext: document.getElementById("hero-next"),
    cycleMetaSummary: document.getElementById("cycle-meta-summary"),
    overallProgressText: document.getElementById("overall-progress-text"),
    overallProgressPct: document.getElementById("overall-progress-pct"),
    overallProgressBar: document.getElementById("overall-progress-bar"),
    cycleList: document.getElementById("cycle-list"),
    formAddSubject: document.getElementById("form-add-subject"),
    newSubjectName: document.getElementById("new-subject-name"),
    newSubjectHours: document.getElementById("new-subject-hours"),
    formAddLog: document.getElementById("form-add-log"),
    logDate: document.getElementById("log-date"),
    logHours: document.getElementById("log-hours"),
    logSubject: document.getElementById("log-subject"),
    logNote: document.getElementById("log-note"),
    timerSubject: document.getElementById("timer-subject"),
    recentLogsList: document.getElementById("recent-logs-list"),
    logsCountBadge: document.getElementById("logs-count-badge"),

    // Aulas (CSV)
    btnDownloadSampleCsv: document.getElementById("btn-download-sample-csv"),
    inputImportCsv: document.getElementById("input-import-csv"),
    btnClearLessons: document.getElementById("btn-clear-lessons"),
    btnExportLessonsCsv: document.getElementById("btn-export-lessons-csv"),
    lessonsSummary: document.getElementById("lessons-summary"),
    lessonsFilterTag: document.getElementById("lessons-filter-tag"),
    lessonsHideDone: document.getElementById("lessons-hide-done"),
    lessonsFilterSubject: document.getElementById("lessons-filter-subject"),
    lessonsSyncBanner: document.getElementById("lessons-sync-banner"),
    lessonsSyncText: document.getElementById("lessons-sync-text"),
    btnSyncMissingSubjects: document.getElementById("btn-sync-missing-subjects"),
    formAddLesson: document.getElementById("form-add-lesson"),
    lessonMateria: document.getElementById("lesson-materia"),
    lessonTitle: document.getElementById("lesson-title"),
    lessonTopic: document.getElementById("lesson-topic"),
    lessonSubjectsDatalist: document.getElementById("lesson-subjects-datalist"),
    lessonsContainer: document.getElementById("lessons-container"),

    // Resumo
    kpiLapTotal: document.getElementById("kpi-lap-total"),
    kpiLapSub: document.getElementById("kpi-lap-sub"),
    kpiStreak: document.getElementById("kpi-streak"),
    kpiBestStreak: document.getElementById("kpi-best-streak"),
    kpiProfileTotal: document.getElementById("kpi-profile-total"),
    kpiDaysCount: document.getElementById("kpi-days-count"),
    kpiLapsCompleted: document.getElementById("kpi-laps-completed"),
    kpiProfileName: document.getElementById("kpi-profile-name"),
    btnChartLap: document.getElementById("btn-chart-lap"),
    btnChartAll: document.getElementById("btn-chart-all"),
    chartSubjects: document.getElementById("chart-subjects"),
    chartWeeks: document.getElementById("chart-weeks"),
    historyCountBadge: document.getElementById("history-count-badge"),
    lapHistoryList: document.getElementById("lap-history-list"),

    // Modal & Toasts
    modal: document.getElementById("app-modal"),
    modalTitle: document.getElementById("modal-title"),
    modalBody: document.getElementById("modal-body"),
    modalFooter: document.getElementById("modal-footer"),
    modalForm: document.getElementById("modal-form"),
    btnModalClose: document.getElementById("btn-modal-close"),
    btnModalCancel: document.getElementById("btn-modal-cancel"),
    toastContainer: document.getElementById("toast-container"),
  };

  function persist() {
    const ok = AppStorage.saveState(state);
    if (!ok) {
      showToast("O navegador recusou salvar os dados (espaço cheio?). Exporte um backup JSON agora.", "error");
    }
    if (window.AppCloud) {
      window.AppCloud.schedulePush();
    }
  }

  function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}" /></svg>`;
  }

  function downloadText(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function formatDateTimeBR(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function describeSummary(sum) {
    return `${sum.profiles} perfil(is), ${sum.registros} registro(s), ${AppUtils.formatHours(sum.horas)} e ${sum.aulas} aula(s)`;
  }

  /**
   * Substitui todo o estado (importação ou restauração), guardando antes uma cópia.
   */
  function replaceWholeState(newState, reason) {
    AppStorage.createSnapshot(state, reason);
    state = newState;
    AppStorage.saveState(state);
    if (window.AppCloud) {
      window.AppCloud.pushStateNow(state);
    }
    if (timerApi) timerApi.syncInterval();
    renderAll();
  }

  function showToast(message, type) {
    const toast = document.createElement("div");
    toast.className = "toast" + (type ? ` toast-${type}` : "");
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, type === "error" ? 6500 : 3200);
  }

  /* ========================================================================
     Tema Claro / Escuro e Navegação
     ======================================================================== */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    els.btnTheme.innerHTML = icon(state.theme === "dark" ? "sun" : "moon");
    els.btnTheme.title = state.theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro";
  }

  function switchTab(tabName) {
    activeTab = tabName;
    els.navTabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    els.tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
    if (tabName === "resumo") {
      renderSummary(AppStorage.getActiveProfile(state));
    } else if (tabName === "aulas") {
      renderLessons(AppStorage.getActiveProfile(state));
    }
  }

  /* ========================================================================
     Modal Genérico
     ======================================================================== */
  function openModal({ title, bodyHtml, saveLabel = "Salvar", hideFooter = false, onSubmit }) {
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = bodyHtml;
    els.modalFooter.classList.toggle("hidden", hideFooter);
    const saveBtn = document.getElementById("btn-modal-save");
    saveBtn.textContent = saveLabel;
    currentModalSubmitHandler = onSubmit || null;
    if (typeof els.modal.showModal === "function") {
      els.modal.showModal();
    } else {
      els.modal.setAttribute("open", "true");
    }
  }

  function closeModal() {
    currentModalSubmitHandler = null;
    if (typeof els.modal.close === "function" && els.modal.open) {
      els.modal.close();
    } else {
      els.modal.removeAttribute("open");
    }
  }

  /* ========================================================================
     Perfis de Ciclo
     ======================================================================== */
  function renderProfileSelect() {
    els.profileSelect.innerHTML = state.profiles
      .map(
        (p) =>
          `<option value="${AppUtils.escapeHtml(p.id)}" ${p.id === state.activeProfileId ? "selected" : ""}>${AppUtils.escapeHtml(p.name)}</option>`
      )
      .join("");
  }

  function switchProfile(newProfileId) {
    if (newProfileId === state.activeProfileId) return;
    const target = state.profiles.find((p) => p.id === newProfileId);
    if (!target) return;

    // Se o cronômetro estiver rodando ou com tempo acumulado, pausa para não misturar perfis
    if (state.timer.running) {
      state.timer.accumulatedMs = AppTimer.getElapsedMs(state.timer);
      state.timer.running = false;
      state.timer.startedAt = null;
      if (timerApi) timerApi.syncInterval();
      showToast("Cronômetro pausado ao trocar de perfil.", "");
    }

    state.activeProfileId = target.id;
    state.timer.subjectId = target.subjects[0] ? target.subjects[0].id : "";
    lessonsFilterSubject = "__all__";
    persist();
    renderAll();
    showToast(`Perfil alterado para "${target.name}".`, "success");
  }

  function openProfilesModal() {
    const renderProfileModalBody = () => {
      const listHtml = state.profiles
        .map((p) => {
          const isCurrent = p.id === state.activeProfileId;
          const totalH = AppUtils.roundHours(p.registros.reduce((acc, r) => acc + r.hours, 0));
          return `
            <div class="profile-manage-row">
              <div class="profile-manage-info">
                <div class="profile-manage-name">
                  ${AppUtils.escapeHtml(p.name)} ${isCurrent ? `<span class="badge badge-success">Ativo</span>` : ""}
                </div>
                <div class="profile-manage-meta">
                  Volta #${p.voltaAtual} • ${p.subjects.length} matérias • ${AppUtils.formatHours(totalH)} estudadas
                </div>
              </div>
              <div class="profile-manage-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-prof-action="rename" data-id="${AppUtils.escapeHtml(p.id)}">Renomear</button>
                ${
                  state.profiles.length > 1
                    ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-prof-action="delete" data-id="${AppUtils.escapeHtml(p.id)}">Excluir</button>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="profile-manage-list">${listHtml}</div>
        <div class="inline-form" style="margin-top: 8px;">
          <div class="form-field grow">
            <label for="new-profile-name">Novo perfil de ciclo</label>
            <input id="new-profile-name" type="text" placeholder="Ex.: Pós-Edital" maxlength="60" />
          </div>
          <div class="form-field" style="width: 100%;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="new-profile-copy" type="checkbox" style="width:16px;height:16px;min-height:auto;" />
              <span>Copiar matérias e aulas do perfil atual</span>
            </label>
          </div>
          <button id="btn-create-profile" type="button" class="btn btn-primary btn-block">Criar perfil</button>
        </div>
      `;
    };

    openModal({
      title: "Gerenciar perfis de ciclo",
      bodyHtml: renderProfileModalBody(),
      hideFooter: true,
    });

    // Delegação dentro do corpo do modal de perfis
    els.modalBody.onclick = (e) => {
      const btnCreate = e.target.closest("#btn-create-profile");
      if (btnCreate) {
        const nameInput = document.getElementById("new-profile-name");
        const copyCheck = document.getElementById("new-profile-copy");
        const name = nameInput.value.trim();
        if (!name) {
          showToast("Digite um nome para o novo perfil.", "error");
          return;
        }
        const current = AppStorage.getActiveProfile(state);
        const copyFromCurrent = Boolean(copyCheck && copyCheck.checked);
        const newProfile = {
          id: AppUtils.generateId("prof"),
          name,
          voltaAtual: 1,
          lapStartDate: AppUtils.getTodayLocalISO(),
          subjects: copyFromCurrent
            ? current.subjects.map((s) => ({
                id: AppUtils.generateId("sub"),
                name: s.name,
                targetHours: s.targetHours,
              }))
            : [],
          registros: [],
          voltasHistorico: [],
          aulas: copyFromCurrent
            ? current.aulas.map((a, idx) => ({
                id: AppUtils.generateId("aula"),
                materia: a.materia,
                aula: a.aula,
                topico: a.topico,
                materiaCurso: a.materiaCurso || "",
                tags: [...(a.tags || [])],
                concluida: false,
                order: idx,
              }))
            : [],
        };

        state.profiles.push(newProfile);
        state.activeProfileId = newProfile.id;
        state.timer.subjectId = newProfile.subjects[0] ? newProfile.subjects[0].id : "";
        persist();
        renderAll();
        els.modalBody.innerHTML = renderProfileModalBody();
        showToast(`Perfil "${name}" criado e ativado!`, "success");
        return;
      }

      const actionBtn = e.target.closest("button[data-prof-action]");
      if (!actionBtn) return;
      const action = actionBtn.dataset.profAction;
      const pid = actionBtn.dataset.id;
      const targetIdx = state.profiles.findIndex((p) => p.id === pid);
      if (targetIdx === -1) return;

      if (action === "rename") {
        const target = state.profiles[targetIdx];
        els.modalBody.onclick = null;
        openModal({
          title: "Renomear perfil",
          bodyHtml: `
            <div class="form-field">
              <label for="rename-profile-input">Nome do perfil</label>
              <input id="rename-profile-input" type="text" value="${AppUtils.escapeHtml(target.name)}" required maxlength="60" />
            </div>
          `,
          onSubmit: () => {
            const newName = document.getElementById("rename-profile-input").value.trim();
            if (!newName) {
              showToast("Informe um nome válido.", "error");
              return false;
            }
            target.name = newName;
            persist();
            renderAll();
            showToast("Perfil renomeado.", "success");
            return true;
          },
        });
      } else if (action === "delete") {
        if (state.profiles.length <= 1) return;
        const removed = state.profiles[targetIdx];
        AppStorage.createSnapshot(state, `Antes de excluir o perfil "${removed.name}"`);
        state.profiles.splice(targetIdx, 1);
        AppStorage.markDeleted(state, removed.id);
        if (state.activeProfileId === removed.id) {
          state.activeProfileId = state.profiles[0].id;
          state.timer.subjectId = state.profiles[0].subjects[0] ? state.profiles[0].subjects[0].id : "";
        }
        persist();
        renderAll();
        els.modalBody.innerHTML = renderProfileModalBody();
        showToast(`Perfil "${removed.name}" excluído. Há uma cópia em Opções > Cópias automáticas.`, "success");
      }
    };
  }

  /* ========================================================================
     Renderização do Ciclo e Diário
     ======================================================================== */
  function renderSubjectSelects(profile) {
    const optionsHtml = profile.subjects
      .map((s) => `<option value="${AppUtils.escapeHtml(s.id)}">${AppUtils.escapeHtml(s.name)}</option>`)
      .join("");

    const prevLogVal = els.logSubject.value;
    const prevTimerVal = state.timer.subjectId || els.timerSubject.value;

    els.logSubject.innerHTML = optionsHtml || `<option value="">Adicione uma matéria no ciclo</option>`;
    els.timerSubject.innerHTML = optionsHtml || `<option value="">Adicione uma matéria</option>`;

    if (profile.subjects.some((s) => s.id === prevLogVal)) {
      els.logSubject.value = prevLogVal;
    }
    if (profile.subjects.some((s) => s.id === prevTimerVal)) {
      els.timerSubject.value = prevTimerVal;
    } else if (profile.subjects.length > 0) {
      state.timer.subjectId = profile.subjects[0].id;
      els.timerSubject.value = profile.subjects[0].id;
    } else {
      state.timer.subjectId = "";
    }

    // Datalist para formulário manual de aulas
    const uniqueNames = new Set(profile.subjects.map((s) => s.name));
    for (const a of profile.aulas) {
      uniqueNames.add(a.materia);
    }
    els.lessonSubjectsDatalist.innerHTML = Array.from(uniqueNames)
      .map((name) => `<option value="${AppUtils.escapeHtml(name)}"></option>`)
      .join("");
  }

  function renderCycle(profile) {
    const hoursMap = AppStorage.getCurrentLapHoursBySubject(profile);
    let totalDone = 0;
    let totalTarget = 0;

    for (const s of profile.subjects) {
      totalDone += hoursMap[s.id] || 0;
      totalTarget += s.targetHours;
    }
    totalDone = AppUtils.roundHours(totalDone);
    totalTarget = AppUtils.roundHours(totalTarget);

    const overallPct = totalTarget > 0 ? Math.min(100, Math.round((totalDone / totalTarget) * 100)) : 0;
    const completedCount = profile.subjects.filter((s) => (hoursMap[s.id] || 0) >= s.targetHours).length;

    els.cycleMetaSummary.textContent = `${profile.name} · Volta ${profile.voltaAtual} · desde ${AppUtils.formatDateBR(profile.lapStartDate)}`;
    els.overallProgressText.textContent = `${AppUtils.formatHours(totalDone)} de ${AppUtils.formatHours(totalTarget)}`;
    els.overallProgressPct.textContent = `${overallPct}%`;
    els.overallProgressBar.style.width = `${overallPct}%`;
    els.overallProgressBar.classList.toggle("is-done", totalTarget > 0 && totalDone >= totalTarget);
    els.cycleCard.classList.toggle("is-editing", cycleEditing);
    els.btnEditCycle.textContent = cycleEditing ? "Concluir" : "Editar";
    els.btnEditCycle.setAttribute("aria-pressed", String(cycleEditing));

    // Próxima matéria: a primeira, na ordem do ciclo, que ainda não bateu a meta
    const nextSubject = profile.subjects.find((s) => (hoursMap[s.id] || 0) < s.targetHours);
    if (profile.subjects.length === 0) {
      els.heroNext.innerHTML = "";
    } else if (!nextSubject) {
      els.heroNext.innerHTML = `<span class="hero-next-label">Volta completa</span><span>Todas as metas batidas. Feche a volta para começar a próxima.</span>`;
    } else {
      const remaining = AppUtils.roundHours(nextSubject.targetHours - (hoursMap[nextSubject.id] || 0));
      const nl = AppStorage.getNextLessonForSubject(profile, nextSubject.name);
      const lessonTxt =
        nl && !nl.allDone
          ? `<span class="hero-next-lesson">${AppUtils.escapeHtml(nl.lesson.aula)}${nl.lesson.topico ? ": " + AppUtils.escapeHtml(nl.lesson.topico) : ""}</span>`
          : "";
      els.heroNext.innerHTML = `
        <span class="hero-next-label">Agora</span>
        <button type="button" class="hero-next-subject" data-pick-subject="${AppUtils.escapeHtml(nextSubject.id)}">
          <strong>${AppUtils.escapeHtml(nextSubject.name)}</strong>
          <span class="muted">faltam ${AppUtils.formatHours(remaining)}</span>
        </button>
        ${lessonTxt}
      `;
    }

    if (profile.subjects.length === 0) {
      els.cycleList.innerHTML = `<div class="empty-state">Nenhuma matéria neste ciclo. Toque em Editar para adicionar.</div>`;
      return;
    }

    els.cycleList.innerHTML = profile.subjects
      .map((s, idx) => {
        const done = hoursMap[s.id] || 0;
        const pct = s.targetHours > 0 ? Math.min(100, Math.round((done / s.targetHours) * 100)) : 0;
        const isCompleted = done >= s.targetHours;
        const isNext = nextSubject && nextSubject.id === s.id;
        const nextLesson = AppStorage.getNextLessonForSubject(profile, s.name);

        let nextLessonHtml = "";
        if (nextLesson) {
          if (nextLesson.allDone) {
            nextLessonHtml = `Todas as ${nextLesson.total} aulas estudadas`;
          } else {
            const topicoTxt = nextLesson.lesson.topico ? `: ${AppUtils.escapeHtml(nextLesson.lesson.topico)}` : "";
            nextLessonHtml = `<strong>${AppUtils.escapeHtml(nextLesson.lesson.aula)}</strong>${topicoTxt}`;
          }
        }
        const sid = AppUtils.escapeHtml(s.id);

        return `
          <article class="subject-row ${isCompleted ? "completed" : ""} ${isNext ? "is-next" : ""}" data-subject-id="${sid}">
            <button type="button" class="subject-main" data-action="pick" data-id="${sid}" title="Registrar estudo desta matéria">
              <span class="subject-order">${isCompleted ? icon("check") : idx + 1}</span>
              <span class="subject-body">
                <span class="subject-line">
                  <span class="subject-title">${AppUtils.escapeHtml(s.name)}</span>
                  <span class="subject-hours">${AppUtils.formatHours(done)} / ${AppUtils.formatHours(s.targetHours)}</span>
                </span>
                <span class="progress-track"><span class="progress-fill" style="width: ${pct}%"></span></span>
                ${nextLessonHtml ? `<span class="subject-next">${nextLessonHtml}</span>` : ""}
              </span>
            </button>
            <div class="subject-actions edit-only">
              <button type="button" class="icon-btn sm" data-action="move-up" data-id="${sid}" ${idx === 0 ? "disabled" : ""} aria-label="Subir">${icon("up")}</button>
              <button type="button" class="icon-btn sm" data-action="move-down" data-id="${sid}" ${idx === profile.subjects.length - 1 ? "disabled" : ""} aria-label="Descer">${icon("down")}</button>
              <button type="button" class="icon-btn sm" data-action="edit-subject" data-id="${sid}" aria-label="Editar">${icon("edit")}</button>
              <button type="button" class="icon-btn sm danger" data-action="delete-subject" data-id="${sid}" aria-label="Remover">${icon("trash")}</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderRecentLogs(profile) {
    const sorted = [...profile.registros].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    els.logsCountBadge.textContent = String(sorted.length);

    if (sorted.length === 0) {
      els.recentLogsList.innerHTML = `<div class="empty-state">Nenhum estudo registrado ainda.</div>`;
      return;
    }

    const subjectNameById = {};
    for (const s of profile.subjects) {
      subjectNameById[s.id] = s.name;
    }

    els.recentLogsList.innerHTML = sorted
      .slice(0, 30)
      .map((reg) => {
        const subjectLabel = subjectNameById[reg.subjectId] || reg.subjectName || "Matéria removida";
        const [, m, d] = reg.date.split("-");
        const lapTxt = reg.volta !== profile.voltaAtual ? ` · volta ${reg.volta}` : "";
        const rid = AppUtils.escapeHtml(reg.id);
        return `
          <div class="log-item" data-log-id="${rid}">
            <div class="log-date"><strong>${d}</strong><span>${m}</span></div>
            <div class="log-item-main">
              <div class="log-item-title">${AppUtils.escapeHtml(subjectLabel)}</div>
              ${reg.note || lapTxt ? `<div class="log-item-meta">${AppUtils.escapeHtml(reg.note || "")}${lapTxt}</div>` : ""}
            </div>
            <span class="log-hours">${AppUtils.formatHours(reg.hours)}</span>
            <div class="log-item-actions">
              <button type="button" class="icon-btn sm" data-action="edit-log" data-id="${rid}" aria-label="Editar registro">${icon("edit")}</button>
              <button type="button" class="icon-btn sm danger" data-action="delete-log" data-id="${rid}" aria-label="Apagar registro">${icon("trash")}</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  /* ========================================================================
     Renderização de Aulas (CSV)
     ======================================================================== */
  function getMissingSubjectsFromLessons(profile) {
    const existingNorm = new Set(profile.subjects.map((s) => AppUtils.normalizeText(s.name)));
    const missingMap = new Map();
    for (const a of profile.aulas) {
      const norm = AppUtils.normalizeText(a.materia);
      if (norm && !existingNorm.has(norm) && !missingMap.has(norm)) {
        missingMap.set(norm, a.materia.trim());
      }
    }
    return Array.from(missingMap.values());
  }

  function renderLessons(profile) {
    const sortedAulas = [...profile.aulas].sort((x, y) => x.order - y.order);
    const groups = new Map();
    const tagSet = new Set();
    for (const a of sortedAulas) {
      const norm = AppUtils.normalizeText(a.materia);
      if (!groups.has(norm)) {
        groups.set(norm, { label: a.materia, items: [] });
      }
      groups.get(norm).items.push(a);
      for (const t of a.tags || []) tagSet.add(t);
    }

    const totalDone = profile.aulas.filter((a) => a.concluida).length;
    els.lessonsSummary.textContent =
      profile.aulas.length > 0
        ? `${totalDone} de ${profile.aulas.length} aulas estudadas (${Math.round((totalDone / profile.aulas.length) * 100)}%).`
        : "Importe o CSV do curso para acompanhar a próxima aula de cada matéria.";

    // Filtro por matéria
    const groupEntries = Array.from(groups.entries());
    els.lessonsFilterSubject.innerHTML = [
      `<option value="__all__">Todas (${profile.aulas.length})</option>`,
      ...groupEntries.map(
        ([normKey, g]) =>
          `<option value="${AppUtils.escapeHtml(normKey)}">${AppUtils.escapeHtml(g.label)} (${g.items.filter((i) => i.concluida).length}/${g.items.length})</option>`
      ),
    ].join("");
    if (lessonsFilterSubject !== "__all__" && groups.has(lessonsFilterSubject)) {
      els.lessonsFilterSubject.value = lessonsFilterSubject;
    } else {
      lessonsFilterSubject = "__all__";
      els.lessonsFilterSubject.value = "__all__";
    }

    // Filtro por "serve para"
    const tags = Array.from(tagSet).sort((a, b) => a.localeCompare(b, "pt-BR"));
    els.lessonsFilterTag.innerHTML = [
      `<option value="__all__">Todos</option>`,
      ...tags.map((t) => `<option value="${AppUtils.escapeHtml(t)}">${AppUtils.escapeHtml(t)}</option>`),
    ].join("");
    els.lessonsFilterTag.disabled = tags.length === 0;
    if (lessonsFilterTag !== "__all__" && tagSet.has(lessonsFilterTag)) {
      els.lessonsFilterTag.value = lessonsFilterTag;
    } else {
      lessonsFilterTag = "__all__";
      els.lessonsFilterTag.value = "__all__";
    }
    els.lessonsHideDone.checked = lessonsHideDone;

    // Aviso para matérias das aulas ainda fora do ciclo
    const missingSubjects = getMissingSubjectsFromLessons(profile);
    if (missingSubjects.length > 0) {
      els.lessonsSyncBanner.classList.remove("hidden");
      els.lessonsSyncText.textContent = `${missingSubjects.length} matéria(s) das aulas ainda não está(ão) no ciclo: ${missingSubjects.slice(0, 3).join(", ")}${missingSubjects.length > 3 ? "..." : ""}`;
    } else {
      els.lessonsSyncBanner.classList.add("hidden");
    }

    if (profile.aulas.length === 0) {
      els.lessonsContainer.innerHTML = `<div class="empty-state">Nenhuma aula ainda. Use <strong>Importar CSV</strong> acima.</div>`;
      return;
    }

    const visibleGroups =
      lessonsFilterSubject === "__all__"
        ? groupEntries
        : groupEntries.filter(([normKey]) => normKey === lessonsFilterSubject);

    const html = visibleGroups
      .map(([, group]) => {
        const doneCount = group.items.filter((i) => i.concluida).length;
        const nextItem = group.items.find((i) => !i.concluida);
        const pct = Math.round((doneCount / group.items.length) * 100);

        const items = group.items.filter(
          (i) =>
            (lessonsFilterTag === "__all__" || (i.tags || []).includes(lessonsFilterTag)) &&
            (!lessonsHideDone || !i.concluida)
        );
        if (items.length === 0) return "";

        const rowsHtml = items
          .map((item) => {
            const isNext = nextItem && nextItem.id === item.id;
            const tagsHtml = (item.tags || [])
              .map((t) => `<span class="tag">${AppUtils.escapeHtml(t)}</span>`)
              .join("");
            const cursoHtml = item.materiaCurso ? `<span class="tag tag-muted">${AppUtils.escapeHtml(item.materiaCurso)}</span>` : "";
            return `
              <div class="lesson-item ${item.concluida ? "is-done" : ""} ${isNext ? "is-next" : ""}">
                <label class="lesson-check-label">
                  <input type="checkbox" class="check" data-lesson-toggle="${AppUtils.escapeHtml(item.id)}" ${item.concluida ? "checked" : ""} />
                  <span class="lesson-text">
                    <span class="lesson-name-row">
                      <span class="lesson-name">${AppUtils.escapeHtml(item.aula)}</span>
                      ${isNext ? `<span class="badge badge-next">Próxima</span>` : ""}
                    </span>
                    ${item.topico ? `<span class="lesson-topic">${AppUtils.escapeHtml(item.topico)}</span>` : ""}
                    ${tagsHtml || cursoHtml ? `<span class="lesson-tags">${cursoHtml}${tagsHtml}</span>` : ""}
                  </span>
                </label>
                <button type="button" class="icon-btn sm danger lesson-del" data-lesson-delete="${AppUtils.escapeHtml(item.id)}" aria-label="Remover aula">${icon("close")}</button>
              </div>
            `;
          })
          .join("");

        return `
          <section class="lesson-group">
            <div class="lesson-group-header">
              <h3 class="lesson-group-title">${AppUtils.escapeHtml(group.label)}</h3>
              <span class="lesson-group-count">${doneCount}/${group.items.length}</span>
            </div>
            <div class="progress-track thin"><div class="progress-fill" style="width:${pct}%"></div></div>
            <div class="lesson-group-list">${rowsHtml}</div>
          </section>
        `;
      })
      .join("");

    els.lessonsContainer.innerHTML = html || `<div class="empty-state">Nenhuma aula com esses filtros.</div>`;
  }

  /* ========================================================================
     Renderização do Resumo e Gráficos SVG
     ======================================================================== */
  function renderSummary(profile) {
    const hoursMap = AppStorage.getCurrentLapHoursBySubject(profile);
    const lapDone = AppUtils.roundHours(Object.values(hoursMap).reduce((a, b) => a + b, 0));
    const lapTarget = AppUtils.roundHours(profile.subjects.reduce((a, s) => a + s.targetHours, 0));
    const lapPct = lapTarget > 0 ? Math.round((lapDone / lapTarget) * 100) : 0;

    const totalProfileHours = AppUtils.roundHours(profile.registros.reduce((a, r) => a + r.hours, 0));
    const streaks = AppCharts.calculateStreaks(profile.registros);

    els.kpiLapTotal.textContent = AppUtils.formatHours(lapDone);
    els.kpiLapSub.textContent =
      lapTarget > 0
        ? `${lapPct}% da meta (${AppUtils.formatHours(lapTarget)}) · volta ${profile.voltaAtual}`
        : `Volta ${profile.voltaAtual}`;

    const dayLabel = streaks.currentStreak === 1 ? "dia" : "dias";
    const bestLabel = streaks.bestStreak === 1 ? "dia" : "dias";
    els.kpiStreak.textContent = `${streaks.currentStreak} ${dayLabel}`;
    els.kpiBestStreak.textContent = `Melhor sequência: ${streaks.bestStreak} ${bestLabel}`;

    els.kpiProfileTotal.textContent = AppUtils.formatHours(totalProfileHours);
    els.kpiDaysCount.textContent = `${streaks.totalDaysStudied} dia(s) estudado(s)`;

    els.kpiLapsCompleted.textContent = String(profile.voltasHistorico.length);
    els.kpiProfileName.textContent = profile.name;

    // Atualiza estado dos botões do gráfico por matéria
    els.btnChartLap.classList.toggle("active", subjectChartMode === "lap");
    els.btnChartAll.classList.toggle("active", subjectChartMode === "all");

    const subjectData = AppCharts.getHoursBySubject(profile, subjectChartMode);
    AppCharts.renderHorizontalBarChart(
      els.chartSubjects,
      subjectData,
      "Nenhuma hora registrada para este período ainda."
    );

    const weeklyData = AppCharts.getWeeklyHours(profile.registros, 8);
    AppCharts.renderWeeklyBarChart(els.chartWeeks, weeklyData);

    // Histórico de voltas
    els.historyCountBadge.textContent = String(profile.voltasHistorico.length);
    if (profile.voltasHistorico.length === 0) {
      els.lapHistoryList.innerHTML = `<div class="empty-state">Nenhuma volta concluída ainda neste perfil. Ao clicar em "Nova volta", o resumo da volta atual ficará salvo aqui.</div>`;
    } else {
      els.lapHistoryList.innerHTML = profile.voltasHistorico
        .map((lap) => {
          const pct = lap.metaTotal > 0 ? Math.round((lap.totalHoras / lap.metaTotal) * 100) : 0;
          const chips = (lap.materias || [])
            .map(
              (m) =>
                `<span class="badge">${AppUtils.escapeHtml(m.name)}: ${AppUtils.formatHours(m.doneHours)} / ${AppUtils.formatHours(m.targetHours)}</span>`
            )
            .join("");

          return `
            <div class="history-item">
              <div class="history-item-head">
                <strong>Volta ${lap.volta} · ${AppUtils.formatDateBR(lap.inicio)} a ${AppUtils.formatDateBR(lap.fim)}</strong>
                <span class="badge badge-success">${AppUtils.formatHours(lap.totalHoras)} / ${AppUtils.formatHours(lap.metaTotal)} (${pct}%)</span>
              </div>
              <div class="history-subjects">${chips}</div>
            </div>
          `;
        })
        .join("");
    }
  }

  function renderAll() {
    applyTheme();
    renderProfileSelect();
    const profile = AppStorage.getActiveProfile(state);
    renderSubjectSelects(profile);
    renderCycle(profile);
    renderRecentLogs(profile);
    if (activeTab === "aulas") {
      renderLessons(profile);
    } else if (activeTab === "resumo") {
      renderSummary(profile);
    }
    if (timerApi) {
      timerApi.render();
    }
  }

  /* ========================================================================
     Ações do Ciclo e Registros
     ======================================================================== */
  function addLogEntry({ date, subjectId, hours, note }) {
    const profile = AppStorage.getActiveProfile(state);
    const subject = profile.subjects.find((s) => s.id === subjectId);
    if (!subject) {
      showToast("Selecione uma matéria válida.", "error");
      return false;
    }

    const finalDate = date || AppUtils.getTodayLocalISO();
    const volta = AppStorage.getLapForDate(profile, finalDate);
    profile.registros.push({
      id: AppUtils.generateId("log"),
      date: finalDate,
      subjectId: subject.id,
      subjectName: subject.name,
      hours: AppUtils.roundHours(hours),
      volta,
      note: (note || "").trim(),
      createdAt: Date.now(),
    });
    if (volta !== profile.voltaAtual) {
      AppStorage.recalculateArchivedLap(profile, volta);
      showToast(`A data é anterior à volta atual: registro somado à volta ${volta}.`, "");
    }

    persist();
    renderAll();
    return true;
  }

  function handleCycleAction(e) {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const profile = AppStorage.getActiveProfile(state);
    const idx = profile.subjects.findIndex((s) => s.id === id);
    if (idx === -1) return;

    if (action === "pick") {
      if (cycleEditing) return;
      pickSubjectForLog(id);
      return;
    }

    if (action === "move-up" && idx > 0) {
      const temp = profile.subjects[idx - 1];
      profile.subjects[idx - 1] = profile.subjects[idx];
      profile.subjects[idx] = temp;
      persist();
      renderAll();
    } else if (action === "move-down" && idx < profile.subjects.length - 1) {
      const temp = profile.subjects[idx + 1];
      profile.subjects[idx + 1] = profile.subjects[idx];
      profile.subjects[idx] = temp;
      persist();
      renderAll();
    } else if (action === "edit-subject") {
      const subject = profile.subjects[idx];
      openModal({
        title: "Editar matéria",
        bodyHtml: `
          <div class="form-field">
            <label for="edit-sub-name">Nome da matéria</label>
            <input id="edit-sub-name" type="text" value="${AppUtils.escapeHtml(subject.name)}" required maxlength="80" />
          </div>
          <div class="form-field">
            <label for="edit-sub-hours">Meta por volta (horas)</label>
            <input id="edit-sub-hours" type="number" step="0.25" min="0.25" max="200" value="${subject.targetHours}" required />
          </div>
        `,
        onSubmit: () => {
          const newName = document.getElementById("edit-sub-name").value.trim();
          const newHours = parseFloat(document.getElementById("edit-sub-hours").value);
          if (!newName || !(newHours > 0)) {
            showToast("Informe nome e meta válidos.", "error");
            return false;
          }
          const oldNorm = AppUtils.normalizeText(subject.name);
          subject.name = newName;
          subject.targetHours = AppUtils.roundHours(newHours);
          subject.updatedAt = Date.now();
          for (const reg of profile.registros) {
            if (reg.subjectId === subject.id) {
              reg.subjectName = newName;
            }
          }
          // Mantém as aulas ligadas à matéria renomeada (a ligação é pelo nome)
          if (oldNorm !== AppUtils.normalizeText(newName)) {
            for (const a of profile.aulas) {
              if (AppUtils.normalizeText(a.materia) === oldNorm) {
                a.materia = newName;
                a.updatedAt = Date.now();
              }
            }
          }
          persist();
          renderAll();
          showToast("Matéria atualizada.", "success");
          return true;
        },
      });
    } else if (action === "delete-subject") {
      const subject = profile.subjects[idx];
      openModal({
        title: "Remover matéria",
        saveLabel: "Remover",
        bodyHtml: `<p>Deseja remover <strong>${AppUtils.escapeHtml(subject.name)}</strong> deste ciclo? Os registros históricos já salvos serão preservados.</p>`,
        onSubmit: () => {
          profile.subjects.splice(idx, 1);
          AppStorage.markDeleted(state, subject.id);
          persist();
          renderAll();
          showToast("Matéria removida do ciclo.", "success");
          return true;
        },
      });
    }
  }

  function handleLogAction(e) {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const profile = AppStorage.getActiveProfile(state);
    const idx = profile.registros.findIndex((r) => r.id === id);
    if (idx === -1) return;

    const reg = profile.registros[idx];

    if (action === "delete-log") {
      profile.registros.splice(idx, 1);
      AppStorage.markDeleted(state, reg.id);
      if (reg.volta !== profile.voltaAtual) {
        AppStorage.recalculateArchivedLap(profile, reg.volta);
      }
      persist();
      renderAll();
      showToast("Registro apagado.", "success");
    } else if (action === "edit-log") {
      const subjectOptions = profile.subjects
        .map(
          (s) =>
            `<option value="${AppUtils.escapeHtml(s.id)}" ${s.id === reg.subjectId ? "selected" : ""}>${AppUtils.escapeHtml(s.name)}</option>`
        )
        .join("");

      openModal({
        title: "Editar registro",
        bodyHtml: `
          <div class="form-field">
            <label for="edit-log-date">Data</label>
            <input id="edit-log-date" type="date" value="${AppUtils.escapeHtml(reg.date)}" required />
          </div>
          <div class="form-field">
            <label for="edit-log-subject">Matéria</label>
            <select id="edit-log-subject">${subjectOptions}</select>
          </div>
          <div class="form-field">
            <label for="edit-log-hours">Horas (ex.: 1.5 ou 1:30)</label>
            <input id="edit-log-hours" type="text" value="${reg.hours}" required />
          </div>
          <div class="form-field">
            <label for="edit-log-note">Observação</label>
            <input id="edit-log-note" type="text" value="${AppUtils.escapeHtml(reg.note || "")}" maxlength="120" />
          </div>
        `,
        onSubmit: () => {
          const newDate = document.getElementById("edit-log-date").value;
          const newSubId = document.getElementById("edit-log-subject").value;
          const parsedHours = AppUtils.parseDurationInput(document.getElementById("edit-log-hours").value);
          const newNote = document.getElementById("edit-log-note").value.trim();

          if (!newDate || !parsedHours) {
            showToast("Data ou duração inválida.", "error");
            return false;
          }
          const sub = profile.subjects.find((s) => s.id === newSubId);
          const oldVolta = reg.volta;
          reg.date = newDate;
          if (sub) {
            reg.subjectId = sub.id;
            reg.subjectName = sub.name;
          }
          reg.hours = parsedHours;
          reg.note = newNote;
          reg.volta = AppStorage.getLapForDate(profile, newDate);
          reg.updatedAt = Date.now();

          for (const v of new Set([oldVolta, reg.volta])) {
            if (v !== profile.voltaAtual) {
              AppStorage.recalculateArchivedLap(profile, v);
            }
          }

          persist();
          renderAll();
          showToast("Registro atualizado.", "success");
          return true;
        },
      });
    }
  }

  /* ========================================================================
     Ações de Aulas (CSV)
     ======================================================================== */
  function pickSubjectForLog(subjectId) {
    els.logSubject.value = subjectId;
    els.timerSubject.value = subjectId;
    if (!state.timer.running) {
      state.timer.subjectId = subjectId;
    }
    const card = document.querySelector(".log-card");
    if (card && window.matchMedia("(max-width: 959px)").matches) {
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const manualVisible = !document.querySelector('[data-pane="manual"]').classList.contains("hidden");
    if (manualVisible) {
      window.setTimeout(() => els.logHours.focus({ preventScroll: true }), 250);
    }
  }

  function downloadSampleCsv() {
    downloadText("modelo-aulas.csv", "\uFEFF" + AppCsv.getSampleCsvContent(), "text/csv;charset=utf-8;");
    showToast("CSV modelo baixado.", "success");
  }

  function exportLessonsCsv() {
    const profile = AppStorage.getActiveProfile(state);
    if (profile.aulas.length === 0) {
      showToast("Não há aulas para exportar.", "error");
      return;
    }
    downloadText(
      `aulas-${AppUtils.getTodayLocalISO()}.csv`,
      "\uFEFF" + AppCsv.buildLessonsCsv(profile.aulas),
      "text/csv;charset=utf-8;"
    );
    showToast("Aulas exportadas com a coluna estudada atualizada.", "success");
  }

  function exportLogsCsv() {
    const profile = AppStorage.getActiveProfile(state);
    if (profile.registros.length === 0) {
      showToast("Não há registros para exportar.", "error");
      return;
    }
    downloadText(
      `registros-${AppUtils.getTodayLocalISO()}.csv`,
      "\uFEFF" + AppCsv.buildLogsCsv(profile),
      "text/csv;charset=utf-8;"
    );
    showToast("Registros exportados (separador ; e vírgula decimal).", "success");
  }

  function importLessonsCsvFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsedLessons = AppCsv.parseLessonsCsv(String(reader.result || ""));
        const profile = AppStorage.getActiveProfile(state);
        const fromCsvDone = parsedLessons.filter((l) => l.concluida).length;

        // Preserva o progresso de aulas já marcadas (mesma matéria, aula e tópico)
        const prevDoneKeys = new Set(profile.aulas.filter((a) => a.concluida).map(AppStorage.lessonKey));

        const applyLessons = () => {
          AppStorage.createSnapshot(state, "Antes de importar CSV de aulas");
          AppStorage.markDeleted(state, profile.aulas.map((a) => a.id));
          const now = Date.now();
          let kept = 0;
          profile.aulas = parsedLessons.map((item, idx) => {
            const wasDone = prevDoneKeys.has(AppStorage.lessonKey(item));
            if (wasDone && !item.concluida) kept++;
            return { ...item, concluida: item.concluida || wasDone, order: idx, updatedAt: now };
          });
          persist();
          renderAll();
          const extra = [];
          if (fromCsvDone) extra.push(`${fromCsvDone} já estudada(s) no CSV`);
          if (kept) extra.push(`${kept} marcação(ões) anteriores mantidas`);
          showToast(`${parsedLessons.length} aulas importadas${extra.length ? " (" + extra.join(", ") + ")" : ""}.`, "success");
        };

        if (profile.aulas.length > 0) {
          openModal({
            title: "Substituir aulas",
            saveLabel: "Substituir",
            bodyHtml: `<p>O arquivo tem <strong>${parsedLessons.length}</strong> aulas e vai substituir as <strong>${profile.aulas.length}</strong> atuais deste perfil.</p>
              <p class="muted">Aulas que você já marcou como estudadas continuam marcadas. Uma cópia dos dados atuais fica em Opções &gt; Cópias automáticas.</p>`,
            onSubmit: () => {
              applyLessons();
              return true;
            },
          });
        } else {
          applyLessons();
        }
      } catch (err) {
        showToast("Erro ao importar CSV: " + err.message, "error");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  /* ========================================================================
     Backup JSON e cópias automáticas
     ======================================================================== */
  function exportBackupJson() {
    downloadText(
      `ciclo-estudos-backup-${AppUtils.getTodayLocalISO()}.json`,
      JSON.stringify(state, null, 2),
      "application/json;charset=utf-8"
    );
    showToast("Backup JSON exportado.", "success");
  }

  function importBackupJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let sanitized;
      try {
        sanitized = AppStorage.sanitizeState(JSON.parse(String(reader.result || "")));
      } catch (err) {
        showToast("Erro ao ler o JSON: " + err.message, "error");
        return;
      }
      const incoming = AppStorage.summarizeState(sanitized);
      const current = AppStorage.summarizeState(state);
      const cloudNote =
        cloudStatus.user ? " e também a cópia na nuvem" : "";
      openModal({
        title: "Importar backup",
        saveLabel: "Substituir meus dados",
        bodyHtml: `
          <p>Isso substitui todos os dados deste aparelho${cloudNote}.</p>
          <div class="compare">
            <div><span class="eyebrow">Arquivo</span><p>${describeSummary(incoming)}</p></div>
            <div><span class="eyebrow">Atual</span><p>${describeSummary(current)}</p></div>
          </div>
          <p class="muted">Antes de substituir, uma cópia dos dados atuais é guardada em Opções &gt; Cópias automáticas.</p>
        `,
        onSubmit: () => {
          replaceWholeState(sanitized, "Antes de importar backup JSON");
          showToast("Backup importado.", "success");
          return true;
        },
      });
    };
    reader.readAsText(file, "utf-8");
  }

  function openSnapshotsModal() {
    const render = () => {
      const snaps = AppStorage.listSnapshots();
      if (snaps.length === 0) {
        return `<p class="muted">Nenhuma cópia ainda. O app guarda uma cópia por dia e antes de importar, substituir aulas, excluir perfis ou juntar com a nuvem.</p>`;
      }
      return `
        <p class="muted">Cópias guardadas neste navegador (as ${snaps.length} mais recentes). Restaurar também guarda uma cópia do estado atual.</p>
        <div class="snap-list">
          ${snaps
            .map(
              (sn) => `
            <div class="snap-item">
              <div>
                <strong>${formatDateTimeBR(sn.at)}</strong>
                <div class="muted small-text">${AppUtils.escapeHtml(sn.reason)}${sn.summary ? " · " + describeSummary(sn.summary) : ""}</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-restore="${AppUtils.escapeHtml(sn.id)}">Restaurar</button>
            </div>`
            )
            .join("")}
        </div>`;
    };
    openModal({ title: "Cópias automáticas", bodyHtml: render(), hideFooter: true });
    els.modalBody.onclick = (e) => {
      const btn = e.target.closest("button[data-restore]");
      if (!btn) return;
      if (btn.dataset.confirm !== "1") {
        btn.dataset.confirm = "1";
        btn.textContent = "Confirmar";
        btn.classList.replace("btn-secondary", "btn-primary");
        return;
      }
      try {
        const restored = AppStorage.getSnapshotState(btn.dataset.restore);
        replaceWholeState(restored, "Antes de restaurar uma cópia");
        closeModal();
        showToast("Cópia restaurada.", "success");
      } catch (err) {
        showToast("Não foi possível restaurar: " + err.message, "error");
      }
    };
  }

  /* ========================================================================
     Nuvem (Firebase Auth + Firestore)
     ======================================================================== */
  function renderCloudStatus() {
    if (!els.cloudStatusBadge) return;
    const { configured, user, syncState } = cloudStatus;
    let cls = "sync-dot";
    let title = "Somente neste aparelho";
    let sub = "Sincronizar celular e computador";

    if (!configured) {
      sub = "Não configurada: dados só neste aparelho";
    } else if (!user) {
      cls += " is-off";
      title = "Nuvem desconectada";
      sub = "Entrar para sincronizar";
    } else if (syncState === "syncing") {
      cls += " is-syncing";
      title = "Sincronizando...";
      sub = "Sincronizando...";
    } else if (syncState === "error") {
      cls += " is-error";
      title = "Erro na nuvem";
      sub = "Erro na sincronização. Toque para ver a conta";
    } else {
      cls += " is-ok";
      const label = user.displayName || user.email || "conta";
      title = `Sincronizado (${label})`;
      sub = `Conectado como ${label}`;
    }
    els.cloudStatusBadge.className = cls;
    els.cloudStatusBadge.title = title;
    els.cloudStatusBadge.setAttribute("aria-label", title);
    if (els.menuCloudSub) els.menuCloudSub.textContent = sub;
  }

  function openCloudModal() {
    if (!AppCloud.isConfigured()) {
      openModal({
        title: "Configurar sincronização na nuvem (Firebase)",
        hideFooter: true,
        bodyHtml: `
          <p class="muted" style="margin:0;">O aplicativo está funcionando normalmente no <code>localStorage</code> do navegador.</p>
          <p style="margin:0;">Para sincronizar seus estudos entre celular e computador gratuitamente com <strong>Firebase</strong>:</p>
          <ol style="margin:0;padding-left:18px;font-size:0.88rem;display:flex;flex-direction:column;gap:6px;">
            <li>Crie um projeto gratuito no Firebase Console e ative <strong>Authentication</strong> (Google e/ou E-mail/Senha) e <strong>Cloud Firestore</strong>.</li>
            <li>Publique as regras do arquivo <code>firestore.rules</code> no Firestore para proteger os dados por usuário.</li>
            <li>Cole o objeto <code>firebaseConfig</code> em <code>js/firebase-config.js</code> e autorize seu domínio em <em>Authentication → Settings → Authorized domains</em>.</li>
          </ol>
          <p class="muted" style="margin:0;">Veja o passo a passo completo no arquivo <code>README.md</code>.</p>
        `,
      });
      return;
    }

    if (cloudStatus.user) {
      const u = cloudStatus.user;
      openModal({
        title: "Conta na nuvem (Firebase)",
        hideFooter: true,
        bodyHtml: `
          <div class="profile-manage-row">
            <div class="profile-manage-info">
              <div class="profile-manage-name">${AppUtils.escapeHtml(u.displayName || "Usuário conectado")}</div>
              <div class="profile-manage-meta">${AppUtils.escapeHtml(u.email || u.uid)}</div>
            </div>
            <span class="badge badge-success">Ativo</span>
          </div>
          <div class="modal-actions-row">
            <button id="btn-cloud-force-sync" type="button" class="btn btn-secondary">Sincronizar agora</button>
            <button id="btn-cloud-signout" type="button" class="btn btn-danger-ghost">Sair da conta</button>
          </div>
        `,
      });

      els.modalBody.onclick = async (e) => {
        if (e.target.closest("#btn-cloud-force-sync")) {
          await AppCloud.pushStateNow(state);
          showToast("Dados enviados para a nuvem.", "success");
          closeModal();
        } else if (e.target.closest("#btn-cloud-signout")) {
          await AppCloud.signOut();
          showToast("Você saiu da conta.", "");
          closeModal();
        }
      };
      return;
    }

    openModal({
      title: "Entrar para sincronizar",
      hideFooter: true,
      bodyHtml: `
        <button id="btn-google-login" type="button" class="btn btn-primary btn-block">
          Entrar com Google
        </button>
        <div class="modal-divider">ou com e-mail e senha</div>
        <div class="form-field">
          <label for="auth-email">E-mail</label>
          <input id="auth-email" type="email" placeholder="voce@exemplo.com" autocomplete="email" />
        </div>
        <div class="form-field">
          <label for="auth-password">Senha (mín. 6 caracteres)</label>
          <input id="auth-password" type="password" placeholder="••••••" autocomplete="current-password" />
        </div>
        <div class="modal-actions-row">
          <button id="btn-email-login" type="button" class="btn btn-secondary">Entrar</button>
          <button id="btn-email-register" type="button" class="btn btn-ghost">Criar conta</button>
        </div>
      `,
    });

    els.modalBody.onclick = async (e) => {
      try {
        if (e.target.closest("#btn-google-login")) {
          await AppCloud.signInWithGoogle();
          closeModal();
          showToast("Login realizado com sucesso!", "success");
        } else if (e.target.closest("#btn-email-login")) {
          const email = document.getElementById("auth-email").value.trim();
          const pass = document.getElementById("auth-password").value;
          if (!email || !pass) {
            showToast("Preencha e-mail e senha.", "error");
            return;
          }
          await AppCloud.signInWithEmail(email, pass);
          closeModal();
          showToast("Login realizado com sucesso!", "success");
        } else if (e.target.closest("#btn-email-register")) {
          const email = document.getElementById("auth-email").value.trim();
          const pass = document.getElementById("auth-password").value;
          if (!email || pass.length < 6) {
            showToast("Informe um e-mail válido e senha com 6+ caracteres.", "error");
            return;
          }
          await AppCloud.registerWithEmail(email, pass);
          closeModal();
          showToast("Conta criada e conectada!", "success");
        }
      } catch (err) {
        showToast("Erro de autenticação: " + err.message, "error");
      }
    };
  }

  /* ========================================================================
     Inicialização e Eventos
     ======================================================================== */
  function init() {
    els.logDate.value = AppUtils.getTodayLocalISO();

    // Navegação por abas
    els.navTabs.forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Menu de opções (perfis, nuvem e backup)
    const closeMenu = () => {
      if (els.menuSheet.open) els.menuSheet.close();
    };
    const fromMenu = (fn) => (e) => {
      closeMenu();
      fn(e);
    };
    els.btnMenu.addEventListener("click", () => els.menuSheet.showModal());
    els.menuSheet.addEventListener("click", (e) => {
      if (e.target === els.menuSheet || e.target.closest("[data-close-menu]")) closeMenu();
    });

    // Perfis e Nuvem
    els.profileSelect.addEventListener("change", (e) => switchProfile(e.target.value));
    els.btnManageProfiles.addEventListener("click", fromMenu(openProfilesModal));
    els.btnCloudAuth.addEventListener("click", fromMenu(openCloudModal));
    els.cloudStatusBadge.addEventListener("click", openCloudModal);
    els.btnRestoreSnapshots.addEventListener("click", fromMenu(openSnapshotsModal));
    els.btnExportLogsCsv.addEventListener("click", fromMenu(exportLogsCsv));

    // Registro: manual ou cronômetro
    const setLogMode = (mode) => {
      document.querySelectorAll("[data-log-mode]").forEach((b) => b.classList.toggle("active", b.dataset.logMode === mode));
      document.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== mode));
    };
    document.querySelectorAll("[data-log-mode]").forEach((b) => {
      b.addEventListener("click", () => setLogMode(b.dataset.logMode));
    });
    if (state.timer.running || state.timer.accumulatedMs > 0) setLogMode("timer");

    // Edição do ciclo e atalho "Agora"
    els.btnEditCycle.addEventListener("click", () => {
      cycleEditing = !cycleEditing;
      renderCycle(AppStorage.getActiveProfile(state));
    });
    els.heroNext.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-pick-subject]");
      if (btn) pickSubjectForLog(btn.dataset.pickSubject);
    });

    // Tema e Backup JSON
    els.btnTheme.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      persist();
      applyTheme();
    });

    els.btnExportJson.addEventListener("click", fromMenu(exportBackupJson));
    els.inputImportJson.addEventListener("change", (e) => {
      closeMenu();
      const file = e.target.files && e.target.files[0];
      importBackupJson(file);
      e.target.value = "";
    });

    // Ciclo de estudos
    els.btnNewLap.addEventListener("click", () => {
      const profile = AppStorage.getActiveProfile(state);
      openModal({
        title: "Fechar volta",
        saveLabel: "Fechar e começar a próxima",
        bodyHtml: `<p>A volta ${profile.voltaAtual} vai para o histórico (aba Resumo) e a <strong>volta ${profile.voltaAtual + 1}</strong> começa hoje com as horas zeradas.</p>`,
        onSubmit: () => {
          AppStorage.startNewLap(state);
          renderAll();
          showToast(`Volta ${profile.voltaAtual} iniciada!`, "success");
          return true;
        },
      });
    });

    els.formAddSubject.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = els.newSubjectName.value.trim();
      const hours = parseFloat(els.newSubjectHours.value);
      if (!name || !(hours > 0)) {
        showToast("Informe um nome e uma meta válida em horas.", "error");
        return;
      }
      const profile = AppStorage.getActiveProfile(state);
      profile.subjects.push({
        id: AppUtils.generateId("sub"),
        name,
        targetHours: AppUtils.roundHours(hours),
      });
      els.newSubjectName.value = "";
      els.newSubjectHours.value = "1";
      persist();
      renderAll();
      showToast("Matéria adicionada ao ciclo.", "success");
    });

    // Atalhos de horas no formulário de registro
    document.querySelectorAll(".chip-btn[data-add-hours]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const delta = parseFloat(btn.dataset.addHours);
        const current = AppUtils.parseDurationInput(els.logHours.value) || 0;
        els.logHours.value = String(AppUtils.roundHours(current + delta));
      });
    });

    els.formAddLog.addEventListener("submit", (e) => {
      e.preventDefault();
      const date = els.logDate.value || AppUtils.getTodayLocalISO();
      const parsedHours = AppUtils.parseDurationInput(els.logHours.value);
      const subjectId = els.logSubject.value;
      const note = els.logNote.value;

      if (!parsedHours) {
        showToast("Informe uma duração válida (ex.: 1.5, 1:30 ou 45m).", "error");
        return;
      }

      const ok = addLogEntry({ date, subjectId, hours: parsedHours, note });
      if (ok) {
        els.logHours.value = "";
        els.logNote.value = "";
        showToast("Estudo registrado no ciclo!", "success");
      }
    });

    els.cycleList.addEventListener("click", handleCycleAction);
    els.recentLogsList.addEventListener("click", handleLogAction);

    // Aulas (CSV)
    els.btnDownloadSampleCsv.addEventListener("click", downloadSampleCsv);
    els.btnExportLessonsCsv.addEventListener("click", exportLessonsCsv);
    els.lessonsFilterTag.addEventListener("change", (e) => {
      lessonsFilterTag = e.target.value;
      renderLessons(AppStorage.getActiveProfile(state));
    });
    els.lessonsHideDone.addEventListener("change", (e) => {
      lessonsHideDone = e.target.checked;
      renderLessons(AppStorage.getActiveProfile(state));
    });
    els.inputImportCsv.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      importLessonsCsvFile(file);
      e.target.value = "";
    });

    els.btnClearLessons.addEventListener("click", () => {
      const profile = AppStorage.getActiveProfile(state);
      if (profile.aulas.length === 0) return;
      openModal({
        title: "Limpar todas as aulas",
        saveLabel: "Limpar",
        bodyHtml: `<p>Deseja remover todas as <strong>${profile.aulas.length}</strong> aulas deste perfil?</p>`,
        onSubmit: () => {
          AppStorage.createSnapshot(state, "Antes de limpar as aulas");
          AppStorage.markDeleted(state, profile.aulas.map((a) => a.id));
          profile.aulas = [];
          persist();
          renderAll();
          showToast("Lista de aulas limpa.", "success");
          return true;
        },
      });
    });

    els.lessonsFilterSubject.addEventListener("change", (e) => {
      lessonsFilterSubject = e.target.value;
      renderLessons(AppStorage.getActiveProfile(state));
    });

    els.btnSyncMissingSubjects.addEventListener("click", () => {
      const profile = AppStorage.getActiveProfile(state);
      const missing = getMissingSubjectsFromLessons(profile);
      if (missing.length === 0) return;
      for (const name of missing) {
        profile.subjects.push({
          id: AppUtils.generateId("sub"),
          name,
          targetHours: 1,
        });
      }
      persist();
      renderAll();
      showToast(`${missing.length} matéria(s) adicionada(s) ao ciclo com meta inicial de 1h.`, "success");
    });

    els.formAddLesson.addEventListener("submit", (e) => {
      e.preventDefault();
      const materia = els.lessonMateria.value.trim();
      const aula = els.lessonTitle.value.trim();
      const topico = els.lessonTopic.value.trim();
      if (!materia || !aula) {
        showToast("Informe a matéria e o nome da aula.", "error");
        return;
      }
      const profile = AppStorage.getActiveProfile(state);
      const maxOrder = profile.aulas.reduce((m, a) => Math.max(m, a.order || 0), -1);
      profile.aulas.push({
        id: AppUtils.generateId("aula"),
        materia,
        aula,
        topico,
        concluida: false,
        order: maxOrder + 1,
      });
      els.lessonTitle.value = "";
      els.lessonTopic.value = "";
      persist();
      renderAll();
      showToast("Aula adicionada!", "success");
    });

    els.lessonsContainer.addEventListener("change", (e) => {
      const checkbox = e.target.closest("input[data-lesson-toggle]");
      if (!checkbox) return;
      const lessonId = checkbox.dataset.lessonToggle;
      const profile = AppStorage.getActiveProfile(state);
      const lesson = profile.aulas.find((a) => a.id === lessonId);
      if (!lesson) return;
      lesson.concluida = checkbox.checked;
      lesson.updatedAt = Date.now();
      persist();
      renderAll();
    });

    els.lessonsContainer.addEventListener("click", (e) => {
      const delBtn = e.target.closest("button[data-lesson-delete]");
      if (!delBtn) return;
      const lessonId = delBtn.dataset.lessonDelete;
      const profile = AppStorage.getActiveProfile(state);
      const idx = profile.aulas.findIndex((a) => a.id === lessonId);
      if (idx === -1) return;
      const [removedLesson] = profile.aulas.splice(idx, 1);
      AppStorage.markDeleted(state, removedLesson.id);
      persist();
      renderAll();
      showToast("Aula removida.", "success");
    });

    // Resumo: alternar período do gráfico por matéria
    [els.btnChartLap, els.btnChartAll].forEach((btn) => {
      btn.addEventListener("click", () => {
        subjectChartMode = btn.dataset.mode;
        renderSummary(AppStorage.getActiveProfile(state));
      });
    });

    // Modal
    els.btnModalClose.addEventListener("click", closeModal);
    els.btnModalCancel.addEventListener("click", closeModal);
    els.modal.addEventListener("close", () => {
      els.modalBody.onclick = null;
      els.modalFooter.classList.remove("hidden");
    });
    els.modalForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (typeof currentModalSubmitHandler === "function") {
        const shouldClose = currentModalSubmitHandler();
        if (shouldClose !== false) {
          closeModal();
        }
      } else {
        closeModal();
      }
    });

    // Cronômetro
    timerApi = AppTimer.initTimerController(
      () => state,
      persist,
      () => {},
      (subjectId, hours) => {
        const ok = addLogEntry({
          date: AppUtils.getTodayLocalISO(),
          subjectId,
          hours,
          note: "Registrado via cronômetro",
        });
        if (ok) {
          showToast(`Cronômetro salvo: ${AppUtils.formatHours(hours)}`, "success");
        }
      }
    );

    renderAll();

    const loadInfo = AppStorage.getLastLoadInfo();
    if (loadInfo.recovered) {
      showToast(
        loadInfo.restoredFrom
          ? `Os dados salvos estavam ilegíveis. Restaurei a cópia de ${formatDateTimeBR(loadInfo.restoredFrom)}; o original foi preservado.`
          : "Os dados salvos estavam ilegíveis. O conteúdo original foi preservado no navegador; importe um backup JSON se tiver.",
        "error"
      );
    }

    if (window.AppCloud) {
      window.AppCloud.initCloud({
        getState: () => state,
        onRemoteState: (remoteState) => {
          // Cronômetro e tema são deste aparelho: não deixa a nuvem sobrescrever
          remoteState.timer = state.timer;
          remoteState.theme = state.theme;
          state = remoteState;
          AppStorage.saveState(state, { touch: false });
          if (timerApi) timerApi.syncInterval();
          renderAll();
        },
        onStatusChange: (status) => {
          cloudStatus = status;
          renderCloudStatus();
        },
        onToast: showToast,
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
