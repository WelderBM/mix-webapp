import { describe, expect, it } from "vitest";
import type { Product } from "@/types";
import { balloonSizePlan, needsBalloonSize, type IntakeBalloonSource } from "./balloonSizePlan";

const balao = (id: string, name: string, sourceCode?: string, extra: Partial<Product> = {}) =>
  ({ id, name, type: "STANDARD_ITEM", ...(sourceCode != null ? { sourceCode } : {}), ...extra }) as Product;

const noturno = (name: string, family: string | null = "BALAO"): IntakeBalloonSource => ({ name, family });

describe("balloonSizePlan (#455)", () => {
  it("propõe a medida pelo nome do Noturno, com o nome como evidência", () => {
    const plan = balloonSizePlan([balao("a", "Balão Metalizado Rosê nº 2", "10")], {
      "10": noturno("BALAO METALIZADO 1640 CM ROSE 2"),
    });
    expect(plan).toEqual([
      { id: "a", name: "Balão Metalizado Rosê nº 2", sourceName: "BALAO METALIZADO 1640 CM ROSE 2", sizeLabel: "40 cm" },
    ]);
  });

  it("polegada válida e faixa colada no C", () => {
    const plan = balloonSizePlan(
      [balao("a", "Balão liso roxo", "1"), balao("b", "Balão metal prata nº 0", "2")],
      { "1": noturno("BALAO 9 LISO C/50 ROXO"), "2": noturno("BALAO METAL C70-75 CM N.0 PRATA") }
    );
    expect(plan.map((r) => [r.id, r.sizeLabel])).toEqual([
      ["a", '9"'],
      ["b", "70–75 cm"],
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
        balao("grupo", "Grupo", "2", { variants: [{ id: "v", type: "Cor", name: "Roxo", inStock: true }] as Product["variants"] }),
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
});
