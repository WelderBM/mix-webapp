import { describe, it, expect } from "vitest";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  SLA_PARADA,
  FORMULAS,
  avaliarSlaParada,
  percentualAuditavel,
  montarPainel,
  renderizarPainel,
} from "./painel-saude.mjs";

const INICIO = "2026-03-10T10:00:00Z";
const MIN = 60_000;
const SEG = 1_000;

// agora = INICIO + ms, em ISO com Z (toISOString sempre devolve ".000Z").
function depois(ms) {
  return new Date(Date.parse(INICIO) + ms).toISOString();
}

describe("SLA_PARADA", () => {
  it("é congelado com os 7 valores exatos", () => {
    expect(Object.isFrozen(SLA_PARADA)).toBe(true);
    expect(SLA_PARADA).toEqual({
      alertaMin: 5,
      recuperacaoMin: 15,
      paradaToleradaMin: 15,
      maxParadasToleradasDia: 1,
      tetoDiarioMin: 30,
      incidenteMin: 60,
      janelaRevertHoras: 48,
    });
  });

  it("FORMULAS é congelado com as 4 strings exatas", () => {
    expect(Object.isFrozen(FORMULAS)).toBe(true);
    expect(FORMULAS).toEqual({
      mergesPorDia: "mergesNaJanela / (janelaHoras / 24)",
      percentualRevert48h: "reverts48h / mergesNaJanela * 100",
      percentualTempoParado: "minutosParados / (janelaHoras * 60) * 100",
      percentualParadasDentroTolerancia: "paradasDentroTolerancia / numeroParadas * 100",
    });
  });
});

describe("avaliarSlaParada: gatilhos nos limites exatos", () => {
  it("4min59s = ok, sem gatilhos", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(4 * MIN + 59 * SEG) });
    expect(r.nivel).toBe("ok");
    expect(r.gatilhos).toEqual([]);
    expect(r.minutosParado).toBeCloseTo(4 + 59 / 60, 10);
  });

  it("5min = alerta", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(5 * MIN) });
    expect(r.minutosParado).toBe(5);
    expect(r.nivel).toBe("alerta");
    expect(r.gatilhos).toEqual(["alerta-5min"]);
  });

  it("14min59s ainda alerta", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(14 * MIN + 59 * SEG) });
    expect(r.nivel).toBe("alerta");
    expect(r.gatilhos).toEqual(["alerta-5min"]);
  });

  it("15min = recuperacao (alerta + recuperacao)", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(15 * MIN) });
    expect(r.nivel).toBe("recuperacao");
    expect(r.gatilhos).toEqual(["alerta-5min", "recuperacao-15min"]);
  });

  it("30min = teto-diario", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(30 * MIN) });
    expect(r.somaDiaMin).toBe(30);
    expect(r.nivel).toBe("teto-diario");
    expect(r.gatilhos).toEqual(["alerta-5min", "recuperacao-15min", "teto-diario-30min"]);
  });

  it("59min59s ainda teto-diario", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(59 * MIN + 59 * SEG) });
    expect(r.nivel).toBe("teto-diario");
    expect(r.gatilhos).not.toContain("incidente-60min");
  });

  it("60min = incidente com os 4 gatilhos", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(60 * MIN) });
    expect(r.nivel).toBe("incidente");
    expect(r.gatilhos).toEqual([
      "alerta-5min",
      "recuperacao-15min",
      "teto-diario-30min",
      "incidente-60min",
    ]);
  });

  it("resultado e gatilhos são congelados", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(5 * MIN) });
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.gatilhos)).toBe(true);
  });
});

describe("avaliarSlaParada: teto diário somado", () => {
  it("20 min já parados hoje + 10 min atuais dispara teto (20 + 10 = 30)", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(10 * MIN), minutosParadosHoje: 20 });
    expect(r.minutosParado).toBe(10);
    expect(r.somaDiaMin).toBe(30);
    expect(r.nivel).toBe("teto-diario");
    expect(r.gatilhos).toEqual(["alerta-5min", "teto-diario-30min"]);
    expect(r.dentroTolerancia).toBe(false);
  });

  it("20 + 9 min não dispara teto (29 < 30)", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(9 * MIN), minutosParadosHoje: 20 });
    expect(r.somaDiaMin).toBe(29);
    expect(r.nivel).toBe("alerta");
    expect(r.gatilhos).toEqual(["alerta-5min"]);
    expect(r.dentroTolerancia).toBe(true);
  });
});

