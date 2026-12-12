import { describe, expect, it } from "vitest";
import type { Product } from "@/types";
import {
  balloonSizeAmbiguityReason,
  balloonSizeApprovalStale,
  balloonSizePendingStillValid,
  balloonSizePlan,
  balloonSizeRowChecked,
  balloonSizeRowKey,
  balloonSizeSeedApprovals,
  balloonSizeWriteDecision,
  needsBalloonSize,
  type BalloonSizeApprovals,
  type IntakeBalloonSource,
} from "./balloonSizePlan";

const balao = (id: string, name: string, sourceCode?: string, extra: Partial<Product> = {}) =>
  ({ id, name, type: "STANDARD_ITEM", ...(sourceCode != null ? { sourceCode } : {}), ...extra }) as Product;

const noturno = (name: string, family: string | null = "BALAO"): IntakeBalloonSource => ({ name, family });

describe("balloonSizePlan (#455)", () => {
  it("propõe a medida pelo nome do Noturno, com o nome como evidência", () => {
    const plan = balloonSizePlan([balao("a", "Balão Metalizado Rosê nº 2", "10")], {
      "10": noturno("BALAO METALIZADO 1640 CM ROSE 2"),
    });
    expect(plan).toEqual([
      {
        id: "a",
        name: "Balão Metalizado Rosê nº 2",
        sourceCode: "10",
        sourceName: "BALAO METALIZADO 1640 CM ROSE 2",
        sizeLabel: "40 cm",
        ambiguous: true,
        ambiguityReason: "números colados no nome do Noturno",
      },
    ]);
  });

  it("polegada válida e faixa colada no C", () => {
    const plan = balloonSizePlan(
      [balao("a", "Balão liso roxo", "1"), balao("b", "Balão metal prata nº 0", "2")],
      { "1": noturno("BALAO 9 LISO C/50 ROXO"), "2": noturno("BALAO METAL C70-75 CM N.0 PRATA") }
    );
    expect(plan.map((r) => [r.id, r.sourceCode, r.sizeLabel, r.ambiguous])).toEqual([
      ["a", "1", '9"', true],
      ["b", "2", "70–75 cm", true],
    ]);
  });

  it("fica de fora: já tem tamanho, grupo, sem código, família errada, sem item no Noturno", () => {
    const intake = {
      "1": noturno("BALAO 9 LISO C/50 ROXO"),
      "2": noturno("BALAO 9 LISO C/50 ROXO"),
      "3": noturno("FITA CETIM 9 MM", "FITA"),
    };
    const plan = balloonSizePlan(
      [
        balao("label", "Já tem", "1", { balloonSizeLabel: '9"' }),
        balao("vazio", "Label vazio também conta como preenchido", "1", { balloonSizeLabel: "" }),
        balao("grupo", "Grupo", "2", {
          variants: [{ id: "v", type: "Cor", name: "Roxo", inStock: true }] as Product["variants"],
        }),
        balao("sem", "Sem código"),
        balao("codvazio", "Código vazio", ""),
        balao("fita", "Fita", "3"),
        balao("orfao", "Sem item na fila", "99"),
      ],
      intake
    );
    expect(plan).toEqual([]);
  });

  it.each(["BALAO LISO BRANCO 50 UN", "BALAO LATEX ROXO 25 UNID", "BALAO 50 UND ROXO", "BALAO TEMATICO LEAO"])(
    "sem medida confiável não entra: %s",
    (name) => {
      expect(balloonSizePlan([balao("a", "Balão", "1")], { "1": noturno(name) })).toEqual([]);
    }
  );

  it("ordena por nome e, empatado, por id", () => {
    const intake = { "1": noturno("BALAO 9 LISO C/50 ROXO") };
    const plan = balloonSizePlan(
      [balao("z", "Balão B", "1"), balao("y", "Balão A", "1"), balao("x", "Balão B", "1")],
      intake
    );
    expect(plan.map((r) => r.id)).toEqual(["y", "x", "z"]);
  });

  it("rodar de novo sobre o resultado aplicado não propõe nada", () => {
    const products = [balao("a", "Balão liso roxo", "1"), balao("b", "Balão metal", "2")];
    const intake = { "1": noturno("BALAO 9 LISO C/50 ROXO"), "2": noturno("BALAO METAL C70-75 CM N.0 PRATA") };
    const plan = balloonSizePlan(products, intake);
    const sizes = new Map(plan.map((r) => [r.id, r.sizeLabel]));
    const applied = products.map((p) => {
      const s = sizes.get(p.id);
      return s != null ? { ...p, balloonSizeLabel: s } : p;
    });
    expect(plan).toHaveLength(2);
    expect(balloonSizePlan(applied, intake)).toEqual([]);
  });

  it("needsBalloonSize filtra o que vale buscar no Noturno", () => {
    expect(needsBalloonSize(balao("a", "x", "1"))).toBe(true);
    expect(needsBalloonSize(balao("a", "x", "1", { balloonSizeLabel: '9"' }))).toBe(false);
    expect(needsBalloonSize(balao("a", "x", "1", { variants: [] }))).toBe(true);
    expect(needsBalloonSize(balao("a", "x"))).toBe(false);
    expect(needsBalloonSize(balao("a", "x", "1", { type: "RIBBON" }))).toBe(false);
  });

  describe("ambiguidade da proposta", () => {
    it("medida explícita simples (40 CM ou polegada com unidade) não é ambígua", () => {
      const plan = balloonSizePlan(
        [
          balao("a", "Balão Coração Vermelho", "10"),
          balao("b", "Balão Liso Roxo 9 pol", "11"),
          balao("c", 'Balão Liso Azul 9"', "12"),
        ],
        {
          "10": noturno("BALAO CORACAO 40 CM VERMELHO"),
          "11": noturno("BALAO 9 POL LISO C/50 ROXO"),
          "12": noturno('BALAO 9" LISO C/50 AZUL'),
        }
      );
      expect(plan).toEqual([
        {
          id: "a",
          name: "Balão Coração Vermelho",
          sourceCode: "10",
          sourceName: "BALAO CORACAO 40 CM VERMELHO",
          sizeLabel: "40 cm",
          ambiguous: false,
        },
        {
          id: "c",
          name: 'Balão Liso Azul 9"',
          sourceCode: "12",
          sourceName: 'BALAO 9" LISO C/50 AZUL',
          sizeLabel: '9"',
          ambiguous: false,
        },
        {
          id: "b",
          name: "Balão Liso Roxo 9 pol",
          sourceCode: "11",
          sourceName: "BALAO 9 POL LISO C/50 ROXO",
          sizeLabel: '9"',
          ambiguous: false,
        },
      ]);
    });

    it("marca como ambígua: inferida sem unidade, faixa e composto colado (1640 / 16 40CM)", () => {
      expect(balloonSizeAmbiguityReason("BALAO 9 LISO C/50 ROXO", '9"')).toBe(
        "medida inferida sem unidade no Noturno"
      );
      expect(balloonSizeAmbiguityReason("BALAO METAL C70-75 CM N.0 PRATA", "70–75 cm")).toBe(
        "faixa de medidas, não um tamanho único"
      );
      expect(balloonSizeAmbiguityReason("BALAO METALIZADO 1640 CM ROSE 2", "40 cm")).toBe(
        "números colados no nome do Noturno"
      );
      expect(balloonSizeAmbiguityReason("BALAO METALIZADO 16 40CM ROSE 2", "40 cm")).toBe(
        "números colados no nome do Noturno"
      );
      expect(balloonSizeAmbiguityReason("BALAO CORACAO 40 CM VERMELHO", "40 cm")).toBeUndefined();
    });

    it('"C70 CM" (C colado ao número) conta como unidade explícita, igual ao parser', () => {
      expect(balloonSizeAmbiguityReason("BALAO METAL C70 CM N.0 PRATA", "70 cm")).toBeUndefined();
      expect(balloonSizeAmbiguityReason("BALAO METAL C70CM N.0 PRATA", "70 cm")).toBeUndefined();
    });

    // Caminho real: proposta pelo parser da publicação (balloonSizeForSpec),
    // classificação pelo plano. Nenhuma destas pode entrar marcada em massa.
    it.each([
      ["BALAO CORACAO 40 CM 70 CM VERMELHO", "40 cm", "nome do Noturno traz outra medida (70 cm)"],
      ["BALAO CORACAO 40 CM,70 CM VERMELHO", "40 cm", "nome do Noturno traz outra medida (70 cm)"],
      ["BALAO CORACAO 40 X 70 CM VERMELHO", "70 cm", "mais de uma medida junta no nome do Noturno (40 x 70 cm)"],
      ["BALAO CORACAO 40/70 CM VERMELHO", "70 cm", "mais de uma medida junta no nome do Noturno (40 x 70 cm)"],
      ["BALAO CORACAO 40 A 70 CM VERMELHO", "70 cm", "mais de uma medida junta no nome do Noturno (40 x 70 cm)"],
      ["BALAO CORACAO 40, 70 CM VERMELHO", "70 cm", "mais de uma medida junta no nome do Noturno (40 x 70 cm)"],
      ["BALAO 9 POL 23CM LISO ROXO", "23 cm", 'nome do Noturno traz outra medida (9")'],
    ])("medidas conflitantes no Noturno ficam ambíguas: %s", (sourceName, sizeLabel, reason) => {
      const [row] = balloonSizePlan([balao("a", "Balão Coração", "10")], { "10": noturno(sourceName) });
      expect(row).toMatchObject({ sizeLabel, ambiguous: true, ambiguityReason: reason });
      expect(balloonSizeRowChecked(row, undefined)).toBe(false);
    });

    it("medida zero nunca vira proposta (00 CM)", () => {
      expect(
        balloonSizePlan([balao("a", "Balão Coração", "10")], { "10": noturno("BALAO CORACAO 00 CM VERMELHO") })
      ).toEqual([]);
    });

    it("faixa no nome atual do produto também deixa ambígua (7–9 pol)", () => {
      const [row] = balloonSizePlan([balao("a", "Balão 7–9 pol Roxo", "10")], {
        "10": noturno("BALAO 9 POL LISO C/50 ROXO"),
      });
      expect(row).toMatchObject({
        sizeLabel: '9"',
        ambiguous: true,
        ambiguityReason: 'nome atual traz mais de uma medida (7–9")',
      });
    });

    it("preserva casos seguros: medida simples repetida, decimal e C70 CM", () => {
      expect(balloonSizeAmbiguityReason("BALAO CORACAO 40 CM VERMELHO 40CM", "40 cm")).toBeUndefined();
      expect(balloonSizeAmbiguityReason("BALAO 6,5 POL LISO ROXO", '6,5"')).toBeUndefined();
      expect(balloonSizeAmbiguityReason("BALAO 6.5 POL LISO ROXO", '6,5"')).toBeUndefined();
      const plan = balloonSizePlan(
        [balao("a", "Balão Coração", "10"), balao("b", "Balão Metal", "11"), balao("c", "Balão Metal 70 cm", "12")],
        {
          "10": noturno("BALAO CORACAO 40 CM VERMELHO"),
          "11": noturno("BALAO METAL C70 CM N.0 PRATA"),
          "12": noturno("BALAO METAL C70 CM N.0 PRATA"),
        }
      );
      expect(plan.map((r) => [r.id, r.sizeLabel, r.ambiguous])).toEqual([
        ["a", "40 cm", false],
        ["b", "70 cm", false],
        ["c", "70 cm", false],
      ]);
    });

    it("o padrão de marcação segue a ambiguidade: só as seguras entram em massa", () => {
      const plan = balloonSizePlan(
        [balao("a", "Balão Coração", "10"), balao("b", "Balão Liso Roxo", "11"), balao("c", "Balão Metal", "12")],
        {
          "10": noturno("BALAO CORACAO 40 CM VERMELHO"),
          "11": noturno("BALAO 9 LISO C/50 ROXO"),
          "12": noturno("BALAO METALIZADO 1640 CM ROSE 2"),
        }
      );
      expect(plan.filter((r) => !r.ambiguous).map((r) => r.id)).toEqual(["a"]);
      expect(plan.filter((r) => r.ambiguous).every((r) => r.ambiguityReason != null)).toBe(true);
    });

    it("marca como ambígua quando o mesmo sourceCode aparece em mais de um produto na prévia", () => {
      const intake = { "10": noturno("BALAO CORACAO 40 CM VERMELHO") };
      const dupPlan = balloonSizePlan(
        [balao("a", "Balão Coração A", "10"), balao("b", "Balão Coração B", "10")],
        intake
      );
      expect(dupPlan).toHaveLength(2);
      expect(dupPlan.every((r) => r.ambiguous)).toBe(true);
      expect(dupPlan.every((r) => r.ambiguityReason === "mesmo código do Noturno em mais de um produto")).toBe(true);

      // Se um deles já tem tamanho preenchido, o único restante na prévia não é duplicado.
      const singlePlan = balloonSizePlan(
        [balao("a", "Balão Coração A", "10", { balloonSizeLabel: "40 cm" }), balao("b", "Balão Coração B", "10")],
        intake
      );
      expect(singlePlan).toHaveLength(1);
      expect(singlePlan[0].ambiguous).toBe(false);
    });

    it("marca como ambígua quando o nome atual do produto traz medida explícita diferente", () => {
      const plan = balloonSizePlan(
        [
          balao("a", "Balão Coração 70 cm Vermelho", "10"),
          balao("b", "Balão Coração 40 cm Vermelho", "11"),
          balao("c", "Balão Liso Roxo 11 polegadas", "12"),
          balao("d", 'Balão Coração 9" Vermelho', "13"),
        ],
        {
          "10": noturno("BALAO CORACAO 40 CM VERMELHO"),
          "11": noturno("BALAO CORACAO 40 CM VERMELHO"),
          "12": noturno("BALAO 9 POL LISO C/50 ROXO"),
          "13": noturno("BALAO CORACAO 40 CM VERMELHO"),
        }
      );
      const byId = Object.fromEntries(plan.map((r) => [r.id, r]));
      expect(byId.a.ambiguous).toBe(true);
      expect(byId.a.ambiguityReason).toBe("nome atual traz outra medida (70 cm)");
      expect(byId.b.ambiguous).toBe(false);
      expect(byId.b.ambiguityReason).toBeUndefined();
      expect(byId.c.ambiguous).toBe(true);
      expect(byId.c.ambiguityReason).toBe('nome atual traz outra medida (11")');
      expect(byId.d.ambiguous).toBe(true);
      expect(byId.d.ambiguityReason).toBe('nome atual traz outra medida (9")');
    });
  });

  describe("aprovação vinculada à proposta (revisão cruzada do #603)", () => {
    const intake = { "10": noturno("BALAO CORACAO 40 CM VERMELHO"), "20": noturno("BALAO CORACAO 60 CM VERMELHO") };
    const safe = () => balloonSizePlan([balao("a", "Balão Coração", "10")], intake)[0];

    it("marcação positiva só vale para a identidade conferida", () => {
      const row = safe();
      const approval = { key: balloonSizeRowKey(row), value: true };
      expect(balloonSizeRowChecked(row, approval)).toBe(true);

      // Outra sessão renomeia para "Balão 70 cm": proposta vira ambígua.
      const [renamed] = balloonSizePlan([balao("a", "Balão Coração 70 cm", "10")], intake);
      expect(renamed.ambiguous).toBe(true);
      expect(balloonSizeRowChecked(renamed, approval)).toBe(false);
      expect(balloonSizeApprovalStale(renamed, approval)).toBe(true);

      // Troca de sourceCode: 40 cm → 60 cm, ainda "segura", mas não foi a conferida.
      const [moved] = balloonSizePlan([balao("a", "Balão Coração", "20")], intake);
      expect(moved).toMatchObject({ sizeLabel: "60 cm", ambiguous: false });
      expect(balloonSizeRowChecked(moved, approval)).toBe(false);
    });

    it("padrão registrado no que foi exibido: mudança depois desmarca mesmo sem clique", () => {
      const row = safe();
      const seeded = balloonSizeSeedApprovals([row], {});
      expect(balloonSizeRowChecked(row, seeded.a)).toBe(true);
      // Sem linha nova, devolve o mesmo objeto (sem render extra).
      expect(balloonSizeSeedApprovals([row], seeded)).toBe(seeded);
      const [moved] = balloonSizePlan([balao("a", "Balão Coração", "20")], intake);
      expect(balloonSizeSeedApprovals([moved], seeded)).toBe(seeded);
      expect(balloonSizeRowChecked(moved, seeded.a)).toBe(false);
    });

    it("desmarcação deliberada é preservada mesmo se a proposta mudar", () => {
      const row = safe();
      const approval = { key: balloonSizeRowKey(row), value: false };
      const [moved] = balloonSizePlan([balao("a", "Balão Coração", "20")], intake);
      expect(balloonSizeRowChecked(moved, approval)).toBe(false);
      expect(balloonSizeApprovalStale(moved, approval)).toBe(false);
    });

    it("duplicidade nova durante a gravação invalida a linha pendente", () => {
      const products = [balao("a", "Balão A", "10"), balao("b", "Balão B", "20")];
      const plan = balloonSizePlan(products, intake);
      const approvals: BalloonSizeApprovals = balloonSizeSeedApprovals(plan, {});
      const target = plan.find((r) => r.id === "b")!;
      expect(balloonSizePendingStillValid(target, plan, approvals)).toBe(true);

      const withDup = balloonSizePlan([...products, balao("c", "Balão C", "20")], intake);
      expect(balloonSizePendingStillValid(target, withDup, approvals)).toBe(false);
      // A não divide código com ninguém: segue válida.
      expect(balloonSizePendingStillValid(plan.find((r) => r.id === "a")!, withDup, approvals)).toBe(true);
      // Linha que saiu do plano (gravada em outra sessão) também pula.
      expect(balloonSizePendingStillValid(target, [], approvals)).toBe(false);
    });
  });

  describe("balloonSizeWriteDecision (TOCTOU)", () => {
    const product = balao("a", "Balão Coração Vermelho", "10");
    const intake = noturno("BALAO CORACAO 40 CM VERMELHO");
    const row = {
      id: "a",
      name: "Balão Coração Vermelho",
      sourceCode: "10",
      sourceName: "BALAO CORACAO 40 CM VERMELHO",
      sizeLabel: "40 cm",
    };

    it("grava quando produto e Noturno continuam válidos e coerentes com a prévia", () => {
      expect(balloonSizeWriteDecision(row, product, intake)).toBe("write");
    });

    it("pula se produto sumiu ou id diverge", () => {
      expect(balloonSizeWriteDecision(row, null, intake)).toBe("skip");
      expect(balloonSizeWriteDecision(row, balao("outro", "Balão Coração Vermelho", "10"), intake)).toBe("skip");
    });

    it("pula se outra sessão já gravou balloonSizeLabel (inclusive string vazia)", () => {
      expect(balloonSizeWriteDecision(row, balao("a", "Balão Coração Vermelho", "10", { balloonSizeLabel: "40 cm" }), intake)).toBe(
        "skip"
      );
      expect(balloonSizeWriteDecision(row, balao("a", "Balão Coração Vermelho", "10", { balloonSizeLabel: "" }), intake)).toBe("skip");
    });

    it("pula se sourceCode mudou, variants foram adicionadas ou type mudou", () => {
      expect(balloonSizeWriteDecision(row, balao("a", "Balão Coração Vermelho", "99"), intake)).toBe("skip");
      expect(
        balloonSizeWriteDecision(
          row,
          balao("a", "Balão Coração Vermelho", "10", {
            variants: [{ id: "v", type: "Cor", name: "Vermelho", inStock: true }] as Product["variants"],
          }),
          intake
        )
      ).toBe("skip");
      expect(balloonSizeWriteDecision(row, balao("a", "Balão Coração Vermelho", "10", { type: "RIBBON" }), intake)).toBe("skip");
    });

    it("pula se o nome do produto ou do Noturno mudou, mesmo com o mesmo tamanho", () => {
      // Nome do produto novo pode trazer medida conflitante que a pessoa não viu.
      expect(balloonSizeWriteDecision(row, balao("a", "Balão Coração 70 cm Vermelho", "10"), intake)).toBe("skip");
      // "1640 CM" ainda dá 40 cm, mas seria proposta ambígua: não é a linha aprovada.
      expect(balloonSizeWriteDecision(row, product, noturno("BALAO CORACAO 1640 CM VERMELHO"))).toBe("skip");
    });

    it("pula se intake sumiu, mudou de família ou mudou de nome gerando outro tamanho", () => {
      expect(balloonSizeWriteDecision(row, product, null)).toBe("skip");
      expect(balloonSizeWriteDecision(row, product, noturno("BALAO CORACAO 40 CM VERMELHO", "FITA"))).toBe("skip");
      expect(balloonSizeWriteDecision(row, product, noturno("BALAO CORACAO 40 CM VERMELHO", null))).toBe("skip");
      expect(balloonSizeWriteDecision(row, product, noturno("BALAO CORACAO 70 CM VERMELHO"))).toBe("skip");
      expect(balloonSizeWriteDecision(row, product, noturno("BALAO TEMATICO LEAO"))).toBe("skip");
    });

    it("medida zero nunca é gravada", () => {
      const zero = { ...row, sourceName: "BALAO CORACAO 00 CM VERMELHO", sizeLabel: "0 cm" };
      expect(balloonSizeWriteDecision(zero, product, noturno("BALAO CORACAO 00 CM VERMELHO"))).toBe("skip");
    });
  });
});
