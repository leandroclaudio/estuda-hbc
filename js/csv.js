/**
 * Leitura e geração de arquivos CSV para importação de aulas.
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
   * Converte CSV com colunas (matéria, aula, tópico) em lista estruturada de aulas.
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

    const headers = rows[0].map((h) => AppUtils.normalizeText(h));
    const idxMateria = headers.findIndex((h) => h === "materia" || h === "disciplina");
    const idxAula = headers.findIndex((h) => h === "aula" || h === "titulo" || h === "nome");
    const idxTopico = headers.findIndex((h) => h === "topico" || h === "assunto" || h === "conteudo");

    if (idxMateria === -1 || idxAula === -1) {
      throw new Error(
        'Cabeçalho inválido. Inclua as colunas "matéria", "aula" e "tópico" separadas por ponto e vírgula (;).'
      );
    }

    const lessons = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const materia = (row[idxMateria] || "").trim();
      const aula = (row[idxAula] || "").trim();
      const topico = idxTopico !== -1 ? (row[idxTopico] || "").trim() : "";

      if (!materia || !aula) continue;

      lessons.push({
        id: AppUtils.generateId("aula"),
        materia,
        aula,
        topico,
        concluida: false,
        order: lessons.length,
      });
    }

    if (lessons.length === 0) {
      throw new Error("Nenhuma aula válida encontrada nas linhas do CSV.");
    }

    return lessons;
  }

  /**
   * Retorna conteúdo de um CSV modelo com separador ponto e vírgula (;).
   */
  function getSampleCsvContent() {
    return [
      "matéria;aula;tópico",
      "Língua Portuguesa;Aula 01;Interpretação de textos e tipologias",
      "Língua Portuguesa;Aula 02;Morfologia e classes de palavras",
      "Língua Portuguesa;Aula 03;Concordância verbal e nominal",
      "Direito Constitucional;Aula 01;Princípios fundamentais e direitos individuais",
      "Direito Constitucional;Aula 02;Organização do Estado e Poder Executivo",
      "Direito Administrativo;Aula 01;Regime jurídico e princípios da Administração",
      "Direito Administrativo;Aula 02;Atos administrativos e poderes",
      "Raciocínio Lógico;Aula 01;Proposições e tabela-verdade",
    ].join("\n");
  }

  window.AppCsv = {
    detectDelimiter,
    parseCsvRows,
    parseLessonsCsv,
    getSampleCsvContent,
  };
})();
