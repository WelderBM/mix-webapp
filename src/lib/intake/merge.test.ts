import { describe, it, expect } from "vitest";
import { mergeIntake, isTruncationOf, splitCatalogBalloons } from "./merge";
import { analyzeNoturnoRows, rowsFromSheet, type NoturnoRow } from "./noturno";
import { readNoturnoPdf } from "./pdf";
import { applyWrites } from "./summary";
import { computeStockSync } from "./stockSync";
import { labels, line, pdf } from "@/test/noturnoPdf";
import type { IntakeItem } from "@/types/intake";

const src = (o: Partial<NoturnoRow>) =>
  analyzeNoturnoRows([
    { code: "1", ref: null, description: "CANECA BRANCA 300ML", brand: "X", stock: 5, unitCost: 2, ...o },
  ])[0];

const stored = (o: Partial<NoturnoRow>, extra: Partial<IntakeItem> = {}): IntakeItem => ({
  ...src(o),
  id: o.code ?? "1",
  status: "pendente",
  inLatestImport: true,
  ...extra,
});

describe("mergeIntake", () => {
  it("item novo entra como pendente", () => {
    const r = mergeIntake(new Map(), [src({})]);
    expect(r.created).toBe(1);
    expect(r.writes[0]).toMatchObject({ id: "1", isNew: true, data: { status: "pendente", inLatestImport: true } });
  });

  it("item igual não gera escrita", () => {
    const r = mergeIntake(new Map([["1", stored({})]]), [src({})]);
    expect(r.unchanged).toBe(1);
    expect(r.writes).toEqual([]);
  });

  it("só escreve os campos que mudaram e preserva o trabalho da atendente", () => {
    const prev = stored({}, { status: "publicado", productId: "p9" });
    const r = mergeIntake(new Map([["1", prev]]), [src({ stock: 3 })]);
    expect(r.updated).toBe(1);
    const data = r.writes[0].data;
    expect(data.stock).toBe(3);
    expect(data).not.toHaveProperty("status");
    expect(data).not.toHaveProperty("productId");
    expect(data).not.toHaveProperty("name");
  });

  it("nome cortado do PDF não sobrescreve o nome completo do Excel", () => {
    const full = "PONTA GRAFITE 0,7MM 12UN PCT C/12 TUBOS PRETO";
    const cut = "PONTA GRAFITE 0,7MM 12UN PCT C/12 TUBOS PRE";
    const r = mergeIntake(new Map([["1", stored({ description: full })]]), [src({ description: cut, stock: 9 })]);
    expect(r.writes[0].data.stock).toBe(9);
    expect(r.writes[0].data).not.toHaveProperty("name");
    expect(r.writes[0].data).not.toHaveProperty("searchText");
  });

  it("item que saiu do Noturno é marcado uma vez, sem apagar", () => {
    const existing = new Map([["1", stored({})], ["2", stored({ code: "2" })]]);
    const r = mergeIntake(existing, [src({})]);
    expect(r.missing).toBe(1);
    expect(r.writes).toContainEqual({ id: "2", isNew: false, data: { inLatestImport: false } });

    const again = mergeIntake(
      new Map([["1", stored({})], ["2", stored({ code: "2" }, { inLatestImport: false })]]),
      [src({})]
    );
    expect(again.missing).toBe(0);
  });

  it("item que volta ao Noturno é reativado", () => {
    const r = mergeIntake(new Map([["1", stored({}, { inLatestImport: false })]]), [src({})]);
    expect(r.writes[0].data).toEqual({ inLatestImport: true });
  });

  it("código repetido no arquivo conta uma vez só", () => {
    const r = mergeIntake(new Map(), [src({}), src({})]);
    expect(r.created).toBe(1);
  });
});

