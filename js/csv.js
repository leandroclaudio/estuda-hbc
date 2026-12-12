/**
 * Leitura e geração de arquivos CSV (importação e exportação de aulas e registros).
 * Separador padrão: ponto e vírgula (;), com detecção automática de vírgula (,)
 * caso o arquivo importado utilize vírgula.
 */
(function () {
  "use strict";

  /**
   * Detecta o delimitador provável analisando a primeira linha não vazia fora de aspas.
   */
  function detectDelimiter(headerLine) {
    let inQuotes = false;
    let semiCount = 0;
    let commaCount = 0;

    for (let i = 0; i < headerLine.length; i++) {
      const ch = headerLine[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === ";") semiCount++;
        if (ch === ",") commaCount++;
      }
    }
    if (semiCount > 0) return ";";
    if (commaCount > 0) return ",";
    return ";";
  }

  /**
   * Analisa um texto CSV inteiro respeitando aspas e quebras de linha dentro de campos.
   */
  function parseCsvRows(text, delimiter) {
    const rows = [];
    let currentRow = [];
    let currentField = "";
    let inQuotes = false;

    const clean = String(text || "").replace(/^\uFEFF/, "");

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentField += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentField += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          currentRow.push(currentField.trim());
          currentField = "";
        } else if (ch === "\r" && next === "\n") {
          currentRow.push(currentField.trim());
          rows.push(currentRow);
          currentRow = [];
          currentField = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          currentRow.push(currentField.trim());
          rows.push(currentRow);
          currentRow = [];
          currentField = "";
        } else {
          currentField += ch;
        }
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
    }

    return rows.filter((row) => row.some((cell) => cell !== ""));
  }

  /**
   * Normaliza um nome de coluna: sem acentos, minúsculo, espaços e hífens viram "_".
   */
  function normalizeHeader(h) {
    return AppUtils.normalizeText(h).replace(/[\s\-]+/g, "_");
  }

  /**
   * Retorna o índice da primeira coluna encontrada na lista de nomes aceitos
   * (a ordem da lista define a prioridade).
   */
  function findColumn(headers, names) {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function parseBool(value) {
    const v = AppUtils.normalizeText(value);
    return ["true", "sim", "s", "1", "x", "yes", "y", "verdadeiro", "v", "ok", "\u2713"].includes(v);
  }

  function parseNumber(value) {
    const n = parseFloat(String(value || "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }

  function splitTags(value) {
    return String(value || "")
      .split(/[,;|]/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  /**
   * Converte o CSV de aulas em lista estruturada.
   *
   * Colunas reconhecidas (acentos e maiúsculas são ignorados):
   * - matéria: materia_ciclo, materia, disciplina, materia_curso (nessa prioridade)
   * - aula: aula, titulo, nome
   * - tópico: topico, assunto, conteudo
   * - ordem: ordem_geral (ordem global) e ordem_na_materia (ordem dentro da matéria)
   * - estudada: true/false, sim/não, 1/0, x
   * - serve_para: lista separada por vírgula, vira etiquetas
   * - materia_curso: guardada como nome da matéria no curso, quando difere da do ciclo
   */
  function parseLessonsCsv(csvText) {
    const clean = String(csvText || "").replace(/^\uFEFF/, "").trim();
    if (!clean) {
      throw new Error("O arquivo CSV está vazio.");
    }

    const firstLine = clean.split(/\r?\n/)[0] || "";
    const delimiter = detectDelimiter(firstLine);
    const rows = parseCsvRows(clean, delimiter);

    if (rows.length < 2) {
      throw new Error("O CSV precisa ter cabeçalho e ao menos uma linha de aula.");
    }

    const headers = rows[0].map(normalizeHeader);
    const idxMateria = findColumn(headers, ["materia_ciclo", "materia", "disciplina", "materia_curso"]);
    const idxMateriaCurso = findColumn(headers, ["materia_curso"]);
    const idxAula = findColumn(headers, ["aula", "titulo", "nome"]);
    const idxTopico = findColumn(headers, ["topico", "assunto", "conteudo"]);
    const idxOrdemGeral = findColumn(headers, ["ordem_geral", "ordem"]);
    const idxOrdemMateria = findColumn(headers, ["ordem_na_materia", "ordem_materia"]);
    const idxEstudada = findColumn(headers, ["estudada", "concluida", "feita", "status"]);
    const idxServe = findColumn(headers, ["serve_para", "concursos", "tags", "etiquetas"]);

    if (idxMateria === -1 || idxAula === -1) {
      throw new Error(
        'Cabeçalho inválido. O CSV precisa de uma coluna de matéria ("materia_ciclo" ou "matéria") e uma de aula ("aula"). Colunas encontradas: ' +
          rows[0].join(", ")
      );
    }

    const parsed = [];
    const firstRowOfMateria = new Map();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const materia = (row[idxMateria] || "").trim();
      const aula = (row[idxAula] || "").trim();
      if (!materia || !aula) continue;

      const norm = AppUtils.normalizeText(materia);
      if (!firstRowOfMateria.has(norm)) firstRowOfMateria.set(norm, i);

      const materiaCurso = idxMateriaCurso !== -1 ? (row[idxMateriaCurso] || "").trim() : "";
      parsed.push({
        row: i,
        groupRow: firstRowOfMateria.get(norm),
        ordemGeral: idxOrdemGeral !== -1 ? parseNumber(row[idxOrdemGeral]) : null,
        ordemMateria: idxOrdemMateria !== -1 ? parseNumber(row[idxOrdemMateria]) : null,
        lesson: {
          id: AppUtils.generateId("aula"),
          materia,
          materiaCurso: materiaCurso && AppUtils.normalizeText(materiaCurso) !== norm ? materiaCurso : "",
          aula,
          topico: idxTopico !== -1 ? (row[idxTopico] || "").trim() : "",
          tags: idxServe !== -1 ? splitTags(row[idxServe]) : [],
          concluida: idxEstudada !== -1 ? parseBool(row[idxEstudada]) : false,
          order: 0,
        },
      });
    }

    if (parsed.length === 0) {
      throw new Error("Nenhuma aula válida encontrada nas linhas do CSV.");
    }

    // Ordenação: ordem_geral quando existir; senão a ordem das matérias no arquivo
    // e, dentro de cada matéria, ordem_na_materia (ou a ordem das linhas).
    const key = (p) => [
      p.ordemGeral !== null ? p.ordemGeral : Number.POSITIVE_INFINITY,
      p.groupRow,
      p.ordemMateria !== null ? p.ordemMateria : Number.POSITIVE_INFINITY,
      p.row,
    ];
    parsed.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      for (let i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
      }
      return 0;
    });

    return parsed.map((p, idx) => ({ ...p.lesson, order: idx }));
  }

  function csvEscape(value, delimiter) {
    const text = String(value == null ? "" : value);
    if (text.includes(delimiter) || text.includes('"') || /[\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function buildCsv(rows, delimiter) {
    return rows.map((r) => r.map((c) => csvEscape(c, delimiter)).join(delimiter)).join("\n");
  }

  /**
   * Exporta as aulas no mesmo formato aceito na importação (ida e volta sem perda).
   */
  function buildLessonsCsv(aulas) {
    const sorted = [...aulas].sort((a, b) => a.order - b.order);
    const countByMateria = new Map();
    const rows = [["ordem_geral", "materia_ciclo", "ordem_na_materia", "materia_curso", "aula", "topico", "serve_para", "estudada"]];
    sorted.forEach((a, idx) => {
      const norm = AppUtils.normalizeText(a.materia);
      const n = (countByMateria.get(norm) || 0) + 1;
      countByMateria.set(norm, n);
      rows.push([
        idx + 1,
        a.materia,
        n,
        a.materiaCurso || a.materia,
        a.aula,
        a.topico || "",
        (a.tags || []).join(", "),
        a.concluida ? "true" : "false",
      ]);
    });
    return buildCsv(rows, ",");
  }

  /**
   * Exporta registros com ";" e vírgula decimal, prontos para colar no Google Sheets em pt_BR.
   */
  function buildLogsCsv(profile) {
    const nameById = {};
    for (const s of profile.subjects) nameById[s.id] = s.name;
    const sorted = [...profile.registros].sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date) : (a.createdAt || 0) - (b.createdAt || 0)
    );
    const rows = [["Data", "Matéria", "Horas", "Volta", "Observação"]];
    for (const r of sorted) {
      rows.push([
        AppUtils.formatDateBR(r.date),
        nameById[r.subjectId] || r.subjectName || "",
        String(AppUtils.roundHours(r.hours)).replace(".", ","),
        r.volta,
        r.note || "",
      ]);
    }
    return buildCsv(rows, ";");
  }

  /**
   * Retorna conteúdo de um CSV modelo no formato completo.
   */
  function getSampleCsvContent() {
    return [
      "ordem_geral,materia_ciclo,ordem_na_materia,materia_curso,aula,topico,serve_para,estudada",
      '1,Português,1,Português,Aula 09,"Compreensão e interpretação de textos. Tipos e gêneros textuais.","SEFAZ-DF, Bacen",false',
      "2,Português,2,Português,Aula 04,Estrutura morfossintática do período,\"SEFAZ-DF, Bacen\",false",
      "3,Direito Tributário,1,Direito Tributário,Aula 00,Conceito de tributos,SEFAZ-DF,false",
      "4,Direito Tributário,2,Direito Tributário,Aula 01,Princípios tributários,SEFAZ-DF,true",
    ].join("\n");
  }

  window.AppCsv = {
    detectDelimiter,
    parseCsvRows,
    parseLessonsCsv,
    buildLessonsCsv,
    buildLogsCsv,
    getSampleCsvContent,
  };
})();
