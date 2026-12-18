import { describe, it, expect } from "vitest";
import type { IntakeFlag } from "@/types/intake";
import {
  analyzeNoturnoRows,
  canonicalNoturnoCode,
  rowsFromSheet,
  priorityScore,
  normalizeText,
  toNoturnoRow,
  type NoturnoRow,
} from "./noturno";

const row = (o: Partial<NoturnoRow>): NoturnoRow => ({
  code: "12345",
  ref: null,
  description: "PRODUTO TESTE QUALQUER",
  brand: "MARCA",
  stock: 5,
  unitCost: 2,
  ...o,
});

describe("rowsFromSheet", () => {
  it("acha o cabeçalho depois das linhas de endereço e lê as colunas", () => {
    const sheet = [
      ["MIX NOVIDADES"],
      ["RUA X, 945"],
      [],
      ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
      [13734, "0-245.2.08", " PONTA GRAFITE 0,7MM", "VMP", 48, 0.74],
      [null, null, null, null, null, null],
    ];
    expect(rowsFromSheet(sheet)).toEqual([
      { code: "13734", ref: "0-245.2.08", description: " PONTA GRAFITE 0,7MM", brand: "VMP", stock: 48, unitCost: 0.74 },
    ]);
  });

  it("aceita número pt-BR em texto", () => {
    const sheet = [
      ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
      ["1", "", "X", "", "5.933,000", "1,49"],
    ];
    const [r] = rowsFromSheet(sheet);
    expect(r.stock).toBe(5933);
    expect(r.unitCost).toBe(1.49);
    expect(r.ref).toBeNull();
  });

  it("normaliza código numérico com zeros à esquerda preservando 9 dígitos e não numéricos", () => {
    expect(canonicalNoturnoCode("0013734")).toBe("13734");
    expect(canonicalNoturnoCode(" 0000421 ")).toBe("421");
    expect(canonicalNoturnoCode("0000000")).toBe("0");
    expect(canonicalNoturnoCode("123456789")).toBe("123456789");
    expect(canonicalNoturnoCode("AB-1")).toBe("AB-1");
    expect(canonicalNoturnoCode("00A-1")).toBe("00A-1");

    const sheet = [
      ["ID_PRODUTO", "REFORIGINAL", "DESCRICAO", "MARCA", "ESTOQUE", "CUSTOBASE"],
      ["0013734", "", "ITEM ZERO PADDED", "", 2, 1],
      [123456789, "", "ITEM LONGO", "", 1, 1],
      ["AB-1", "", "ITEM ALFANUM", "", 1, 1],
    ];
    expect(rowsFromSheet(sheet).map((r) => r.code)).toEqual(["13734", "123456789", "AB-1"]);
  });

  it("erro claro quando o arquivo não é o export do Noturno", () => {
    expect(() => rowsFromSheet([["NOME", "PRECO"]])).toThrow(/Cabeçalho do Noturno/);
  });
});

