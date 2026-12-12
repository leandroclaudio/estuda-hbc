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
  let cloudStatus = { configured: false, user: null, syncState: "unconfigured", message: "" };

  // Referências de DOM
  const els = {
    profileSelect: document.getElementById("profile-select"),
    btnManageProfiles: document.getElementById("btn-manage-profiles"),
    cloudStatusBadge: document.getElementById("cloud-status-badge"),
    btnCloudAuth: document.getElementById("btn-cloud-auth"),
    btnTheme: document.getElementById("btn-toggle-theme"),
    btnExportJson: document.getElementById("btn-export-json"),
    inputImportJson: document.getElementById("input-import-json"),
    navTabs: document.querySelectorAll(".nav-tab"),
    tabPanels: document.querySelectorAll(".tab-panel"),

    // Ciclo e Diário
    btnNewLap: document.getElementById("btn-new-lap"),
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
    AppStorage.saveState(state);
    if (window.AppCloud) {
      window.AppCloud.schedulePush();
    }
  }

  function showToast(message, type) {
    const toast = document.createElement("div");
    toast.className = "toast" + (type ? ` toast-${type}` : "");
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  /* ========================================================================
     Tema Claro / Escuro e Navegação
     ======================================================================== */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    els.btnTheme.textContent = state.theme === "dark" ? "☀️" : "🌙";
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
          `<option value="${AppUtils.escapeHtml(p.id)}" ${p.id === state.activeProfileId ? "selected" : ""}>${AppUtils.escapeHtml(p.name)} (Volta #${p.voltaAtual})</option>`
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
        state.profiles.splice(targetIdx, 1);
        if (state.activeProfileId === removed.id) {
          state.activeProfileId = state.profiles[0].id;
          state.timer.subjectId = state.profiles[0].subjects[0] ? state.profiles[0].subjects[0].id : "";
        }
        persist();
        renderAll();
        els.modalBody.innerHTML = renderProfileModalBody();
        showToast(`Perfil "${removed.name}" excluído.`, "success");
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

    els.cycleMetaSummary.textContent =
      `Perfil: ${profile.name} • Volta #${profile.voltaAtual} (desde ${AppUtils.formatDateBR(profile.lapStartDate)}) • ${completedCount}/${profile.subjects.length} metas batidas`;
    els.overallProgressText.textContent = `${AppUtils.formatHours(totalDone)} / ${AppUtils.formatHours(totalTarget)} na volta atual`;
    els.overallProgressPct.textContent = `${overallPct}%`;
    els.overallProgressBar.style.width = `${overallPct}%`;

    if (profile.subjects.length === 0) {
      els.cycleList.innerHTML = `<div class="empty-state">Nenhuma matéria cadastrada neste ciclo. Adicione sua primeira matéria abaixo.</div>`;
      return;
    }

    els.cycleList.innerHTML = profile.subjects
      .map((s, idx) => {
        const done = hoursMap[s.id] || 0;
        const pct = s.targetHours > 0 ? Math.min(100, Math.round((done / s.targetHours) * 100)) : 0;
        const isCompleted = done >= s.targetHours;
        const nextLesson = AppStorage.getNextLessonForSubject(profile, s.name);

        let nextLessonHtml = `<span class="muted">Próxima aula: nenhuma aula importada</span>`;
        if (nextLesson) {
          if (nextLesson.allDone) {
            nextLessonHtml = `<span>Próxima aula: <strong>Todas as ${nextLesson.total} aulas concluídas ✓</strong></span>`;
          } else {
            const topicoTxt = nextLesson.lesson.topico ? ` — ${AppUtils.escapeHtml(nextLesson.lesson.topico)}` : "";
            nextLessonHtml = `<span>Próxima aula: <strong>${AppUtils.escapeHtml(nextLesson.lesson.aula)}</strong>${topicoTxt}</span>`;
          }
        }

        return `
          <article class="subject-row ${isCompleted ? "completed" : ""}" data-subject-id="${AppUtils.escapeHtml(s.id)}">
            <div class="subject-top">
              <div class="subject-info">
                <div class="subject-title-line">
                  <span class="subject-order">${idx + 1}</span>
                  <span class="subject-title">${AppUtils.escapeHtml(s.name)}</span>
                  ${isCompleted ? `<span class="badge badge-success">Meta batida</span>` : ""}
                </div>
                <div class="subject-next-lesson">${nextLessonHtml}</div>
              </div>
              <div class="subject-actions">
                <button type="button" class="btn btn-icon btn-sm" data-action="move-up" data-id="${AppUtils.escapeHtml(s.id)}" ${idx === 0 ? "disabled" : ""} title="Subir na ordem" aria-label="Subir matéria">↑</button>
                <button type="button" class="btn btn-icon btn-sm" data-action="move-down" data-id="${AppUtils.escapeHtml(s.id)}" ${idx === profile.subjects.length - 1 ? "disabled" : ""} title="Descer na ordem" aria-label="Descer matéria">↓</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit-subject" data-id="${AppUtils.escapeHtml(s.id)}">Editar</button>
                <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-subject" data-id="${AppUtils.escapeHtml(s.id)}" title="Remover matéria">Excluir</button>
              </div>
            </div>
            <div class="subject-progress-meta">
              <span>${AppUtils.formatHours(done)} de ${AppUtils.formatHours(s.targetHours)}</span>
              <strong>${pct}%</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${pct}%"></div>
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
      els.recentLogsList.innerHTML = `<div class="empty-state">Nenhum estudo registrado ainda. Use o formulário acima ou o cronômetro.</div>`;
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
        const noteHtml = reg.note ? ` • ${AppUtils.escapeHtml(reg.note)}` : "";
        return `
          <div class="log-item" data-log-id="${AppUtils.escapeHtml(reg.id)}">
            <div class="log-item-main">
              <div class="log-item-title">
                <span>${AppUtils.escapeHtml(subjectLabel)}</span>
                <span class="badge">${AppUtils.formatHours(reg.hours)}</span>
              </div>
              <div class="log-item-meta">
                ${AppUtils.formatDateBR(reg.date)} • Volta #${reg.volta}${noteHtml}
              </div>
            </div>
            <div class="log-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="edit-log" data-id="${AppUtils.escapeHtml(reg.id)}">Editar</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-log" data-id="${AppUtils.escapeHtml(reg.id)}">Excluir</button>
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
    const groups = new Map();
    for (const a of [...profile.aulas].sort((x, y) => x.order - y.order)) {
      const norm = AppUtils.normalizeText(a.materia);
      if (!groups.has(norm)) {
        groups.set(norm, { label: a.materia, items: [] });
      }
      groups.get(norm).items.push(a);
    }

    // Atualiza opções do filtro por matéria
    const groupEntries = Array.from(groups.entries());
    const filterOptions = [
      `<option value="__all__">Todas as matérias (${profile.aulas.length} aulas)</option>`,
      ...groupEntries.map(
        ([normKey, g]) =>
          `<option value="${AppUtils.escapeHtml(normKey)}">${AppUtils.escapeHtml(g.label)} (${g.items.filter((i) => i.concluida).length}/${g.items.length})</option>`
      ),
    ];
    els.lessonsFilterSubject.innerHTML = filterOptions.join("");
    if (lessonsFilterSubject !== "__all__" && groups.has(lessonsFilterSubject)) {
      els.lessonsFilterSubject.value = lessonsFilterSubject;
    } else {
      lessonsFilterSubject = "__all__";
      els.lessonsFilterSubject.value = "__all__";
    }

    // Banner para matérias do CSV ainda não presentes no ciclo
    const missingSubjects = getMissingSubjectsFromLessons(profile);
    if (missingSubjects.length > 0) {
      els.lessonsSyncBanner.classList.remove("hidden");
      els.lessonsSyncText.textContent = `${missingSubjects.length} matéria(s) das aulas ainda não está(ão) no ciclo.`;
    } else {
      els.lessonsSyncBanner.classList.add("hidden");
    }

    if (profile.aulas.length === 0) {
      els.lessonsContainer.innerHTML = `<div class="empty-state">Nenhuma aula importada ainda. Importe um arquivo CSV (<code>matéria;aula;tópico</code>) ou adicione uma aula acima.</div>`;
      return;
    }

    const visibleGroups =
      lessonsFilterSubject === "__all__"
        ? groupEntries
        : groupEntries.filter(([normKey]) => normKey === lessonsFilterSubject);

    els.lessonsContainer.innerHTML = visibleGroups
      .map(([, group]) => {
        const doneCount = group.items.filter((i) => i.concluida).length;
        const nextItem = group.items.find((i) => !i.concluida);
        const pct = Math.round((doneCount / group.items.length) * 100);

        const rowsHtml = group.items
          .map((item) => {
            const isNext = nextItem && nextItem.id === item.id;
            return `
              <div class="lesson-item ${item.concluida ? "is-done" : ""} ${isNext ? "is-next" : ""}">
                <label class="lesson-check-label">
                  <input type="checkbox" data-lesson-toggle="${AppUtils.escapeHtml(item.id)}" ${item.concluida ? "checked" : ""} />
                  <div class="lesson-text">
                    <div class="lesson-name-row">
                      <span class="lesson-name">${AppUtils.escapeHtml(item.aula)}</span>
                      ${isNext ? `<span class="badge badge-next">Próxima aula</span>` : ""}
                      ${item.concluida ? `<span class="badge badge-success">Estudada</span>` : ""}
                    </div>
                    ${item.topico ? `<div class="lesson-topic">${AppUtils.escapeHtml(item.topico)}</div>` : ""}
                  </div>
                </label>
                <button type="button" class="btn btn-danger-ghost btn-sm" data-lesson-delete="${AppUtils.escapeHtml(item.id)}" title="Remover aula">✕</button>
              </div>
            `;
          })
          .join("");

        return `
          <div class="lesson-group">
            <div class="lesson-group-header">
              <h3 class="lesson-group-title">${AppUtils.escapeHtml(group.label)}</h3>
              <span class="badge">${doneCount}/${group.items.length} estudadas (${pct}%)</span>
            </div>
            <div class="lesson-group-list">${rowsHtml}</div>
          </div>
        `;
      })
      .join("");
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
        ? `${lapPct}% da meta (${AppUtils.formatHours(lapTarget)}) • Volta #${profile.voltaAtual}`
        : `Volta #${profile.voltaAtual}`;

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
                <strong>Volta #${lap.volta} (${AppUtils.formatDateBR(lap.inicio)} → ${AppUtils.formatDateBR(lap.fim)})</strong>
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

    profile.registros.push({
      id: AppUtils.generateId("log"),
      date: date || AppUtils.getTodayLocalISO(),
      subjectId: subject.id,
      subjectName: subject.name,
      hours: AppUtils.roundHours(hours),
      volta: profile.voltaAtual,
      note: (note || "").trim(),
      createdAt: Date.now(),
    });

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
          subject.name = newName;
          subject.targetHours = AppUtils.roundHours(newHours);
          for (const reg of profile.registros) {
            if (reg.subjectId === subject.id) {
              reg.subjectName = newName;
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
          reg.date = newDate;
          if (sub) {
            reg.subjectId = sub.id;
            reg.subjectName = sub.name;
          }
          reg.hours = parsedHours;
          reg.note = newNote;

          if (reg.volta !== profile.voltaAtual) {
            AppStorage.recalculateArchivedLap(profile, reg.volta);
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
  function downloadSampleCsv() {
    const content = "\uFEFF" + AppCsv.getSampleCsvContent();
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-aulas-concurso.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("CSV modelo baixado (separador ';').", "success");
  }

  function importLessonsCsvFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsedLessons = AppCsv.parseLessonsCsv(String(reader.result || ""));
        const profile = AppStorage.getActiveProfile(state);

        // Preserva marcação de aulas já concluídas se houver mesmo par matéria+aula
        const prevDoneKeys = new Set(
          profile.aulas
            .filter((a) => a.concluida)
            .map((a) => `${AppUtils.normalizeText(a.materia)}::${AppUtils.normalizeText(a.aula)}`)
        );

        const applyLessons = (replaceExisting) => {
          const baseList = replaceExisting ? [] : [...profile.aulas];
          const offset = baseList.length;
          const prepared = parsedLessons.map((item, idx) => {
            const key = `${AppUtils.normalizeText(item.materia)}::${AppUtils.normalizeText(item.aula)}`;
            return {
              ...item,
              concluida: replaceExisting ? prevDoneKeys.has(key) : false,
              order: offset + idx,
            };
          });
          profile.aulas = [...baseList, ...prepared];
          persist();
          renderAll();
          showToast(`${parsedLessons.length} aula(s) importada(s) com sucesso!`, "success");
        };

        if (profile.aulas.length > 0) {
          openModal({
            title: "Importar aulas CSV",
            saveLabel: "Substituir lista atual",
            bodyHtml: `<p>Encontradas <strong>${parsedLessons.length}</strong> aulas no arquivo. Deseja substituir as aulas atuais deste perfil (preservando o progresso das aulas com mesmo nome)?</p>`,
            onSubmit: () => {
              applyLessons(true);
              return true;
            },
          });
        } else {
          applyLessons(true);
        }
      } catch (err) {
        showToast("Erro ao importar CSV: " + err.message, "error");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  /* ========================================================================
     Exportar & Importar JSON
     ======================================================================== */
  function exportBackupJson() {
    const payload = JSON.stringify(state, null, 2);
    const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ciclo-estudos-backup-${AppUtils.getTodayLocalISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Backup JSON exportado.", "success");
  }

  function importBackupJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        const sanitized = AppStorage.sanitizeState(parsed);
        state = sanitized;
        AppStorage.saveState(state);
        if (window.AppCloud) {
          window.AppCloud.pushStateNow(state);
        }
        if (timerApi) timerApi.syncInterval();
        renderAll();
        showToast("Backup JSON importado com sucesso!", "success");
      } catch (err) {
        showToast("Erro ao importar JSON: " + err.message, "error");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  /* ========================================================================
     Nuvem (Firebase Auth + Firestore)
     ======================================================================== */
  function renderCloudStatus() {
    if (!els.cloudStatusBadge || !els.btnCloudAuth) return;
    const { configured, user, syncState } = cloudStatus;

    if (!configured) {
      els.cloudStatusBadge.textContent = "Somente local";
      els.cloudStatusBadge.className = "badge";
      els.btnCloudAuth.textContent = "Configurar nuvem";
      els.btnCloudAuth.className = "btn btn-secondary btn-sm";
      return;
    }

    if (!user) {
      els.cloudStatusBadge.textContent = "Desconectado";
      els.cloudStatusBadge.className = "badge";
      els.btnCloudAuth.textContent = "Entrar";
      els.btnCloudAuth.className = "btn btn-primary btn-sm";
      return;
    }

    const label = user.displayName || user.email || "Conectado";
    els.btnCloudAuth.textContent = "Conta";
    els.btnCloudAuth.className = "btn btn-secondary btn-sm";

    if (syncState === "syncing") {
      els.cloudStatusBadge.textContent = "Sincronizando...";
      els.cloudStatusBadge.className = "badge badge-running";
    } else if (syncState === "error") {
      els.cloudStatusBadge.textContent = "Erro na nuvem";
      els.cloudStatusBadge.className = "badge badge-error";
    } else {
      els.cloudStatusBadge.textContent = `Nuvem ✓ (${label.split(" ")[0]})`;
      els.cloudStatusBadge.className = "badge badge-success";
    }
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

  function openSyncConflictModal(localState, cloudState, chooseCloud, chooseLocal) {
    const countLogs = (st) => st.profiles.reduce((acc, p) => acc + (p.registros ? p.registros.length : 0), 0);
    openModal({
      title: "Dados locais e na nuvem encontrados",
      hideFooter: true,
      bodyHtml: `
        <p style="margin:0;">Este aparelho tem alterações locais mais recentes ou não sincronizadas. Qual versão deseja manter?</p>
        <div class="profile-manage-row">
          <div class="profile-manage-info">
            <div class="profile-manage-name">Dados deste aparelho (Local)</div>
            <div class="profile-manage-meta">${localState.profiles.length} perfil(is) • ${countLogs(localState)} registro(s)</div>
          </div>
          <button id="btn-conflict-local" type="button" class="btn btn-secondary btn-sm">Manter local</button>
        </div>
        <div class="profile-manage-row">
          <div class="profile-manage-info">
            <div class="profile-manage-name">Dados salvos na nuvem (Firebase)</div>
            <div class="profile-manage-meta">${cloudState.profiles.length} perfil(is) • ${countLogs(cloudState)} registro(s)</div>
          </div>
          <button id="btn-conflict-cloud" type="button" class="btn btn-primary btn-sm">Usar nuvem</button>
        </div>
      `,
    });

    els.modalBody.onclick = async (e) => {
      if (e.target.closest("#btn-conflict-cloud")) {
        chooseCloud();
        closeModal();
        showToast("Dados carregados da nuvem.", "success");
      } else if (e.target.closest("#btn-conflict-local")) {
        await chooseLocal();
        closeModal();
        showToast("Dados locais enviados para a nuvem.", "success");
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

    // Perfis e Nuvem
    els.profileSelect.addEventListener("change", (e) => switchProfile(e.target.value));
    els.btnManageProfiles.addEventListener("click", openProfilesModal);
    if (els.btnCloudAuth) {
      els.btnCloudAuth.addEventListener("click", openCloudModal);
    }

    // Tema e Backup JSON
    els.btnTheme.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      persist();
      applyTheme();
    });

    els.btnExportJson.addEventListener("click", exportBackupJson);
    els.inputImportJson.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      importBackupJson(file);
      e.target.value = "";
    });

    // Ciclo de estudos
    els.btnNewLap.addEventListener("click", () => {
      const profile = AppStorage.getActiveProfile(state);
      openModal({
        title: "Iniciar nova volta",
        saveLabel: "Confirmar nova volta",
        bodyHtml: `<p>Ao iniciar a <strong>Volta #${profile.voltaAtual + 1}</strong>, as horas feitas na volta atual serão arquivadas no histórico e o ciclo será zerado para uma nova rodada.</p>`,
        onSubmit: () => {
          AppStorage.startNewLap(state);
          renderAll();
          showToast(`Volta #${profile.voltaAtual} iniciada!`, "success");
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
      els.newSubjectHours.value = "2";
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
          targetHours: 2,
        });
      }
      persist();
      renderAll();
      showToast(`${missing.length} matéria(s) adicionada(s) ao ciclo com meta inicial de 2h.`, "success");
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
      profile.aulas.splice(idx, 1);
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

    if (window.AppCloud) {
      window.AppCloud.initCloud({
        getState: () => state,
        onRemoteState: (remoteState) => {
          state = remoteState;
          AppStorage.saveState(state, { touch: false });
          if (timerApi) timerApi.syncInterval();
          renderAll();
        },
        onStatusChange: (status) => {
          cloudStatus = status;
          renderCloudStatus();
        },
        onConflict: openSyncConflictModal,
        onToast: showToast,
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
