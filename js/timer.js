/**
 * Controlador do cronômetro de estudos persistente em localStorage.
 * Usa carimbo de tempo (Date.now) para não perder precisão em segundo plano.
 */
(function () {
  "use strict";

  let intervalId = null;

  function getElapsedMs(timerState) {
    if (!timerState) return 0;
    const base = timerState.accumulatedMs || 0;
    if (timerState.running && timerState.startedAt) {
      return base + Math.max(0, Date.now() - timerState.startedAt);
    }
    return base;
  }

  function initTimerController(getState, persistState, onTickOrUpdate, onLogTimer) {
    const displayEl = document.getElementById("timer-display");
    const badgeEl = document.getElementById("timer-status-badge");
    const subjectEl = document.getElementById("timer-subject");
    const btnStart = document.getElementById("btn-timer-start");
    const btnPause = document.getElementById("btn-timer-pause");
    const btnReset = document.getElementById("btn-timer-reset");
    const btnLog = document.getElementById("btn-timer-log");

    function render() {
      const state = getState();
      const timer = state.timer;
      const elapsedMs = getElapsedMs(timer);
      const totalSeconds = Math.floor(elapsedMs / 1000);

      displayEl.textContent = AppUtils.formatTimer(totalSeconds);

      if (timer.running) {
        badgeEl.textContent = "Rodando";
        badgeEl.className = "badge badge-running";
        btnStart.disabled = true;
        btnStart.textContent = "Iniciar";
        btnPause.disabled = false;
      } else if (elapsedMs > 0) {
        badgeEl.textContent = "Pausado";
        badgeEl.className = "badge";
        btnStart.disabled = false;
        btnStart.textContent = "Retomar";
        btnPause.disabled = true;
      } else {
        badgeEl.textContent = "Parado";
        badgeEl.className = "badge";
        btnStart.disabled = false;
        btnStart.textContent = "Iniciar";
        btnPause.disabled = true;
      }

      const hasSubjects = subjectEl.options.length > 0;
      btnReset.disabled = !timer.running && elapsedMs === 0;
      btnLog.disabled = elapsedMs < 1000 || !hasSubjects;
    }

    function ensureInterval() {
      const state = getState();
      if (state.timer.running && !intervalId) {
        intervalId = window.setInterval(render, 250);
      } else if (!state.timer.running && intervalId) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    }

    btnStart.addEventListener("click", () => {
      const state = getState();
      if (state.timer.running) return;
      state.timer.running = true;
      state.timer.startedAt = Date.now();
      state.timer.subjectId = subjectEl.value || state.timer.subjectId;
      persistState();
      ensureInterval();
      render();
    });

    btnPause.addEventListener("click", () => {
      const state = getState();
      if (!state.timer.running) return;
      state.timer.accumulatedMs = getElapsedMs(state.timer);
      state.timer.running = false;
      state.timer.startedAt = null;
      persistState();
      ensureInterval();
      render();
    });

    btnReset.addEventListener("click", () => {
      const state = getState();
      state.timer.running = false;
      state.timer.startedAt = null;
      state.timer.accumulatedMs = 0;
      persistState();
      ensureInterval();
      render();
    });

    btnLog.addEventListener("click", () => {
      const state = getState();
      const elapsedMs = getElapsedMs(state.timer);
      if (elapsedMs < 1000) return;

      const subjectId = subjectEl.value;
      if (!subjectId) return;

      // Converte segundos em horas decimais (mínimo 1 minuto para registros rápidos)
      const elapsedMinutes = Math.max(1, Math.round(elapsedMs / 60000));
      const hours = AppUtils.roundHours(elapsedMinutes / 60);

      state.timer.running = false;
      state.timer.startedAt = null;
      state.timer.accumulatedMs = 0;
      persistState();
      ensureInterval();
      render();

      onLogTimer(subjectId, hours);
      if (typeof onTickOrUpdate === "function") {
        onTickOrUpdate();
      }
    });

    subjectEl.addEventListener("change", () => {
      const state = getState();
      state.timer.subjectId = subjectEl.value;
      persistState();
    });

    ensureInterval();
    render();

    return {
      render,
      syncInterval: ensureInterval,
    };
  }

  window.AppTimer = {
    initTimerController,
    getElapsedMs,
  };
})();
