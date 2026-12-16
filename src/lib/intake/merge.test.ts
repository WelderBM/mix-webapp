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
});

describe("isTruncationOf", () => {
  it("detecta prefixo estrito", () => {
    expect(isTruncationOf("ABC", "ABCD")).toBe(true);
    expect(isTruncationOf("ABCD", "ABCD")).toBe(false);
    expect(isTruncationOf("ABX", "ABCD")).toBe(false);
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