describe("avaliarSlaParada: tolerância", () => {
  it("primeira parada de 15 min no dia está dentro", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(15 * MIN) });
    expect(r.dentroTolerancia).toBe(true);
  });

  it("segunda parada tolerada no dia está fora mesmo com 10 min", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(10 * MIN), paradasToleradasHoje: 1 });
    expect(r.dentroTolerancia).toBe(false);
  });

  it("parada de 16 min está fora", () => {
    const r = avaliarSlaParada({ inicio: INICIO, agora: depois(16 * MIN) });
    expect(r.dentroTolerancia).toBe(false);
  });
});

describe("percentualAuditavel", () => {
  it("com fórmula: 1/4 = 25.0% medição", () => {
    const p = percentualAuditavel({ numerador: 1, denominador: 4, formula: "a / b * 100" });
    expect(p).toEqual({
      valor: 25,
      rotulo: "medicao",
      formula: "a / b * 100",
      numerador: 1,
      denominador: 4,
      exibicao: "25.0%",
    });
    expect(Object.isFrozen(p)).toBe(true);
  });

  it("sem fórmula vira estimativa com valor null mesmo com numerador/denominador", () => {
    const p = percentualAuditavel({ numerador: 87, denominador: 100 });
    expect(p.valor).toBeNull();
    expect(p.rotulo).toBe("estimativa");
    expect(p.formula).toBeNull();
    expect(p.numerador).toBe(87);
    expect(p.denominador).toBe(100);
    expect(p.exibicao).toBe("estimativa (sem fórmula auditável)");
  });

  it("fórmula vazia ou não-string também vira estimativa", () => {
    expect(percentualAuditavel({ numerador: 1, denominador: 2, formula: "" }).rotulo).toBe("estimativa");
    expect(percentualAuditavel({ numerador: 1, denominador: 2, formula: "   " }).rotulo).toBe("estimativa");
    expect(percentualAuditavel({ numerador: 1, denominador: 2, formula: 42 }).rotulo).toBe("estimativa");
  });

  it("estimativa true com fórmula continua estimativa", () => {
    const p = percentualAuditavel({ numerador: 1, denominador: 4, formula: "a / b * 100", estimativa: true });
    expect(p.valor).toBeNull();
    expect(p.rotulo).toBe("estimativa");
    expect(p.formula).toBeNull();
  });

  it("estimativa ausente vira null nos campos não informados", () => {
    const p = percentualAuditavel({ estimativa: true });
    expect(p.numerador).toBeNull();
    expect(p.denominador).toBeNull();
  });

  it("denominador 0 = sem medição", () => {
    const p = percentualAuditavel({ numerador: 0, denominador: 0, formula: "a / b * 100" });
    expect(p.valor).toBeNull();
    expect(p.rotulo).toBe("sem-medicao");
    expect(p.exibicao).toBe("sem medição");
  });

  it("numerador negativo com fórmula lança", () => {
    expect(() => percentualAuditavel({ numerador: -1, denominador: 4, formula: "a / b * 100" })).toThrow(RangeError);
  });

  it("numerador ausente com fórmula lança (fail-closed)", () => {
    expect(() => percentualAuditavel({ denominador: 4, formula: "a / b * 100" })).toThrow(TypeError);
  });

  it("estimativa não-booleana lança (fail-closed)", () => {
    expect(() =>
      percentualAuditavel({ numerador: 1, denominador: 4, formula: "a / b * 100", estimativa: "true" }),
    ).toThrow(TypeError);
  });
});

