/**
 * Funções utilitárias compartilhadas pelo aplicativo.
 * Mantidas em namespace global window.AppUtils para compatibilidade total
 * com execução estática (file:// e GitHub Pages) sem build.
 */
(function () {
  "use strict";

  /**
   * Gera um identificador curto único para matérias, registros, aulas e perfis.
   */
  function generateId(prefix) {
    const p = prefix ? prefix + "_" : "";
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return p + crypto.randomUUID().slice(0, 8);
    }
    return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /**
   * Retorna a data de hoje no formato YYYY-MM-DD respeitando o fuso horário local.
   */
  function getTodayLocalISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  /**
   * Formata YYYY-MM-DD para DD/MM/YYYY.
   */
  function formatDateBR(isoDate) {
    if (!isoDate || typeof isoDate !== "string") return "";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  /**
   * Arredonda horas decimais para evitar erros de ponto flutuante (ex.: 0.1 + 0.2).
   */
  function roundHours(value) {
    return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
  }

  /**
   * Formata horas decimais de forma legível em PT-BR (ex.: 1.5 -> "1h 30m").
   */
  function formatHours(decimalHours) {
    const num = Math.max(0, Number(decimalHours) || 0);
    const totalMinutes = Math.round(num * 60);
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hours === 0) return `${mins}m`;
    if (mins === 0) return `${hours}h`;
    return `${hours}h ${String(mins).padStart(2, "0")}m`;
  }

  /**
   * Converte string digitada pelo usuário em horas decimais.
   * Aceita: "1.5", "1,5", "1:30", "1h30", "1h 30m", "45m".
   * Retorna null se inválido ou <= 0.
   */
  function parseDurationInput(raw) {
    if (typeof raw === "number") {
      return raw > 0 ? roundHours(raw) : null;
    }
    const text = String(raw || "").trim().toLowerCase();
    if (!text) return null;

    // Formato hh:mm (ex.: 1:30)
    const colonMatch = text.match(/^(\d{1,3}):(\d{1,2})$/);
    if (colonMatch) {
      const h = parseInt(colonMatch[1], 10);
      const m = parseInt(colonMatch[2], 10);
      if (m >= 60) return null;
      const total = roundHours(h + m / 60);
      return total > 0 ? total : null;
    }

    // Formato "1h30", "1h 30m", "2h"
    const hmMatch = text.match(/^(\d{1,3})\s*h(?:\s*(\d{1,2})\s*m?)?$/);
    if (hmMatch) {
      const h = parseInt(hmMatch[1], 10);
      const m = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
      if (m >= 60) return null;
      const total = roundHours(h + m / 60);
      return total > 0 ? total : null;
    }

    // Formato somente minutos "45m"
    const mOnlyMatch = text.match(/^(\d{1,4})\s*m(?:in)?$/);
    if (mOnlyMatch) {
      const m = parseInt(mOnlyMatch[1], 10);
      const total = roundHours(m / 60);
      return total > 0 ? total : null;
    }

    // Formato decimal com ponto ou vírgula
    const normalized = text.replace(",", ".");
    if (/^\d+(\.\d+)?$/.test(normalized)) {
      const val = parseFloat(normalized);
      return val > 0 ? roundHours(val) : null;
    }

    return null;
  }

  /**
   * Formata segundos inteiros para HH:MM:SS no cronômetro.
   */
  function formatTimer(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds || 0));
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
  }

  /**
   * Normaliza texto para comparação tolerante a acentos e maiúsculas.
   */
  function normalizeText(str) {
    return String(str || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  /**
   * Escapa caracteres especiais HTML para evitar injeção ao montar templates.
   */
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.AppUtils = {
    generateId,
    getTodayLocalISO,
    formatDateBR,
    roundHours,
    formatHours,
    parseDurationInput,
    formatTimer,
    normalizeText,
    escapeHtml,
  };
})();