describe("analyzeNoturnoRows", () => {
  it("limpa espaços do nome e monta texto de busca sem acento", () => {
    const [a] = analyzeNoturnoRows([row({ description: "  AGULHA  PONTA DUPLA  ", brand: "CÍRCULO", code: "777", ref: "AB-1" })]);
    expect(a.name).toBe("AGULHA PONTA DUPLA");
    expect(a.family).toBe("AGULHA");
    expect(a.searchText).toBe("agulha ponta dupla 777 ab-1 circulo");
  });

  it("fita de laço vira RIBBON por metro na categoria fitas", () => {
    const [a] = analyzeNoturnoRows([row({ description: "FITA CETIM N.5 VERMELHA" })]);
    expect(a.suggestedType).toBe("RIBBON");
    expect(a.suggestedUnit).toBe("m");
    expect(a.suggestedCategoryKey).toBe("fitas");
    expect(a.suggestedSubcategory).toBe("Cetim e tecido");
  });

  it("fita adesiva NÃO é fita de laço", () => {
    const [a] = analyzeNoturnoRows([row({ description: "FITA ADESIVA 38MIC 48X100" })]);
    expect(a.suggestedType).toBe("STANDARD_ITEM");
    expect(a.suggestedUnit).toBe("un");
    // #232: fita adesiva vai para Material Escolar › Fitas adesivas.
    expect(a.suggestedCategoryKey).toBe("material escolar");
    expect(a.suggestedSubcategory).toBe("Fitas adesivas");
    expect(a.isCoreFamily).toBe(false);
  });

  it("fita de embalagem/larga/microporosa não é fita de laço", () => {
    for (const d of ["FITA LARGA MARROM 48X40", "FITA MICROPOROSA P/ CILIOS", "FITA 48MMX40MM DE EMP. TRANSPARENTE"]) {
      expect(analyzeNoturnoRows([row({ description: d })])[0].suggestedType).toBe("STANDARD_ITEM");
    }
    expect(analyzeNoturnoRows([row({ description: "FITA CETIM LARGA ROXO" })])[0].suggestedType).toBe("RIBBON");
  });

  it("fita de laço conta como núcleo da loja", () => {
    const [a] = analyzeNoturnoRows([row({ description: "FITA MAXI TRUE LOVE 32MMX100M VERMELHO" })]);
    expect(a.isCoreFamily).toBe(true);
  });

  it("estoque fracionado sugere venda por metro", () => {
    const [a] = analyzeNoturnoRows([row({ description: "TNT BRANCO ROLO", stock: 12.5 })]);
    expect(a.flags).toContain("estoque_fracionario");
    expect(a.suggestedUnit).toBe("m");
  });

  it("fita com estoque fora de múltiplo do rolo: provável rolo aberto (#436)", () => {
    const [a, b, c] = analyzeNoturnoRows([
      row({ code: "11", description: "FITA DEC CETIM C/H EU TE AMO ROSE 21,5MMX10M", stock: 22.47 }),
      row({ code: "12", description: "FITA MAXI 32MMX100M LILAS", stock: 3 }),
      row({ code: "13", description: "TNT BRANCO ROLO", stock: 12.5 }),
    ]);
    expect(a.flags).toContain("rolo_aberto");
    expect(b.flags).not.toContain("rolo_aberto");
    expect(c.flags).not.toContain("rolo_aberto"); // não é fita
  });

  it("canoniza marca com grafia variante", () => {
    const [a] = analyzeNoturnoRows([row({ brand: "BELO CHARME" })]);
    expect(a.brand).toBe("BELLO CHARME");
    expect(a.brandRaw).toBe("BELO CHARME");
    expect(a.flags).toContain("marca_variante");
  });

  it("marca duplicados com o mesmo grupo", () => {
    const res = analyzeNoturnoRows([
      row({ code: "1", description: "CANECA BRANCA 300ML" }),
      row({ code: "2", description: "CANECA  BRANCA 300ML" }),
      row({ code: "3", description: "CANECA AZUL 300ML" }),
    ]);
    expect(res[0].duplicateGroup).toBe(res[1].duplicateGroup);
    expect(res[0].duplicateGroup).not.toBeNull();
    expect(res[2].duplicateGroup).toBeNull();
  });

  it("datado de ano passado é marcado, do ano corrente não", () => {
    const [old, cur] = analyzeNoturnoRows([
      row({ code: "1", description: "AGENDA 2024 FLORAL" }),
      row({ code: "2", description: "AGENDA 2026 FLORAL" }),
    ]);
    expect(old.flags).toContain("datado");
    expect(cur.flags).not.toContain("datado");
  });

  it("perecível marcado, mas pelúcia de bombom não", () => {
    const [choc, plush] = analyzeNoturnoRows([
      row({ code: "1", description: "CHOCOLATE AO LEITE 90G" }),
      row({ code: "2", description: "PELUCIA URSO BOMBOM" }),
    ]);
    expect(choc.flags).toContain("perecivel");
    expect(plush.flags).not.toContain("perecivel");
  });

  it("EAN válido é aproveitado; inválido bloqueia", () => {
    const [ok, bad] = analyzeNoturnoRows([
      row({ code: "1", ref: "7891000315507" }),
      row({ code: "2", ref: "7891000315508" }),
    ]);
    expect(ok.ean).toBe("7891000315507");
    expect(ok.flags).not.toContain("sem_ean");
    expect(bad.ean).toBeNull();
    expect(bad.suggestedStatus).toBe("bloqueado");
  });

  it("registro coringa fica bloqueado", () => {
    const [a] = analyzeNoturnoRows([row({ code: "99999999", description: "PRODUTO NAO CADASTRADO" })]);
    expect(a.flags).toContain("placeholder");
    expect(a.suggestedStatus).toBe("bloqueado");
  });
});

