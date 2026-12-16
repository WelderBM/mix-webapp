import { describe, expect, it } from "vitest";
import { labels, line, pdf } from "@/test/noturnoPdf";
import { readNoturnoPdf } from "./pdf";
import { analyzeNoturnoRows } from "./noturno";

describe("Cadastro de Produto RDPrint", () => {
  const header = line(750, ["LOJA SINTÉTICA"]) + line(715, labels) + line(703, ["------"]);
  it("separa campos por posição, reconcilia totais e continua após erro", () => {
    const name = "Á".repeat(46);
    const report = readNoturnoPdf(pdf(
      header + line(691, ["0000421", "", name, "TESTE", "1.234,125", "2.345,67", "9.999,99"]) +
        line(55, ["CONTINUA >>>"]),
      header + line(691, ["0000422", "", "FALHA", "", "1,0,0", "0,00", "0,00"]) +
        line(679, ["123456789", "X.4-Y", "BALÃO", "", "0,000", "0,00", "0,00"]) +
        line(655, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "3,00"]) +
        line(643, ["TOTAL DO CUSTO DO ESTOQUE:", "9.999,99"]),
    ));
    expect(report.declaredTotal).toBe(3);
    expect(report.rejected).toEqual([{ page: 2, line: 4, reason: "Estoque inválido" }]);
    expect(report.rows).toEqual([
      { code: "421", ref: null, description: name, brand: "TESTE", stock: 1234.125, unitCost: 2345.67 },
      { code: "123456789", ref: "X.4-Y", description: "BALÃO", brand: null, stock: 0, unitCost: 0 },
    ]);
    expect(analyzeNoturnoRows(report.rows)[1].flags).toContain("placeholder");
  });

  it("captura rodapé de total mesmo quando impresso perto da margem inferior (y <= 55)", () => {
    const report = readNoturnoPdf(pdf(
      header +
        line(691, ["0013734", "", "LAÇO AZUL", "MARCA", "5,000", "2,50", "12,50"]) +
        line(43, ["QUANTIDADE DE PRODUTOS CADASTRADOS:", "1,00"]),
    ));
    expect(report.declaredTotal).toBe(1);
    expect(report.rows.map((r) => r.code)).toEqual(["13734"]);
  });

  it("deixa declaredTotal indefinido quando o PDF não traz rodapé de total", () => {
    const report = readNoturnoPdf(pdf(
      header + line(691, ["0013734", "", "LAÇO AZUL", "MARCA", "5,000", "2,50", "12,50"]),
    ));
    expect(report.declaredTotal).toBeUndefined();
    expect(report.rows).toHaveLength(1);
    expect(report.rejected).toEqual([]);
  });

  it("recusa arquivo sem cabeçalho mesmo em página posterior", () => {
    expect(() => readNoturnoPdf(pdf(header, line(715, ["OUTRO"])))).toThrow(/Cabeçalho.*Página 2/);
    expect(() => readNoturnoPdf(new Uint8Array())).toThrow(/Cabeçalho/);
  });
});