describe("montarPainel: fixture calculada à mão", () => {
  // agora = 2026-03-10T12:00Z, janela de 48h => início da janela = 2026-03-08T12:00Z.
  const AGORA = "2026-03-10T12:00:00Z";
  const merges = [
    // M1: na janela, revert 10h depois => conta como revert48h.
    { mergedAt: "2026-03-09T08:00:00Z", revertAt: "2026-03-09T18:00:00Z" },
    // M2: exatamente na borda inicial da janela (inclusiva); revert 49h depois => NÃO conta.
    { mergedAt: "2026-03-08T12:00:00Z", revertAt: "2026-03-10T13:00:00Z" },
    // M3: exatamente em agora (borda final inclusiva), sem revert.
    { mergedAt: "2026-03-10T12:00:00Z" },
    // M4: na janela, revertAt null.
    { mergedAt: "2026-03-09T20:00:00Z", revertAt: null },
    // M5: 1s antes da janela => ignorado, embora o revert (1h) contaria.
    { mergedAt: "2026-03-08T11:59:59Z", revertAt: "2026-03-08T12:59:59Z" },
  ];
  const paradas = [
    // P1: 10 min => alerta, dentro da tolerância.
    { inicio: "2026-03-09T10:00:00Z", fim: "2026-03-09T10:10:00Z" },
    // P2: 70 min => alerta, recuperação, incidente; fora da tolerância.
    { inicio: "2026-03-09T14:00:00Z", fim: "2026-03-09T15:10:00Z" },
    // P3: em curso desde 11:40 => 20 min até agora; alerta, recuperação.
    { inicio: "2026-03-10T11:40:00Z", fim: null },
    // P4: 42 min no total, mas recortada à janela => 12:00..12:12 = 12 min;
    //     alerta, dentro da tolerância (sem recorte seria recuperação).
    { inicio: "2026-03-08T11:30:00Z", fim: "2026-03-08T12:12:00Z" },
    // P5: totalmente antes da janela => não conta.
    { inicio: "2026-03-08T10:00:00Z", fim: "2026-03-08T10:30:00Z" },
  ];
  const painel = montarPainel({ agora: AGORA, janelaHoras: 48, merges, paradas });
  const m = painel.metricas;

  it("merges: 4 na janela, 1 revert em 48h, 25.0%, 2.00 merges/dia", () => {
    // M1, M2, M3, M4 na janela; M5 fora.
    expect(m.mergesNaJanela.valor).toBe(4);
    // Só M1 (10h). M2 tem 49h.
    expect(m.reverts48h.valor).toBe(1);
    // 1 / 4 * 100 = 25
    expect(m.percentualRevert48h.valor).toBe(25);
    expect(m.percentualRevert48h.rotulo).toBe("medicao");
    expect(m.percentualRevert48h.exibicao).toBe("25.0%");
    expect(m.percentualRevert48h.formula).toBe(FORMULAS.percentualRevert48h);
    // 4 / (48 / 24) = 2
    expect(m.mergesPorDia.valor).toBe(2);
    expect(m.mergesPorDia.numerador).toBe(4);
    expect(m.mergesPorDia.denominador).toBe(2);
    expect(m.mergesPorDia.exibicao).toBe("2.00");
    expect(m.mergesPorDia.formula).toBe(FORMULAS.mergesPorDia);
  });

  it("paradas: contagens e soma recortada", () => {
    // P1..P4 contam; P5 fora.
    expect(m.numeroParadas.valor).toBe(4);
    // 10 + 70 + 20 + 12 = 112
    expect(m.minutosParados.valor).toBe(112);
    expect(m.minutosParados.exibicao).toBe("112.0");
    // >= 5: 10, 70, 20, 12 => 4
    expect(m.alertas.valor).toBe(4);
    // >= 15: 70, 20 => 2
    expect(m.recuperacoes.valor).toBe(2);
    // >= 60: 70 => 1
    expect(m.incidentes.valor).toBe(1);
    // <= 15: 10, 12 => 2
    expect(m.paradasDentroTolerancia.valor).toBe(2);
  });

  it("percentuais de parada", () => {
    // 112 / (48 * 60) * 100 = 112 / 2880 * 100 = 3.888... => "3.9%"
    expect(m.percentualTempoParado.numerador).toBe(112);
    expect(m.percentualTempoParado.denominador).toBe(2880);
    expect(m.percentualTempoParado.valor).toBeCloseTo(3.8889, 4);
    expect(m.percentualTempoParado.exibicao).toBe("3.9%");
    expect(m.percentualTempoParado.formula).toBe(FORMULAS.percentualTempoParado);
    // 2 / 4 * 100 = 50
    expect(m.percentualParadasDentroTolerancia.valor).toBe(50);
    expect(m.percentualParadasDentroTolerancia.exibicao).toBe("50.0%");
    expect(m.percentualParadasDentroTolerancia.formula).toBe(FORMULAS.percentualParadasDentroTolerancia);
  });

  it("painel e métricas são congelados e carregam o SLA", () => {
    expect(Object.isFrozen(painel)).toBe(true);
    expect(Object.isFrozen(painel.metricas)).toBe(true);
    for (const metrica of Object.values(painel.metricas)) {
      expect(Object.isFrozen(metrica)).toBe(true);
      expect(typeof metrica.formula).toBe("string");
    }
    expect(painel.sla).toBe(SLA_PARADA);
    expect(painel.geradoEm).toBe(AGORA);
    expect(painel.janelaHoras).toBe(48);
  });
});

