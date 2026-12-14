import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { avaliar, formatarSaida, validarVereditoChefe } from "./gate.mjs";
const sha = "a".repeat(40);
describe("mami/gate estados", () => {
  it("liberado: CI verde + veredito 0 no SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}}).estado).toBe("liberado"));
  it("pendente sem veredito, não vermelho", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:null}).estado).toBe("pendente"));
  it("pendente CI rodando", () =>
    expect(avaliar({sha, checks:{ci:"pending"}, veredito:{bloqueantes:0,sha}}).estado).toBe("pendente"));
  it("bloqueado bloqueantes>0", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:2,sha}}).estado).toBe("bloqueado"));
  it("bloqueado veredito outro SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("bloqueado CI falhou e restrito", () => {
    expect(avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true}).estado).toBe("bloqueado");
  });
  it("restrito liberado com autorização do dono no head SHA exato", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("liberado"));
  it("restrito bloqueado com autorização de outro SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("restrito bloqueado com autorização inválida", () => {
    for (const autorizacao of [null, {}, {sha:"curto"}, {sha:123}, "sim"])
      expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao}).estado).toBe("bloqueado");
  });
  it("autorização não dispensa CI nem veredito", () => {
    expect(avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:1,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:null, restrito:true, autorizacao:{sha}}).estado).toBe("pendente");
  });
  it("saída sempre 'estado: detalhe' para o workflow extrair o estado (#633)", () => {
    const liberado = avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}});
    expect(formatarSaida(liberado)).toBe("liberado: dev");
    expect(formatarSaida(liberado).split(":")[0]).toBe("liberado");
    const pendente = avaliar({sha, checks:{ci:"success"}, veredito:null});
    expect(formatarSaida(pendente).split(":")[0]).toBe("pendente");
    const bloqueado = avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}});
    expect(formatarSaida(bloqueado).split(":")[0]).toBe("bloqueado");
  });
  it("workflow publica pendente como in_progress, nunca completed/neutral (#637)", () => {
    const workflow = readFileSync(
      new URL("../../.github/workflows/mami-gate.yml", import.meta.url),
      "utf8"
    );
    // neutral satisfaz required check no GitHub: pendente precisa ficar
    // in_progress (sem conclusão) pra segurar o merge sem vermelho.
    expect(workflow).toContain('pendente) status=in_progress; conclusao="" ;;');
    expect(workflow).toContain("liberado) status=completed; conclusao=success ;;");
    expect(workflow).toContain("*) status=completed; conclusao=failure ;;");
    expect(workflow).not.toContain("conclusao=neutral");
    expect(workflow).toContain("-f status=\"$status\"");
  });
});