describe("compatibilidade canônica de códigos entre Excel e PDF (#717)", () => {
  const fullName = "PONTA GRAFITE 0,7MM 12UN PCT C/12 TUBOS PRETO";
  const cutName = "PONTA GRAFITE 0,7MM 12UN PCT C/12 TUBOS PRE";
  const pdfHeader = line(750, ["LOJA SINTÉTICA"]) + line(715, labels) + line(703, ["------"]);

  const buildSheet = (stock: number) => [
    ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
    [13734, "0-245.2.08", fullName, "VMP", stock, 0.74],
    [123456789, null, "PRODUTO NAO CADASTRADO", null, 2, 1.5],
  ];

  const buildPdf = (stockBR: string) =>
    pdf(
      pdfHeader +
        line(691, ["0013734", "0-245.2.08", cutName, "VMP", stockBR, "0,74", "35,52"]) +
        line(679, ["123456789", "", "PRODUTO NAO CADASTRADO", "", "2,000", "1,50", "3,00"]) +
        line(655, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "2,00"]),
    );

  it("reimportação PDF sobre base criada por Excel não duplica, preserva nomes completos e não esgota publicados", () => {
    const excelItems = analyzeNoturnoRows(rowsFromSheet(buildSheet(48)));
    const initial = applyWrites(new Map(), mergeIntake(new Map(), excelItems).writes);
    const published = initial.get("13734")!;
    initial.set("13734", { ...published, status: "publicado", productId: "prod-13734" });

    const pdfReport = readNoturnoPdf(buildPdf("48,000"));
    expect(pdfReport.declaredTotal).toBe(2);
    const pdfItems = analyzeNoturnoRows(pdfReport.rows);
    const merged = mergeIntake(initial, pdfItems, true);

    expect(merged.created).toBe(0);
    expect(merged.missing).toBe(0);
    expect(merged.updated).toBe(0);
    expect(merged.unchanged).toBe(2);
    expect(merged.writes).toEqual([]);

    const after = applyWrites(initial, merged.writes);
    expect(after.size).toBe(2);
    expect(after.get("13734")).toMatchObject({
      id: "13734",
      sourceCode: "13734",
      name: fullName,
      status: "publicado",
      productId: "prod-13734",
      inLatestImport: true,
    });
    expect(after.get("123456789")?.flags).toContain("placeholder");
    expect(computeStockSync(initial, after)).toEqual([]);
  });

  it("reimportação Excel sobre base criada por PDF não duplica, completa nome truncado e mantém publicados em estoque", () => {
    const pdfItems = analyzeNoturnoRows(readNoturnoPdf(buildPdf("10,000")).rows);
    const initial = applyWrites(new Map(), mergeIntake(new Map(), pdfItems).writes);
    const published = initial.get("13734")!;
    initial.set("13734", { ...published, status: "publicado", productId: "prod-13734" });

    const excelItems = analyzeNoturnoRows(rowsFromSheet(buildSheet(10)));
    const merged = mergeIntake(initial, excelItems, true);

    expect(merged.created).toBe(0);
    expect(merged.missing).toBe(0);
    expect(merged.updated).toBe(1);
    expect(merged.unchanged).toBe(1);

    const after = applyWrites(initial, merged.writes);
    expect(after.size).toBe(2);
    expect(after.get("13734")).toMatchObject({
      id: "13734",
      sourceCode: "13734",
      name: fullName,
      status: "publicado",
      productId: "prod-13734",
      inLatestImport: true,
    });
    expect(computeStockSync(initial, after)).toEqual([]);
  });
  it("reimportação PDF sobre Excel com dois nomes iguais após corte de 44 letras não gera duplicado falso nem oscila ao alternar (#774)", () => {
    const bagA = "SACO CELOFANE TRANSPARENTE 20X30CM PCT C/100 AZUL";
    const bagB = "SACO CELOFANE TRANSPARENTE 20X30CM PCT C/100 ROSA";
    const cutBag = bagA.slice(0, 44);
    expect(cutBag).toBe("SACO CELOFANE TRANSPARENTE 20X30CM PCT C/100");
    expect(bagB.slice(0, 44)).toBe(cutBag);

    const realDup = "VELA ANIVERSARIO DOURADA NUMERO 1";
    const buildSheetBags = (stockA: number) => [
      ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
      [20001, null, bagA, "VMP", stockA, 4.5],
      [20002, null, bagB, "VMP", 10, 4.5],
      [20003, null, realDup, "VMP", 8, 2.0],
      [20004, null, realDup, "VMP", 8, 2.0],
    ];
    const buildPdfBags = (stockABR: string) =>
      pdf(
        pdfHeader +
          line(691, ["0020001", "", cutBag, "VMP", stockABR, "4,50", "45,00"]) +
          line(679, ["0020002", "", cutBag, "VMP", "10,000", "4,50", "45,00"]) +
          line(667, ["0020003", "", realDup, "VMP", "8,000", "2,00", "16,00"]) +
          line(655, ["0020004", "", realDup, "VMP", "8,000", "2,00", "16,00"]) +
          line(631, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "4,00"]),
      );

    const excel1 = analyzeNoturnoRows(rowsFromSheet(buildSheetBags(10)));
    const base = applyWrites(new Map(), mergeIntake(new Map(), excel1).writes);
    expect(base.get("20001")).toMatchObject({
      name: bagA,
      suggestedStatus: "candidato",
      duplicateGroup: null,
      suggestedUnit: "pct",
      packQty: 100,
    });
    expect(base.get("20001")!.flags).not.toContain("duplicado");
    expect(base.get("20002")!.flags).not.toContain("duplicado");
    expect(base.get("20003")!.duplicateGroup).toBe(1);
    expect(base.get("20004")!.duplicateGroup).toBe(1);

    // Sem o recálculo no merge, o PDF marcaria os dois sacos como duplicado/atenção
    // e deslocaria o duplicateGroup do par real de 1 para 2.
    const pdf1Items = analyzeNoturnoRows(readNoturnoPdf(buildPdfBags("10,000")).rows);
    expect(pdf1Items[0].flags).toContain("duplicado");
    expect(pdf1Items[0].suggestedStatus).toBe("atencao");
    expect(pdf1Items[2].duplicateGroup).toBe(2);

    // PDF sobre Excel: zero escritas espúrias, sem duplicado falso e grupo real intacto.
    const mergedPdf1 = mergeIntake(base, pdf1Items, true);
    expect(mergedPdf1.writes).toEqual([]);
    expect(mergedPdf1.updated).toBe(0);
    expect(mergedPdf1.unchanged).toBe(4);

    // Alternar Excel → PDF → Excel mantém tudo estável sem escritas.
    const afterPdf1 = applyWrites(base, mergedPdf1.writes);
    const mergedExcelAgain = mergeIntake(afterPdf1, excel1, true);
    expect(mergedExcelAgain.writes).toEqual([]);
    expect(mergedExcelAgain.unchanged).toBe(4);

    // Quando o estoque muda de fato no PDF (10 → 1), grava só o que mudou de verdade
    // sem contaminar com duplicado falso, e o Excel seguinte com o mesmo estoque dá 0 escritas.
    const pdfStockChange = analyzeNoturnoRows(readNoturnoPdf(buildPdfBags("1,000")).rows);
    const mergedStockChange = mergeIntake(afterPdf1, pdfStockChange, true);
    expect(mergedStockChange.updated).toBe(1);
    expect(mergedStockChange.unchanged).toBe(3);
    expect(mergedStockChange.writes[0].id).toBe("20001");
    expect(mergedStockChange.writes[0].data).not.toHaveProperty("name");
    expect(mergedStockChange.writes[0].data).not.toHaveProperty("duplicateGroup");
    expect(mergedStockChange.writes[0].data).not.toHaveProperty("suggestedStatus");
    const afterStockChange = applyWrites(afterPdf1, mergedStockChange.writes);
    expect(afterStockChange.get("20001")!.stock).toBe(1);
    expect(afterStockChange.get("20001")!.flags).toContain("estoque_unico");
    expect(afterStockChange.get("20001")!.flags).not.toContain("duplicado");
    expect(afterStockChange.get("20001")!.suggestedStatus).toBe("candidato");
    expect(afterStockChange.get("20002")!.duplicateGroup).toBeNull();
    expect(afterStockChange.get("20003")!.duplicateGroup).toBe(1);

    const excelSynced = analyzeNoturnoRows(rowsFromSheet(buildSheetBags(1)));
    expect(mergeIntake(afterStockChange, excelSynced, true).writes).toEqual([]);
  });

  it("item único com nome cortado preserva flags, status, prioridade e sugestões derivados do nome completo (#774)", () => {
    const paperFull = "PAPEL DECORADO CORACAO VERMELHO 48X60CM PCT C/10 SEDA";
    const tapeFull = "FITA ESPECIAL PREMIUM ALTO BRILHO LARGURA 40 DE EMP";
    const boxFull = "CAIXA PRESENTE RIGIDA TAMPA TRANSPARENTE NATAL";

    const paperCut = paperFull.slice(0, 44);
    const tapeCut = tapeFull.slice(0, 44);
    const boxCut = boxFull.slice(0, 44);

    const excelItems = analyzeNoturnoRows([
      { code: "30001", ref: null, description: paperFull, brand: "VMP", stock: 12, unitCost: 3 },
      { code: "30002", ref: null, description: tapeFull, brand: "VMP", stock: 12, unitCost: 3 },
      { code: "30003", ref: null, description: boxFull, brand: "VMP", stock: 12, unitCost: 3 },
    ]);
    const base = applyWrites(new Map(), mergeIntake(new Map(), excelItems).writes);

    expect(base.get("30001")).toMatchObject({
      suggestedCategoryKey: "papeis",
      suggestedSubcategory: "Seda",
      suggestedUnit: "pct",
      packQty: 10,
      packEvidence: "PCT C/10",
    });
    expect(base.get("30002")).toMatchObject({
      suggestedType: "STANDARD_ITEM",
      suggestedUnit: "un",
      isCoreFamily: false,
      suggestedCategoryKey: "material escolar",
      suggestedSubcategory: "Fitas adesivas",
    });
    expect(base.get("30003")!.flags).toContain("datado");
    expect(base.get("30003")!.suggestedStatus).toBe("atencao");

    const pdfItems = analyzeNoturnoRows([
      { code: "30001", ref: null, description: paperCut, brand: "VMP", stock: 12, unitCost: 3 },
      { code: "30002", ref: null, description: tapeCut, brand: "VMP", stock: 12, unitCost: 3 },
      { code: "30003", ref: null, description: boxCut, brand: "VMP", stock: 12, unitCost: 3 },
    ]);
    // Confirma que a análise isolada do nome cortado de fato diverge nos derivados.
    expect(pdfItems[0].suggestedSubcategory).toBeNull();
    expect(pdfItems[0].suggestedUnit).toBe("un");
    expect(pdfItems[1].suggestedType).toBe("RIBBON");
    expect(pdfItems[1].suggestedUnit).toBe("m");
    expect(pdfItems[2].flags).not.toContain("datado");
    expect(pdfItems[2].suggestedStatus).toBe("candidato");

    const merged = mergeIntake(base, pdfItems, true);
    expect(merged.writes).toEqual([]);
    expect(merged.updated).toBe(0);
    expect(merged.unchanged).toBe(3);

    // Item único isolado (batch de tamanho 1) também mantém derivados intactos.
    const singleBase = new Map([["30001", base.get("30001")!]]);
    const singleMerged = mergeIntake(singleBase, [pdfItems[0]], true);
    expect(singleMerged.writes).toEqual([]);
    expect(singleMerged.unchanged).toBe(1);
  });
});