describe("montarPainel: decisões de borda", () => {
  const AGORA = "2026-03-10T12:00:00Z";

  it("revert exatamente em 48h conta; 48h + 1ms não", () => {
    const exato = montarPainel({
      agora: AGORA,
      merges: [{ mergedAt: "2026-03-09T00:00:00Z", revertAt: "2026-03-11T00:00:00Z" }],
    });
    expect(exato.metricas.reverts48h.valor).toBe(1);
    const passou = montarPainel({
      agora: AGORA,
      merges: [{ mergedAt: "2026-03-09T00:00:00Z", revertAt: "2026-03-11T00:00:00.001Z" }],
    });
    expect(passou.metricas.reverts48h.valor).toBe(0);
  });

  it("parada de duração zero dentro da janela conta como parada de 0 min", () => {
    const painel = montarPainel({
      agora: AGORA,
      paradas: [{ inicio: "2026-03-09T10:00:00Z", fim: "2026-03-09T10:00:00Z" }],
    });
    const m = painel.metricas;
    expect(m.numeroParadas.valor).toBe(1);
    expect(m.minutosParados.valor).toBe(0);
    expect(m.alertas.valor).toBe(0);
    expect(m.paradasDentroTolerancia.valor).toBe(1);
    // 1 / 1 * 100 = 100
    expect(m.percentualParadasDentroTolerancia.exibicao).toBe("100.0%");
  });

  it("parada sem campo fim conta até agora", () => {
    const painel = montarPainel({ agora: AGORA, paradas: [{ inicio: "2026-03-10T11:55:00Z" }] });
    expect(painel.metricas.minutosParados.valor).toBe(5);
    expect(painel.metricas.alertas.valor).toBe(1);
  });

  it("parada que começa depois de agora (com fim) não conta", () => {
    const painel = montarPainel({
      agora: AGORA,
      paradas: [{ inicio: "2026-03-10T12:00:01Z", fim: "2026-03-10T12:30:00Z" }],
    });
    expect(painel.metricas.numeroParadas.valor).toBe(0);
  });

  it("janelaHoras diferente de 48 muda o denominador", () => {
    const painel = montarPainel({
      agora: AGORA,
      janelaHoras: 24,
      merges: [{ mergedAt: "2026-03-10T00:00:00Z" }, { mergedAt: "2026-03-09T11:00:00Z" }],
    });
    // Só o primeiro está em [2026-03-09T12:00Z, agora]; 1 / (24 / 24) = 1
    expect(painel.metricas.mergesNaJanela.valor).toBe(1);
    expect(painel.metricas.mergesPorDia.valor).toBe(1);
    expect(painel.metricas.percentualTempoParado.denominador).toBe(1440);
  });
});

describe("montarPainel: sem merges e sem paradas", () => {
  const painel = montarPainel({ agora: "2026-03-10T12:00:00Z" });
  const m = painel.metricas;

  it("percentuais de denominador zero viram sem medição, sem % numérico", () => {
    for (const chave of ["percentualRevert48h", "percentualParadasDentroTolerancia"]) {
      expect(m[chave].valor).toBeNull();
      expect(m[chave].rotulo).toBe("sem-medicao");
      expect(m[chave].exibicao).toBe("sem medição");
      expect(m[chave].exibicao).not.toMatch(/\d\s*%/);
    }
  });

  it("tempo parado tem denominador da janela: 0 / 2880 = 0.0% (zero paradas registradas)", () => {
    expect(m.percentualTempoParado.rotulo).toBe("medicao");
    expect(m.percentualTempoParado.exibicao).toBe("0.0%");
  });

  it("contagens zeradas e mergesPorDia 0.00", () => {
    expect(m.mergesNaJanela.valor).toBe(0);
    expect(m.numeroParadas.valor).toBe(0);
    expect(m.mergesPorDia.exibicao).toBe("0.00");
  });
});