import { TRANSICOES, ESTADOS, normalizarEstado, validarTransicao } from "./gate.mjs";
const base = { sha, checks: { ci: "success" }, veredito: { bloqueantes: 0, sha } };
describe("mami/gate revisor-chefe (#681)", () => {
  const implementador = "codex 1";
  const vereditoChefe = { chefe: "agy-gemini", rubrica: "workflow", bloqueantes: 0, importantes: 0, sha };
  const entrada = { ...base, implementador, vereditoChefe };
  const revisar = (campos) => avaliar({ ...entrada, vereditoChefe: { ...vereditoChefe, ...campos } });

  it("libera com chefe válido no head e mantém compatibilidade sem os dois campos", () => {
    expect(avaliar(base).estado).toBe("liberado");
    expect(avaliar(entrada).estado).toBe("liberado");
    expect(revisar({ chefe: "codex 2", sha: sha.toUpperCase() }).estado).toBe("liberado");
  });
  it("aguarda veredito nulo ou ausente sem vermelho", () => {
    for (const dados of [{ ...entrada, vereditoChefe: null }, { ...base, implementador }]) {
      expect(formatarSaida(avaliar(dados))).toBe("pendente: aguardando veredito do revisor-chefe");
    }
  });
  it("valida implementador e head antes de aguardar o chefe", () => {
    expect(avaliar({ ...base, vereditoChefe: null }).estado).toBe("bloqueado");
    for (const valor of [null, 42, " ", "---", "🛠️"])
      expect(avaliar({ ...base, implementador: valor, vereditoChefe: null }).estado).toBe("bloqueado");
    for (const head of [undefined, null, "curto", "z".repeat(40)])
      expect(validarVereditoChefe(null, implementador, head)).toEqual({
        ok: false, pendente: false, motivo: "head SHA inválido",
      });
  });
  it("bloqueia outro SHA e o próprio implementador após normalização", () => {
    expect(formatarSaida(revisar({ sha: "b".repeat(40) }))).toBe("bloqueado: veredito do chefe de outro SHA");
    for (const chefe of [implementador, "  CoDeX   1 ", "codex-1", "codex_1", "🛠️ Codex (1)",
      "codex1", "ｃｏｄｅｘ 1", "codex¹"])
      expect(revisar({ chefe }).bloqueios).toContain("chefe=implementador");
    expect(validarVereditoChefe({ ...vereditoChefe, chefe: "codex12" }, "codex 1 2", sha).motivo)
      .toBe("chefe=implementador");
    expect(avaliar({ ...base, implementador: "sessão",
      vereditoChefe: { ...vereditoChefe, chefe: "sessa\u0303o" } }).bloqueios).toContain("chefe=implementador");
  });
  it("bloqueia Russell mesmo separado por espaços e preserva russellville", () => {
    for (const chefe of ["russell", " Russell-sessão ", "RUSSELL_2", "russell2",
      "@russell", "🎩 russell", "claude-russell", "rússell", "2russell3",
      "ｒｕｓｓｅｌｌ", "r u s s e l l", "r u s s e l l 2 chefe", "chefe r u s s e l l", "russell ville"])
      expect(revisar({ chefe }).bloqueios).toContain("Russell não pode ser revisor-chefe");
    expect(revisar({ chefe: "russellville" }).estado).toBe("liberado");
  });
  it("aceita acentos, aliases e combinações só de rubricas conhecidas", () => {
    for (const rubrica of ["PREÇO", "visual + dados, workflow / texto",
      ["dados-firestore", "firestore", "texto-editorial", "editorial", "permissão", "workflow-permissao"]])
      expect(revisar({ rubrica }).estado).toBe("liberado");
    for (const rubrica of [undefined, " ", [], "outra", "visual+", "dados/fora", ["texto", 1]])
      expect(revisar({ rubrica }).estado).toBe("bloqueado");
  });
  it("exige zero bloqueantes e zero importantes", () => {
    for (const campo of ["bloqueantes", "importantes"])
      for (const valor of [1, -1, 0.5, "0", undefined])
        expect(revisar({ [campo]: valor }).estado).toBe("bloqueado");
  });
  it("bloqueia veredito malformado e identidade ausente ou inválida", () => {
    for (const valor of [[], {}, false, "ok", 0])
      expect(avaliar({ ...entrada, vereditoChefe: valor }).estado).toBe("bloqueado");
    for (const valor of [undefined, " ", 42, "---", "🛠️"]) {
      expect(revisar({ chefe: valor }).estado).toBe("bloqueado");
      expect(avaliar({ ...entrada, implementador: valor }).estado).toBe("bloqueado");
    }
    for (const valor of [undefined, null, "aaaaaaa"])
      expect(revisar({ sha: valor }).estado).toBe("bloqueado");
  });
  it("autorização e exceção de transição não dispensam revisão válida do chefe", () => {
    const transicao = { de: "pronta", para: "liberada" };
    for (const campos of [
      { restrito: true, autorizacao: { sha } },
      { transicao, excecaoTransicao: { ...transicao, sha } },
    ]) {
      const dados = { ...base, implementador, ...campos };
      expect(avaliar(dados).estado).toBe("pendente");
      expect(avaliar({ ...dados, vereditoChefe: {} }).estado).toBe("bloqueado");
    }
  });
  it("chefe válido não dispensa CI, veredito genérico, autorização nem transição válida", () => {
    expect(avaliar({ ...entrada, checks: { ci: "pending" } }).estado).toBe("pendente");
    expect(avaliar({ ...entrada, veredito: null }).estado).toBe("pendente");
    for (const campos of [
      { checks: { ci: "failure" } }, { veredito: { bloqueantes: 1, sha } },
      { restrito: true }, { transicao: { de: "pronta", para: "liberada" } },
    ]) expect(avaliar({ ...entrada, ...campos }).estado).toBe("bloqueado");
  });
});

