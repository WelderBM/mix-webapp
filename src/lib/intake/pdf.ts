import { unzlibSync } from "fflate";
import { canonicalNoturnoCode, type NoturnoRow } from "./noturno";

export interface PdfReport {
  rows: NoturnoRow[];
  rejected: { page: number; line: number; reason: string }[];
  declaredTotal?: number;
}

const header = ["CODIGO", "REFERENCIA", "DESCRICAO DO PRODUTO", "MARCA", "ESTOQUE", "CUSTO UNIT", "CUSTO TOTAL"];
const decoder = new TextDecoder("windows-1252");
const invalid = "Cabeçalho do Noturno não encontrado. Use o PDF Cadastro de Produto com estoque do RDPrint.";

function numberBR(value: string) {
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(value)) return NaN;
  return Number(value.replaceAll(".", "").replace(",", "."));
}

// RDPrint usa um bloco BT/Td/Tj/ET por campo. A coordenada X separa
// inclusive nomes que encostam na marca e colunas opcionais ausentes.
function readPage(content: string, page: number, report: PdfReport) {
  const lines = new Map<number, Map<number, string>>();
  const field = /([\d.]+)\s+([\d.]+)\s+Td\s*\(((?:\\.|[^\\)])*)\)\s*Tj/g;
  for (const [, x, y, literal] of content.matchAll(field)) {
    const line = lines.get(+y) ?? new Map<number, string>();
    line.set(+x, literal.replace(/\\([()\\]|[0-7]{1,3})/g, (_, v: string) =>
      v.length === 1 && !/\d/.test(v) ? v : decoder.decode(Uint8Array.of(parseInt(v, 8))),
    ).trim());
    lines.set(+y, line);
  }

  let columns: number[] | undefined;
  let line = 0;
  for (const [y, fields] of [...lines].sort(([a], [b]) => b - a)) {
    line++;
    const cells = [...fields].sort(([a], [b]) => a - b);
    const first = cells[0][1];
    if (header.every((label, i) => cells[i]?.[1].replace(/:$/, "") === label)) {
      columns = cells.map(([x]) => x);
      continue;
    }
    if (!columns || /^-+$/.test(first)) continue;
    if (first.startsWith("QUANTIDADE DE PRODUTOS CADASTRADOS")) {
      const count = numberBR(cells[1]?.[1] ?? "");
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Total de produtos inválido no PDF.");
      report.declaredTotal = count;
      continue;
    }
    if (/^TOTAL (DE ITENS ESTOCADO|DO CUSTO DO ESTOQUE)/.test(first)) continue;
    // Rodapé de impressão do RDPrint na margem inferior.
    if (y <= 55) continue;

    // Números são alinhados à direita e podem começar antes do título.
    const values = header.map(() => "");
    let unexpected = false;
    for (const [x, text] of cells) {
      const index = columns.findLastIndex((start, i) => x >= start - (i >= 4 ? 16 : 1));
      if (index < 0 || values[index]) unexpected = true;
      else values[index] = text;
    }
    const [code, ref, description, brand, qty, cost, total] = values;
    const stock = numberBR(qty);
    const unitCost = numberBR(cost);
    let reason = "";
    if (unexpected) reason = "Colunas inesperadas";
    else if (!/^(?:\d{7}|\d{9})$/.test(code)) reason = "Código inválido";
    else if (!description) reason = "Descrição vazia";
    else if (!Number.isFinite(stock)) reason = "Estoque inválido";
    else if (!Number.isFinite(unitCost)) reason = "Custo unitário inválido";
    else if (!Number.isFinite(numberBR(total))) reason = "Custo total inválido";
    if (reason) report.rejected.push({ page, line, reason });
    else report.rows.push({
      code: canonicalNoturnoCode(code),
      ref: ref || null,
      description,
      brand: brand || null,
      stock,
      unitCost,
    });
  }
  if (!columns) throw new Error(invalid + " Página " + page + ".");
}

// Subconjunto RDPrint: um stream FlateDecode por página, em ordem de impressão.
export function readNoturnoPdf(bytes: Uint8Array): PdfReport {
  if (bytes.length > 16_000_000) throw new Error("PDF maior que 16 MB.");
  const source = decoder.decode(bytes);
  if (!source.startsWith("%PDF-")) throw new Error(invalid);
  const streams = /\/Filter\s*(?:\[\s*)?\/FlateDecode\s*\]?\s*>>\s*stream\r?\n/g;
  const report: PdfReport = { rows: [], rejected: [] };
  const buffer = new Uint8Array(256 * 1024);
  let page = 0;
  while (streams.exec(source)) {
    const start = streams.lastIndex;
    const end = source.indexOf("endstream", start);
    if (end < 0 || ++page > 500) throw new Error("PDF incompleto ou grande demais.");
    streams.lastIndex = end + 9;
    let data: Uint8Array;
    try {
      data = unzlibSync(bytes.subarray(start, end), { out: buffer });
    } catch {
      throw new Error("Falha ao descompactar a página " + page + ".");
    }
    if (data.length >= buffer.length) throw new Error("Página muito grande no PDF.");
    readPage(decoder.decode(data), page, report);
  }
  if (!page) throw new Error(invalid);
  return report;
}