describe("percentuais externos", () => {
  const painel = montarPainel({
    agora: "2026-03-10T12:00:00Z",
    percentuaisExternos: [
      // Número "inventado" sem fórmula: tem que virar estimativa.
      { nome: "cobertura-informada", numerador: 87, denominador: 100 },
      // Com fórmula auditável: 1 / 8 * 100 = 12.5
      { nome: "taxa-auditada", numerador: 1, denominador: 8, formula: "falhas / execucoes * 100" },
    ],
  });

  it("sem fórmula: rótulo estimativa, valor null", () => {
    const [informada, auditada] = painel.percentuaisExternos;
    expect(informada.nome).toBe("cobertura-informada");
    expect(informada.rotulo).toBe("estimativa");
    expect(informada.valor).toBeNull();
    expect(auditada.rotulo).toBe("medicao");
    expect(auditada.exibicao).toBe("12.5%");
    expect(Object.isFrozen(informada)).toBe(true);
  });

  it("renderização mostra estimativa e não mostra o número inventado seguido de %", () => {
    const md = renderizarPainel(painel);
    expect(md).toContain("- cobertura-informada: estimativa (sem fórmula auditável)\n");
    expect(md).not.toMatch(/87(\.0)?\s*%/);
    expect(md).toContain("- taxa-auditada: 12.5% — fórmula: falhas / execucoes * 100");
  });
});

describe("renderizarPainel", () => {
  const painel = montarPainel({
    agora: "2026-03-10T12:00:00Z",
    merges: [{ mergedAt: "2026-03-09T08:00:00Z" }],
    paradas: [{ inicio: "2026-03-09T10:00:00Z", fim: "2026-03-09T10:10:00Z" }],
  });
  const md = renderizarPainel(painel);

  it("tem título, data, janela e tabela", () => {
    expect(md.startsWith("# Painel de saúde operacional MAMI (#695)\n")).toBe(true);
    expect(md).toContain("Gerado em: 2026-03-10T12:00:00Z");
    expect(md).toContain("Janela: 48h");
    expect(md).toContain("| Métrica | Valor | Fórmula |");
    // 1 / (48 / 24) = 0.5
    expect(md).toContain(`| mergesPorDia | 0.50 merges/dia | ${FORMULAS.mergesPorDia} |`);
  });

  it("contém as 4 fórmulas de FORMULAS", () => {
    for (const formula of Object.values(FORMULAS)) {
      expect(md).toContain(formula);
    }
  });

  it("contém os minutos 5/15/30/60 dos SLAs e a janela de revert", () => {
    expect(md).toContain("## SLAs de parada");
    expect(md).toContain("- alerta: 5 min");
    expect(md).toContain("- recuperação: 15 min");
    expect(md).toContain("- teto diário: 30 min");
    expect(md).toContain("máx. 1 parada tolerada/dia de até 15 min");
    expect(md).toContain("- incidente: 60 min");
    expect(md).toContain("48h");
  });

  it("sem externos lista a linha padrão", () => {
    expect(md).toContain("## Percentuais externos\n\n- nenhum percentual externo informado\n");
  });

  it("percentual sem medição não aparece com número seguido de %", () => {
    // Sem merges e sem paradas: 0 / 0 nos dois percentuais => sem medição.
    const vazio = renderizarPainel(montarPainel({ agora: "2026-03-10T12:00:00Z" }));
    expect(vazio).toContain("| percentualRevert48h | sem medição |");
    expect(vazio).toContain("| percentualParadasDentroTolerancia | sem medição |");
  });

  it("exibição vem do rótulo: estimativa forjada com número não vaza", () => {
    const forjado = {
      ...painel,
      percentuaisExternos: [{ nome: "forjado", rotulo: "estimativa", valor: 99, exibicao: "99.0%" }],
    };
    const saida = renderizarPainel(forjado);
    expect(saida).toContain("- forjado: estimativa (sem fórmula auditável)");
    expect(saida).not.toContain("99.0%");
  });

  it("barra invertida e pipe em célula são escapados sem quebrar a linha da tabela", () => {
    // Conta só os "|" estruturais: os que não vêm escapados por "\".
    const pipesEstruturais = (linha) => {
      let n = 0;
      for (let i = 0; i < linha.length; i += 1) {
        if (linha[i] === "\\") i += 1;
        else if (linha[i] === "|") n += 1;
      }
      return n;
    };
    const nomeMalicioso = "a\\|b\\";
    const formulaMaliciosa = "x \\| y";
    const comBarra = {
      ...painel,
      metricas: {
        ...painel.metricas,
        malicioso: { ...painel.metricas.mergesNaJanela, nome: nomeMalicioso, formula: formulaMaliciosa },
      },
    };
    const saida = renderizarPainel(comBarra);
    const linha = saida.split("\n").find((l) => l.includes("a\\\\"));
    // "\" vira "\\" e "|" vira "\|": a\|b\ => a\\\|b\\ ; x \| y => x \\\| y
    expect(linha).toBe(`| a\\\\\\|b\\\\ | 1 merges | x \\\\\\| y |`);
    expect(pipesEstruturais(linha)).toBe(4);
    // O conteúdo original não aparece sem escape.
    expect(saida).not.toContain(`| ${nomeMalicioso} |`);
    expect(saida).not.toContain(`| ${formulaMaliciosa} |`);
  });

  it("forma inválida lança", () => {
    expect(() => renderizarPainel(null)).toThrow(TypeError);
    expect(() => renderizarPainel({ ...painel, metricas: undefined })).toThrow(TypeError);
    expect(() => renderizarPainel({ ...painel, percentuaisExternos: {} })).toThrow(TypeError);
    expect(() =>
      renderizarPainel({ ...painel, percentuaisExternos: [{ nome: "x", rotulo: "medicao", exibicao: "1.0%" }] }),
    ).toThrow(TypeError);
    expect(() =>
      renderizarPainel({ ...painel, percentuaisExternos: [{ nome: "x", rotulo: "outro", exibicao: "1.0%" }] }),
    ).toThrow(TypeError);
  });
});