describe("mami/gate máquina de estado das labels (#673)", () => {
  it("mapa explícito cobre o caminho feliz e mergeada é terminal", () => {
    expect(ESTADOS).toEqual(["pronta", "em-dev", "em-review", "liberada", "mergeada"]);
    expect(TRANSICOES.pronta).toContain("em-dev");
    expect(TRANSICOES["em-dev"]).toContain("em-review");
    expect(TRANSICOES["em-review"]).toContain("liberada");
    expect(TRANSICOES.liberada).toContain("mergeada");
    expect(TRANSICOES.mergeada).toEqual([]);
    // todo destino do mapa é um estado conhecido (sem aresta p/ o vazio)
    for (const destinos of Object.values(TRANSICOES))
      for (const destino of destinos) expect(ESTADOS).toContain(destino);
  });
  it("transições válidas do mapa liberam (label completa ou nome curto)", () => {
    for (const [de, destinos] of Object.entries(TRANSICOES))
      for (const para of destinos) {
        expect(validarTransicao(`estado:${de}`, para).ok).toBe(true);
        expect(avaliar({ ...base, transicao: { de, para } }).estado).toBe("liberado");
      }
  });
  it("pelo menos uma transição inválida por estado bloqueia, dizendo atual e próximo válido", () => {
    const invalidas = [
      ["pronta", "liberada", "estado:em-dev"],
      ["em-dev", "mergeada", "estado:em-review"],
      ["em-review", "mergeada", "estado:liberada"],
      ["liberada", "pronta", "estado:mergeada"],
      ["mergeada", "em-dev", "nenhum (estado terminal)"],
    ];
    for (const [de, para, proximo] of invalidas) {
      const r = avaliar({ ...base, transicao: { de: `estado:${de}`, para: `estado:${para}` } });
      expect(r.estado).toBe("bloqueado");
      expect(r.bloqueios.join("; ")).toContain(`estado:${de} -> estado:${para}`);
      expect(r.bloqueios.join("; ")).toContain(proximo);
      expect(formatarSaida(r).split(":")[0]).toBe("bloqueado");
    }
    // auto-transição não está no mapa: também bloqueia
    expect(avaliar({ ...base, transicao: { de: "em-dev", para: "em-dev" } }).estado).toBe("bloqueado");
  });
  it("estado desconhecido ou transição malformada falha fechado", () => {
    for (const transicao of [
      { de: "estado:voando", para: "em-dev" },
      { de: "pronta", para: "__proto__" },
      { de: "pronta" },
      { para: "em-dev" },
      { de: 1, para: "em-dev" },
      "pronta->em-dev",
      ["pronta", "em-dev"],
    ]) expect(avaliar({ ...base, transicao }).estado).toBe("bloqueado");
    expect(normalizarEstado(" Estado:Pronta ")).toBe("pronta");
    expect(normalizarEstado("reservada")).toBeNull();
    expect(normalizarEstado(null)).toBeNull();
  });
  it("exceção só com autorização do dono no head SHA e no par de/para exatos", () => {
    const transicao = { de: "pronta", para: "liberada" };
    const ok = avaliar({ ...base, transicao, excecaoTransicao: { sha, de: "estado:pronta", para: "estado:liberada" } });
    expect(ok.estado).toBe("liberado");
    expect(ok.excecoes).toEqual(["estado:pronta -> estado:liberada"]);
    expect(formatarSaida(ok)).toContain("exceção do dono");
    for (const excecaoTransicao of [
      null, {}, "sim",
      { sha: "b".repeat(40), de: "pronta", para: "liberada" }, // outro head
      { sha, de: "pronta", para: "mergeada" }, // outro par
      { sha, de: "em-dev", para: "liberada" }, // outro par
      { sha: "curto", de: "pronta", para: "liberada" },
    ]) expect(avaliar({ ...base, transicao, excecaoTransicao }).estado).toBe("bloqueado");
  });
  it("exceção não dispensa CI/veredito nem libera restrito; autorização de restrito não desculpa transição", () => {
    const transicao = { de: "pronta", para: "liberada" };
    const excecaoTransicao = { sha, de: "pronta", para: "liberada" };
    expect(avaliar({ ...base, checks: { ci: "failure" }, transicao, excecaoTransicao }).estado).toBe("bloqueado");
    expect(avaliar({ ...base, veredito: { bloqueantes: 1, sha }, transicao, excecaoTransicao }).estado).toBe("bloqueado");
    const restrito = avaliar({ ...base, restrito: true, transicao, excecaoTransicao });
    expect(restrito.estado).toBe("bloqueado");
    expect(restrito.bloqueios.join("; ")).toContain("arquivo restrito");
    expect(avaliar({ ...base, restrito: true, autorizacao: { sha }, transicao }).estado).toBe("bloqueado");
  });
  it("retrato de labels: uma estado:* por vez, desconhecida e divergência bloqueiam", () => {
    expect(avaliar({ ...base, labels: ["autonomo", "estado:em-dev"] }).estado).toBe("liberado");
    expect(avaliar({ ...base, labels: ["autonomo"] }).estado).toBe("liberado"); // sem estado: gate não opina
    expect(avaliar({ ...base, labels: ["estado:pronta", "estado:em-dev"] }).estado).toBe("bloqueado");
    expect(avaliar({ ...base, labels: ["estado:voando"] }).estado).toBe("bloqueado");
    expect(avaliar({ ...base, labels: "estado:em-dev" }).estado).toBe("bloqueado");
    expect(avaliar({ ...base, labels: [42] }).estado).toBe("bloqueado");
    const divergente = avaliar({ ...base, transicao: { de: "pronta", para: "em-dev" }, labels: ["estado:liberada"] });
    expect(divergente.estado).toBe("bloqueado");
    expect(divergente.bloqueios.join("; ")).toContain("estado:liberada");
    expect(avaliar({ ...base, transicao: { de: "pronta", para: "em-dev" }, labels: ["estado:em-dev", "reservada"] }).estado).toBe("liberado");
    // transição declarada + retrato sem a label do destino: bloqueia
    expect(avaliar({ ...base, transicao: { de: "pronta", para: "em-dev" }, labels: ["autonomo"] }).estado).toBe("bloqueado");
    // exceção aplicada aparece na saída também em pendente (nunca silenciosa)
    const pendente = avaliar({ ...base, checks: { ci: "pending" }, transicao: { de: "pronta", para: "liberada" }, excecaoTransicao: { sha, de: "pronta", para: "liberada" } });
    expect(pendente.estado).toBe("pendente");
    expect(formatarSaida(pendente)).toContain("exceção do dono");
  });
  it("sem transicao/labels o comportamento antigo não muda (workflow atual)", () => {
    expect(avaliar(base).estado).toBe("liberado");
    expect(avaliar({ ...base, transicao: null, labels: null }).estado).toBe("liberado");
  });
});
