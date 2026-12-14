import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RISCOS,
  SLA_ALERTA_MIN,
  SLA_RECONHECER_MIN,
  TETO_RODADAS,
  avaliarAceite,
  avaliarRodadas,
  avaliarVeredito,
  detectarTimeout,
  resumoPromocao,
} from "./frente-qualidade.mjs";

const HEAD = "a".repeat(40);
const OUTRO_HEAD = "b".repeat(40);

function veredito(extra = {}) {
  return {
    bloqueantes: 0,
    importantes: 0,
    menores: 0,
    head: HEAD,
    headAtual: HEAD,
    ciVerde: true,
    gateVerde: true,
    ...extra,
  };
}

// Equivale a [, valor] sem literal esparso (evita no-sparse-arrays no lint).
function esparsoComBuracoNoInicio(valor) {
  const lista = [];
  lista[1] = valor;
  return lista;
}

describe("constantes #699", () => {
  it("fixa teto e SLAs combinados", () => {
    expect(TETO_RODADAS).toBe(3);
    expect(SLA_RECONHECER_MIN).toBe(5);
    expect(SLA_ALERTA_MIN).toBe(15);
    expect(RISCOS).toEqual(["baixo", "medio", "alto"]);
    expect(Object.isFrozen(RISCOS)).toBe(true);
  });
});

describe("avaliarVeredito", () => {
  it("libera com 0/0, head exato, CI e gate verdes", () => {
    expect(avaliarVeredito(veredito())).toEqual({ podeMergear: true, motivos: [] });
  });

  it("menor não bloqueia", () => {
    expect(avaliarVeredito(veredito({ menores: 4 })).podeMergear).toBe(true);
  });

  it("aceita SHA com caixa diferente", () => {
    expect(avaliarVeredito(veredito({ headAtual: HEAD.toUpperCase() })).podeMergear).toBe(true);
  });

  it("bloqueante ou importante aberto segura", () => {
    expect(avaliarVeredito(veredito({ bloqueantes: 1 })).podeMergear).toBe(false);
    const importante = avaliarVeredito(veredito({ importantes: 1 }));
    expect(importante.podeMergear).toBe(false);
    expect(importante.motivos.join(" ")).toMatch(/importante/);
  });

  it("veredito de head antigo não vale", () => {
    const r = avaliarVeredito(veredito({ headAtual: OUTRO_HEAD }));
    expect(r.podeMergear).toBe(false);
    expect(r.motivos.join(" ")).toMatch(/head antigo/);
  });

  it("CI ou gate não verdes seguram, inclusive valor truthy", () => {
    expect(avaliarVeredito(veredito({ ciVerde: false })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ gateVerde: "true" })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ ciVerde: undefined })).podeMergear).toBe(false);
  });

  it("fecha em entrada inválida ou ausente", () => {
    expect(avaliarVeredito(null).podeMergear).toBe(false);
    expect(avaliarVeredito([]).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ bloqueantes: undefined })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ importantes: -1 })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ menores: 1.5 })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ head: "abc123" })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ headAtual: undefined })).podeMergear).toBe(false);
    expect(avaliarVeredito(veredito({ bloqueantes: "0" })).podeMergear).toBe(false);
  });
});