describe("entradas inválidas lançam", () => {
  const AGORA = "2026-03-10T12:00:00Z";

  it("timestamp sem fuso", () => {
    expect(() => avaliarSlaParada({ inicio: "2026-03-10T10:00:00", agora: AGORA })).toThrow(TypeError);
    expect(() => montarPainel({ agora: "2026-03-10T12:00:00" })).toThrow(TypeError);
  });

  it("data inexistente (30 de fevereiro, 29 de fevereiro fora de bissexto, hora 24)", () => {
    expect(() => avaliarSlaParada({ inicio: "2026-02-30T10:00:00Z", agora: AGORA })).toThrow(RangeError);
    expect(() => avaliarSlaParada({ inicio: "2026-02-29T10:00:00Z", agora: AGORA })).toThrow(RangeError);
    expect(() => avaliarSlaParada({ inicio: "2026-03-10T24:00:00Z", agora: AGORA })).toThrow(RangeError);
    // 2024 é bissexto: válido.
    expect(() => avaliarSlaParada({ inicio: "2024-02-29T10:00:00Z", agora: AGORA })).not.toThrow();
  });

  it("aceita fuso com offset e fração de segundo", () => {
    // 07:00-03:00 = 10:00Z; agora 10:05Z => 5 min.
    const r = avaliarSlaParada({ inicio: "2026-03-10T07:00:00.000-03:00", agora: "2026-03-10T10:05Z" });
    expect(r.minutosParado).toBe(5);
  });

  it("agora < inicio", () => {
    expect(() => avaliarSlaParada({ inicio: AGORA, agora: "2026-03-10T11:59:59Z" })).toThrow(RangeError);
  });

  it("contagens inválidas no SLA", () => {
    expect(() => avaliarSlaParada({ inicio: INICIO, agora: AGORA, paradasToleradasHoje: 1.5 })).toThrow(TypeError);
    expect(() => avaliarSlaParada({ inicio: INICIO, agora: AGORA, paradasToleradasHoje: -1 })).toThrow(RangeError);
    expect(() => avaliarSlaParada({ inicio: INICIO, agora: AGORA, minutosParadosHoje: -0.5 })).toThrow(RangeError);
    expect(() => avaliarSlaParada({ inicio: INICIO, agora: AGORA, minutosParadosHoje: Infinity })).toThrow(TypeError);
  });

  it("fim < inicio", () => {
    expect(() =>
      montarPainel({ agora: AGORA, paradas: [{ inicio: "2026-03-09T10:00:00Z", fim: "2026-03-09T09:59:59Z" }] }),
    ).toThrow(RangeError);
  });

  it("parada em curso com inicio depois de agora", () => {
    expect(() => montarPainel({ agora: AGORA, paradas: [{ inicio: "2026-03-10T12:00:01Z", fim: null }] })).toThrow(
      RangeError,
    );
  });

  it("revertAt < mergedAt", () => {
    expect(() =>
      montarPainel({ agora: AGORA, merges: [{ mergedAt: "2026-03-09T10:00:00Z", revertAt: "2026-03-09T09:00:00Z" }] }),
    ).toThrow(RangeError);
  });

  it("timestamp inválido fora da janela ainda lança", () => {
    expect(() => montarPainel({ agora: AGORA, merges: [{ mergedAt: "lixo" }] })).toThrow(TypeError);
    expect(() => montarPainel({ agora: AGORA, merges: [{ mergedAt: "2020-02-30T00:00:00Z" }] })).toThrow(RangeError);
  });

  it("janelaHoras 0, negativo ou não-número", () => {
    expect(() => montarPainel({ agora: AGORA, janelaHoras: 0 })).toThrow(RangeError);
    expect(() => montarPainel({ agora: AGORA, janelaHoras: -1 })).toThrow(RangeError);
    expect(() => montarPainel({ agora: AGORA, janelaHoras: "48" })).toThrow(TypeError);
  });

  it("listas que não são arrays", () => {
    expect(() => montarPainel({ agora: AGORA, merges: null })).toThrow(TypeError);
    expect(() => montarPainel({ agora: AGORA, paradas: {} })).toThrow(TypeError);
    expect(() => montarPainel({ agora: AGORA, percentuaisExternos: "x" })).toThrow(TypeError);
  });

  it("percentuaisExternos sem nome", () => {
    expect(() => montarPainel({ agora: AGORA, percentuaisExternos: [{ estimativa: true }] })).toThrow(TypeError);
    expect(() => montarPainel({ agora: AGORA, percentuaisExternos: [{ nome: "  ", estimativa: true }] })).toThrow(
      TypeError,
    );
  });
});

