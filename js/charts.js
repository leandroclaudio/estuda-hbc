/**
 * Cálculos de resumo estatístico e gráficos simples em SVG puro (sem dependências).
 */
(function () {
  "use strict";

  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  function isoToUtcDayNumber(isoDate) {
    const parts = String(isoDate || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / MS_PER_DAY);
  }

  function utcDayNumberToIso(dayNum) {
    const dt = new Date(dayNum * MS_PER_DAY);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  /**
   * Calcula a sequência atual e a maior sequência de dias consecutivos estudados.
   */
  function calculateStreaks(registros) {
    const daySet = new Set();
    for (const r of registros) {
      if (r.hours > 0 && r.date) {
        const dayNum = isoToUtcDayNumber(r.date);
        if (dayNum !== null) daySet.add(dayNum);
      }
    }

    if (daySet.size === 0) {
      return { currentStreak: 0, bestStreak: 0, totalDaysStudied: 0 };
    }

    const sortedDays = Array.from(daySet).sort((a, b) => a - b);

    // Maior sequência histórica
    let bestStreak = 1;
    let run = 1;
    for (let i = 1; i < sortedDays.length; i++) {
      if (sortedDays[i] === sortedDays[i - 1] + 1) {
        run++;
        if (run > bestStreak) bestStreak = run;
      } else {
        run = 1;
      }
    }

    // Sequência atual (considera hoje ou ontem como ativo)
    const todayNum = isoToUtcDayNumber(AppUtils.getTodayLocalISO());
    let anchor = null;
    if (daySet.has(todayNum)) {
      anchor = todayNum;
    } else if (daySet.has(todayNum - 1)) {
      anchor = todayNum - 1;
    }

    let currentStreak = 0;
    if (anchor !== null) {
      let cursor = anchor;
      while (daySet.has(cursor)) {
        currentStreak++;
        cursor--;
      }
    }

    return {
      currentStreak,
      bestStreak,
      totalDaysStudied: daySet.size,
    };
  }

  /**
   * Retorna as últimas N semanas (segunda a domingo) com total de horas estudadas.
   */
  function getWeeklyHours(registros, weeksCount = 8) {
    const todayNum = isoToUtcDayNumber(AppUtils.getTodayLocalISO());
    // Em UTC, 1970-01-01 foi quinta-feira (getUTCDay() === 4).
    const todayDate = new Date(todayNum * MS_PER_DAY);
    const utcDay = todayDate.getUTCDay(); // 0=Dom .. 6=Sáb
    const diffFromMonday = utcDay === 0 ? 6 : utcDay - 1;
    const currentMondayNum = todayNum - diffFromMonday;

    const weeks = [];
    for (let i = weeksCount - 1; i >= 0; i--) {
      const startNum = currentMondayNum - i * 7;
      const endNum = startNum + 6;
      const startIso = utcDayNumberToIso(startNum);
      const label = `${startIso.slice(8, 10)}/${startIso.slice(5, 7)}`;
      weeks.push({
        startNum,
        endNum,
        label,
        hours: 0,
      });
    }

    for (const r of registros) {
      const dayNum = isoToUtcDayNumber(r.date);
      if (dayNum === null) continue;
      for (const w of weeks) {
        if (dayNum >= w.startNum && dayNum <= w.endNum) {
          w.hours = AppUtils.roundHours(w.hours + r.hours);
          break;
        }
      }
    }

    return weeks;
  }

  /**
   * Agrega horas por matéria (modo "lap" = volta atual, modo "all" = total do perfil).
   */
  function getHoursBySubject(profile, mode) {
    const map = new Map();
    for (const s of profile.subjects) {
      map.set(s.id, { name: s.name, hours: 0, target: s.targetHours });
    }

    for (const r of profile.registros) {
      if (mode === "lap" && r.volta !== profile.voltaAtual) continue;
      if (!map.has(r.subjectId)) {
        map.set(r.subjectId, {
          name: r.subjectName || "Matéria removida",
          hours: 0,
          target: 0,
        });
      }
      const item = map.get(r.subjectId);
      item.hours = AppUtils.roundHours(item.hours + r.hours);
    }

    return Array.from(map.values());
  }

  /**
   * Renderiza gráfico de barras horizontais em SVG puro (ótimo para nomes longos de matérias).
   */
  function renderHorizontalBarChart(container, items, emptyMessage) {
    if (!items || items.length === 0 || items.every((i) => i.hours === 0)) {
      container.innerHTML = `<div class="empty-state">${AppUtils.escapeHtml(emptyMessage)}</div>`;
      return;
    }

    const maxHours = Math.max(1, ...items.map((i) => Math.max(i.hours, i.target || 0)));
    const rowHeight = 38;
    const width = 560;
    const labelWidth = 175;
    const valueWidth = 72;
    const barAreaWidth = width - labelWidth - valueWidth - 16;
    const height = items.length * rowHeight + 12;

    const rowsSvg = items
      .map((item, idx) => {
        const y = idx * rowHeight + 8;
        const barW = Math.max(2, (item.hours / maxHours) * barAreaWidth);
        const targetX =
          item.target > 0 ? labelWidth + Math.min(barAreaWidth, (item.target / maxHours) * barAreaWidth) : null;
        const shortName = item.name.length > 23 ? item.name.slice(0, 22) + "…" : item.name;
        const isDone = item.target > 0 && item.hours >= item.target;

        return `
          <g class="svg-bar-row">
            <text x="${labelWidth - 10}" y="${y + 19}" text-anchor="end" class="svg-label">${AppUtils.escapeHtml(shortName)}</text>
            <rect x="${labelWidth}" y="${y + 5}" width="${barAreaWidth}" height="20" rx="5" class="svg-track" />
            <rect x="${labelWidth}" y="${y + 5}" width="${item.hours > 0 ? barW : 0}" height="20" rx="5" class="svg-fill ${isDone ? "svg-fill-done" : ""}" />
            ${
              targetX !== null
                ? `<line x1="${targetX}" y1="${y + 3}" x2="${targetX}" y2="${y + 27}" class="svg-target-line" />`
                : ""
            }
            <text x="${labelWidth + barAreaWidth + 8}" y="${y + 19}" class="svg-value">${AppUtils.escapeHtml(AppUtils.formatHours(item.hours))}</text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de horas por matéria">
        ${rowsSvg}
      </svg>
    `;
  }

  /**
   * Renderiza gráfico de colunas verticais em SVG puro para horas semanais.
   */
  function renderWeeklyBarChart(container, weeks) {
    if (!weeks || weeks.every((w) => w.hours === 0)) {
      container.innerHTML = `<div class="empty-state">Registre horas de estudo para visualizar o gráfico semanal.</div>`;
      return;
    }

    const width = 560;
    const height = 220;
    const padTop = 26;
    const padBottom = 34;
    const padLeft = 16;
    const padRight = 16;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const maxHours = Math.max(1, ...weeks.map((w) => w.hours));
    const slotW = plotW / weeks.length;
    const barW = Math.min(38, slotW * 0.62);

    const barsSvg = weeks
      .map((w, idx) => {
        const x = padLeft + idx * slotW + (slotW - barW) / 2;
        const barH = w.hours > 0 ? Math.max(4, (w.hours / maxHours) * plotH) : 0;
        const y = padTop + plotH - barH;
        const cx = x + barW / 2;

        return `
          <g>
            <rect x="${x}" y="${padTop}" width="${barW}" height="${plotH}" rx="5" class="svg-track" />
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="5" class="svg-fill" />
            ${
              w.hours > 0
                ? `<text x="${cx}" y="${Math.max(14, y - 6)}" text-anchor="middle" class="svg-value-sm">${AppUtils.escapeHtml(AppUtils.formatHours(w.hours))}</text>`
                : ""
            }
            <text x="${cx}" y="${height - 10}" text-anchor="middle" class="svg-label-sm">${AppUtils.escapeHtml(w.label)}</text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de horas por semana">
        ${barsSvg}
      </svg>
    `;
  }

  window.AppCharts = {
    calculateStreaks,
    getWeeklyHours,
    getHoursBySubject,
    renderHorizontalBarChart,
    renderWeeklyBarChart,
  };
})();