describe("avaliarRodadas", () => {
  it("permite até o teto", () => {
    for (let rodada = 1; rodada <= TETO_RODADAS; rodada += 1) {
      expect(avaliarRodadas({ rodada })).toMatchObject({ podeNovaRodada: true, escalar: false });
    }
  });

  it("acima do teto escala sem motivo e uso relido", () => {
    expect(avaliarRodadas({ rodada: 4 })).toMatchObject({ podeNovaRodada: false, escalar: true });
    expect(avaliarRodadas({ rodada: 4, motivoExtra: "falta 1 teste", usoRelido: false }).escalar).toBe(true);
    expect(avaliarRodadas({ rodada: 4, motivoExtra: "   ", usoRelido: true }).escalar).toBe(true);
    expect(avaliarRodadas({ rodada: 4, motivoExtra: "falta 1 teste", usoRelido: "sim" }).escalar).toBe(true);
  });

  it("rodada extra com motivo registrado e uso relido", () => {
    expect(avaliarRodadas({ rodada: 4, motivoExtra: "falta 1 teste", usoRelido: true }))
      .toMatchObject({ podeNovaRodada: true, escalar: false });
  });

  it("circuit-breaker de tempo escala mesmo dentro do teto", () => {
    const r = avaliarRodadas({ rodada: 2, minutosDecorridos: 61, limiteMinutos: 60 });
    expect(r).toMatchObject({ podeNovaRodada: false, escalar: true });
    expect(r.motivo).toMatch(/circuit-breaker/);
    expect(avaliarRodadas({ rodada: 2, minutosDecorridos: 60, limiteMinutos: 60 }).podeNovaRodada).toBe(true);
  });

  it("circuit-breaker vale também para rodada extra autorizada", () => {
    expect(avaliarRodadas({
      rodada: 4, motivoExtra: "x", usoRelido: true, minutosDecorridos: 90, limiteMinutos: 60,
    }).escalar).toBe(true);
  });

  it("fecha em entrada inválida", () => {
    for (const entrada of [
      null,
      {},
      { rodada: 0 },
      { rodada: 1.5 },
      { rodada: "1" },
      { rodada: 1, limiteMinutos: 60 },
      { rodada: 1, limiteMinutos: 0, minutosDecorridos: 1 },
      { rodada: 1, limiteMinutos: 60, minutosDecorridos: -1 },
      { rodada: 1, limiteMinutos: Number.NaN, minutosDecorridos: 1 },
      { rodada: 1, minutosDecorridos: "10" },
    ]) {
      expect(avaliarRodadas(entrada)).toMatchObject({ podeNovaRodada: false, escalar: true });
    }
  });
});

describe("detectarTimeout", () => {
  const agora = "2026-12-14T12:00:00Z";

  it("ok dentro do prazo", () => {
    expect(detectarTimeout({ ultimoEventoEm: "2026-12-14T11:57:00Z", agora }))
      .toMatchObject({ estado: "ok", minutosSemEvento: 3 });
    expect(detectarTimeout({ ultimoEventoEm: "2026-12-14T11:55:00Z", agora }).estado).toBe("ok");
  });

  it("mais de 5 min sem reconhecimento = reconhecimento-atrasado", () => {
    expect(detectarTimeout({ ultimoEventoEm: "2026-12-14T11:54:00Z", agora }))
      .toMatchObject({ estado: "reconhecimento-atrasado", minutosSemEvento: 6 });
  });

  it("reconhecido dentro de 15 min = ok", () => {
    expect(detectarTimeout({
      ultimoEventoEm: "2026-12-14T11:50:00Z", agora, reconhecidoEm: "2026-12-14T11:52:00Z",
    }).estado).toBe("ok");
  });

  it("reconhecimento de evento antigo não conta", () => {
    expect(detectarTimeout({
      ultimoEventoEm: "2026-12-14T11:50:00Z", agora, reconhecidoEm: "2026-12-14T11:40:00Z",
    }).estado).toBe("reconhecimento-atrasado");
  });

  it("15 min ou mais sem evento = alerta, mesmo reconhecido", () => {
    expect(detectarTimeout({ ultimoEventoEm: "2026-12-14T11:45:00Z", agora }))
      .toMatchObject({ estado: "alerta", minutosSemEvento: 15 });
    expect(detectarTimeout({
      ultimoEventoEm: "2026-12-14T11:00:00Z", agora, reconhecidoEm: "2026-12-14T11:01:00Z",
    }).estado).toBe("alerta");
  });

  it("respeita fuso", () => {
    expect(detectarTimeout({ ultimoEventoEm: "2026-12-14T08:40:00-03:00", agora }).estado).toBe("alerta");
  });

  it("data inválida ou futura = invalido, nunca ok", () => {
    for (const entrada of [
      null,
      { agora },
      { ultimoEventoEm: "2026-12-14T11:59:00Z" },
      { ultimoEventoEm: "ontem", agora },
      { ultimoEventoEm: "2026-02-30T10:00:00Z", agora },
      { ultimoEventoEm: "2026-12-14 11:59", agora },
      { ultimoEventoEm: "2026-12-14T12:01:00Z", agora },
      { ultimoEventoEm: "2026-12-14T11:59:00Z", agora, reconhecidoEm: "2026-12-14T12:05:00Z" },
      { ultimoEventoEm: "2026-12-14T11:59:00Z", agora, reconhecidoEm: "agora" },
    ]) {
      const r = detectarTimeout(entrada);
      expect(r.estado).toBe("invalido");
      expect(r.minutosSemEvento).toBeNull();
    }
  });
});