describe("CLI", () => {
  const script = fileURLToPath(new URL("./painel-saude.mjs", import.meta.url));

  function rodar(args) {
    return spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  }

  function comEntrada(conteudo, fn) {
    const dir = mkdtempSync(join(tmpdir(), "painel-saude-"));
    try {
      const arquivo = join(dir, "entrada.json");
      writeFileSync(arquivo, conteudo);
      return fn(arquivo);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("imprime o painel renderizado", () => {
    const entrada = JSON.stringify({
      merges: [{ mergedAt: "2026-03-09T08:00:00Z" }],
      paradas: [{ inicio: "2026-03-09T10:00:00Z", fim: "2026-03-09T10:10:00Z" }],
      percentuaisExternos: [{ nome: "cobertura", estimativa: true }],
    });
    comEntrada(entrada, (arquivo) => {
      const r = rodar([arquivo, "--agora", "2026-03-10T12:00:00Z", "--janela-horas", "24"]);
      expect(r.status).toBe(0);
      expect(r.stderr).toBe("");
      expect(r.stdout).toContain("# Painel de saúde operacional MAMI (#695)");
      expect(r.stdout).toContain("Janela: 24h");
      expect(r.stdout).toContain("- cobertura: estimativa (sem fórmula auditável)");
    });
  });

  it("sem arquivo: exit 2, stderr preenchido, stdout vazio", () => {
    const r = rodar([]);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("uso:");
  });

  it("entrada inválida: exit 2, nada em stdout", () => {
    comEntrada(JSON.stringify({ merges: [{ mergedAt: "2026-03-09T08:00:00" }] }), (arquivo) => {
      const r = rodar([arquivo, "--agora", "2026-03-10T12:00:00Z"]);
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("mergedAt");
    });
  });

  it("chave desconhecida no JSON: exit 2", () => {
    comEntrada(JSON.stringify({ parada: [] }), (arquivo) => {
      const r = rodar([arquivo, "--agora", "2026-03-10T12:00:00Z"]);
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
    });
  });
});

describe("sincronia doc ↔ módulo", () => {
  const doc = readFileSync(new URL("../../docs/mami/painel-saude.md", import.meta.url), "utf8");

  it("doc contém cada string de FORMULAS", () => {
    for (const formula of Object.values(FORMULAS)) {
      expect(doc).toContain(formula);
    }
  });

  it("doc contém os marcos de SLA e a janela de revert", () => {
    for (const marco of ["5 min", "15 min", "30 min", "60 min", "48h"]) {
      expect(doc).toContain(marco);
    }
  });

  it("doc contém a regra de estimativa", () => {
    expect(doc).toContain("é estimativa ou sem medição, nunca medição real");
  });
});