describe("isTruncationOf", () => {
  it("detecta prefixo estrito não vazio", () => {
    expect(isTruncationOf("ABC", "ABCD")).toBe(true);
    expect(isTruncationOf("ABCD", "ABCD")).toBe(false);
    expect(isTruncationOf("ABX", "ABCD")).toBe(false);
    expect(isTruncationOf("", "ABCD")).toBe(false);
  });
});

describe("balões do catálogo (#259)", () => {
  const latex = { description: "BALAO 9 LISO C/ 50 VERDE FOLHA" };
  const coracao = { description: "BALAO METAL C25 CM CORACAO AZUL CROMO" };

  it("balão de tipo do catálogo entra como 'No catálogo'; formato entra pendente", () => {
    const r = mergeIntake(new Map(), [src({ ...latex, code: "1" }), src({ ...coracao, code: "2" })]);
    expect(r.writes.find((w) => w.id === "1")!.data).toMatchObject({ status: "catalogo", catalogChecked: true });
    expect(r.writes.find((w) => w.id === "2")!.data).toMatchObject({ status: "pendente" });
  });

  it("pendente antigo sai da fila uma vez; devolvido à mão continua pendente", () => {
    const antigo = stored(latex);
    const r1 = mergeIntake(new Map([["1", antigo]]), [src(latex)]);
    expect(r1.writes[0].data).toMatchObject({ status: "catalogo", catalogChecked: true });

    const devolvido = stored(latex, { status: "pendente", catalogChecked: true });
    const r2 = mergeIntake(new Map([["1", devolvido]]), [src(latex)]);
    expect(r2.writes).toEqual([]);
  });

  it("temático que estava 'No catálogo' (regra antiga) volta para a fila", () => {
    const tema = { description: "BALAO 9 TEMA BOLINHA C/25 VERMELHO/BRANCO" };
    const antigo = stored(tema, { status: "catalogo", catalogChecked: true });
    expect(mergeIntake(new Map([["1", antigo]]), [src(tema)]).writes[0].data).toMatchObject({ status: "pendente" });
  });

  it("publicado ou pulado: status nunca muda, só fica marcado como verificado", () => {
    const pulado = stored(latex, { status: "pulado" });
    expect(mergeIntake(new Map([["1", pulado]]), [src(latex)]).writes[0].data).toEqual({ catalogChecked: true });
    const pub = stored(latex, { status: "publicado", catalogChecked: true });
    expect(mergeIntake(new Map([["1", pub]]), [src(latex)]).writes).toEqual([]);
  });
});

describe("fila: balão do catálogo nunca como produto", () => {
  it("pendente do catálogo sai da lista; formato/temático e já publicado ficam", () => {
    const b = (name: string, status: IntakeItem["status"] = "pendente") => ({ family: "BALAO", name, status });
    const liso = b("BALAO 9 LISO C/ 50 ROXO UVA");
    const coracao = b("BALAO METAL CORACAO 18 VERMELHO");
    const antigo = b("BALAO 9 LISO C/ 50 VERDE BANDEIRA", "publicado");
    const { queue, balloons } = splitCatalogBalloons([liso, coracao, antigo]);
    expect(balloons).toEqual([liso]);
    expect(queue).toEqual([coracao, antigo]);
  });
});