describe("avaliarAceite", () => {
  it("completo quando todo item tem id e evidência", () => {
    expect(avaliarAceite([
      { id: "1", evidencia: "frente-qualidade.test.mjs: avaliarVeredito" },
      { id: "2", evidencia: "rubrica-cross-review.md#critério" },
    ])).toEqual({ completo: true, faltantes: [] });
  });

  it("item sem evidência não fecha", () => {
    const r = avaliarAceite([{ id: "1", evidencia: "teste" }, { id: "2", evidencia: " " }]);
    expect(r.completo).toBe(false);
    expect(r.faltantes).toEqual(["2: sem evidência"]);
  });

  it("fecha em entrada inválida", () => {
    expect(avaliarAceite([]).completo).toBe(false);
    expect(avaliarAceite(null).completo).toBe(false);
    expect(avaliarAceite({ id: "1", evidencia: "x" }).completo).toBe(false);
    expect(avaliarAceite([null]).completo).toBe(false);
    expect(avaliarAceite([{ evidencia: "x" }]).faltantes).toEqual(["item 1: sem id"]);
    expect(avaliarAceite([{ id: 1, evidencia: "x" }]).completo).toBe(false);
    expect(avaliarAceite([{ id: "1", evidencia: "x" }, { id: "1", evidencia: "y" }]).completo).toBe(false);
  });

  it("buraco de array esparso conta como item inválido", () => {
    expect(avaliarAceite(Array(1))).toEqual({ completo: false, faltantes: ["item 1: sem id"] });
    const esparso = esparsoComBuracoNoInicio({ id: "2", evidencia: "teste" });
    expect(0 in esparso).toBe(false);
    expect(avaliarAceite(esparso)).toEqual({ completo: false, faltantes: ["item 1: sem id"] });
  });
});

describe("resumoPromocao", () => {
  const pr = (extra = {}) => ({
    numero: 700,
    titulo: "Qualidade da frente",
    risco: "baixo",
    url: "https://github.com/WelderBM/mix-webapp/pull/700",
    ...extra,
  });

  it("uma linha por PR com risco e link", () => {
    const r = resumoPromocao([
      pr(),
      pr({ numero: 701, titulo: "Vitrine", risco: "alto", url: "https://github.com/WelderBM/mix-webapp/pull/701" }),
    ]);
    expect(r.ok).toBe(true);
    expect(r.motivos).toEqual([]);
    expect(r.linhas).toEqual([
      "- #700 Qualidade da frente — risco: baixo — https://github.com/WelderBM/mix-webapp/pull/700",
      "- #701 Vitrine — risco: alto — https://github.com/WelderBM/mix-webapp/pull/701",
    ]);
  });

  it("dono/repo com ponto no meio continuam válidos", () => {
    expect(resumoPromocao([pr({ url: "https://github.com/Welder.BM/.mix-webapp/pull/700" })]).ok).toBe(true);
  });

  it("item inválido = ok false sem linha inventada", () => {
    for (const ruim of [
      pr({ risco: "médio" }),
      pr({ risco: undefined }),
      pr({ url: undefined }),
      pr({ url: "https://github.com/WelderBM/mix-webapp/pull/699" }),
      pr({ url: "http://github.com/WelderBM/mix-webapp/pull/700" }),
      pr({ url: "https://github.com/WelderBM/mix-webapp/pull/0700" }),
      pr({ url: "https://github.com/./mix-webapp/pull/700" }),
      pr({ url: "https://github.com/../mix-webapp/pull/700" }),
      pr({ url: "https://github.com/WelderBM/./pull/700" }),
      pr({ url: "https://github.com/WelderBM/../pull/700" }),
      pr({ titulo: "" }),
      pr({ titulo: "linha\nquebrada" }),
      pr({ numero: 0 }),
      pr({ numero: "700" }),
      null,
    ]) {
      const r = resumoPromocao([
        pr({ numero: 1, url: "https://github.com/WelderBM/mix-webapp/pull/1" }),
        ruim,
      ]);
      expect(r.ok).toBe(false);
      expect(r.linhas).toEqual([]);
      expect(r.motivos.length).toBeGreaterThan(0);
    }
  });

  it("link com zero à esquerda não aponta para o PR informado", () => {
    expect(resumoPromocao([pr({ url: "https://github.com/WelderBM/mix-webapp/pull/0700" })]))
      .toEqual({ ok: false, linhas: [], motivos: ["PR 1: link não aponta para o PR informado"] });
  });

  it("dono ou repo \".\"/\"..\" = link inválido", () => {
    for (const url of [
      "https://github.com/./mix-webapp/pull/700",
      "https://github.com/../mix-webapp/pull/700",
      "https://github.com/WelderBM/./pull/700",
      "https://github.com/WelderBM/../pull/700",
    ]) {
      expect(resumoPromocao([pr({ url })]))
        .toEqual({ ok: false, linhas: [], motivos: ["PR 1: link do PR inválido"] });
    }
  });

  it("número duplicado fecha", () => {
    expect(resumoPromocao([pr(), pr()]).ok).toBe(false);
  });

  it("lista vazia ou inválida fecha", () => {
    expect(resumoPromocao([])).toMatchObject({ ok: false, linhas: [] });
    expect(resumoPromocao(undefined)).toMatchObject({ ok: false, linhas: [] });
  });

  it("buraco de array esparso conta como entrada inválida", () => {
    expect(resumoPromocao(Array(1)))
      .toEqual({ ok: false, linhas: [], motivos: ["PR 1: entrada inválida"] });
    const esparso = esparsoComBuracoNoInicio(pr());
    expect(0 in esparso).toBe(false);
    expect(resumoPromocao(esparso))
      .toEqual({ ok: false, linhas: [], motivos: ["PR 1: entrada inválida"] });
  });
});