describe("priorityScore", () => {
  const base = { isCoreFamily: false, flags: [] as IntakeFlag[], stock: 1, unitCost: 0 };

  it("núcleo da loja vem antes de fora do núcleo", () => {
    expect(priorityScore({ ...base, isCoreFamily: true })).toBeGreaterThan(
      priorityScore({ ...base, stock: 100, unitCost: 10 })
    );
  });

  it("mais dinheiro parado em estoque sobe", () => {
    expect(priorityScore({ ...base, stock: 50, unitCost: 10 })).toBeGreaterThan(
      priorityScore({ ...base, stock: 2, unitCost: 1 })
    );
  });

  it("descartável (datado/obsoleto/perecível) afunda mesmo no núcleo", () => {
    expect(priorityScore({ ...base, isCoreFamily: true, flags: ["datado"] })).toBeLessThan(
      priorityScore({ ...base })
    );
  });
});

describe("toNoturnoRow", () => {
  it("é idempotente ao reanalisar um lote heterogêneo (#774)", () => {
    const original = analyzeNoturnoRows([
      row({ code: "0013734", ref: "7891000315507", description: "  SACO  CELOFANE 20X30 PCT C/100  ", brand: "BELO CHARME", stock: 12, unitCost: 3.5 }),
      row({ code: "13735", ref: null, description: "CANECA BRANCA 300ML", brand: null, stock: 1, unitCost: 2 }),
      row({ code: "13736", ref: null, description: "CANECA BRANCA 300ML", brand: "X", stock: 4, unitCost: 2 }),
      row({ code: "13737", ref: null, description: "FITA DEC CETIM C/H EU TE AMO ROSE 21,5MMX10M", brand: "X", stock: 22.47, unitCost: 1.8 }),
    ]);

    const reanalyzed = analyzeNoturnoRows(original.map((item) => toNoturnoRow(item)));
    expect(reanalyzed).toEqual(original);
  });

  it("permite substituir descrição cortada pela completa e recalcular derivados (#774)", () => {
    const full = "PAPEL DECORADO CORACAO VERMELHO 48X60CM PCT C/10 SEDA";
    const cut = full.slice(0, 44);
    const [fromCut] = analyzeNoturnoRows([row({ code: "501", description: cut, stock: 7, unitCost: 4 })]);
    const [fromFull] = analyzeNoturnoRows([row({ code: "501", description: full, stock: 7, unitCost: 4 })]);

    expect(fromCut.suggestedSubcategory).toBeNull();
    expect(fromCut.suggestedUnit).toBe("un");

    const [recalculated] = analyzeNoturnoRows([toNoturnoRow(fromCut, full)]);
    expect(recalculated).toEqual(fromFull);
  });
});

describe("normalizeText", () => {
  it("remove acento, caixa e espaços extras", () => {
    expect(normalizeText("  Balão  ROXO ")).toBe("balao roxo");
  });
});