describe("sincronia doc ↔ módulo (#699)", () => {
  const manual = readFileSync(new URL("../../docs/fluxo/manual-do-agente.md", import.meta.url), "utf8");
  const rubrica = readFileSync(new URL("../../docs/fluxo/rubrica-cross-review.md", import.meta.url), "utf8");

  it("manual tem a subseção #699 entre Conflito e a seção 9", () => {
    const titulo = "### Qualidade da frente: parada, integração e saída (#699)";
    const secao = manual.indexOf(titulo);
    expect(secao).toBeGreaterThan(manual.indexOf("### Conflito"));
    expect(manual.indexOf("### Conflito")).toBeGreaterThanOrEqual(0);
    expect(secao).toBeLessThan(manual.indexOf("## 9. Revisão automática e o pr-gate"));
  });

  it("manual cita teto, SLAs e o módulo", () => {
    expect(manual).toContain(`**${TETO_RODADAS} rodadas**`);
    expect(manual).toContain(`**${SLA_RECONHECER_MIN} min**`);
    expect(manual).toContain(`**${SLA_ALERTA_MIN} min**`);
    expect(manual).toContain("scripts/mami/frente-qualidade.mjs");
  });

  it("rubrica tem a seção #699 entre Regras gerais e Visual", () => {
    const secao = rubrica.indexOf("## Critério de severidade e aceite da issue (#699)");
    expect(secao).toBeGreaterThan(rubrica.indexOf("## Regras gerais"));
    expect(rubrica.indexOf("## Regras gerais")).toBeGreaterThanOrEqual(0);
    expect(secao).toBeLessThan(rubrica.indexOf("## 1. Visual"));
    expect(rubrica).toContain("scripts/mami/frente-qualidade.mjs");
  });

  it("modelo de veredito tem rodadas e aceite por item", () => {
    const modelo = rubrica.slice(rubrica.indexOf("## Modelo de veredito"));
    expect(modelo).toContain(`Rodadas: <n>/${TETO_RODADAS}`);
    expect(modelo).toContain("Aceite por item:");
    expect(modelo).toContain("Head: <SHA completo>");
    expect(modelo).toContain("Veredito: 0 bloqueantes");
  });
});
