import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { avaliarRegras as avaliar, avaliar as avaliarEntrada, formatarSaida, validarVereditoChefe } from "./gate.mjs";
const sha = "a".repeat(40);
const parecer = {
  implementador: "codex 1",
  vereditoChefe: { chefe: "agy-gemini", primeiro_votante: "claude-code", rubrica: "#675", bloqueantes: 0, importantes: 0, sha },
};
describe("mami/gate estados", () => {
  it("liberado: CI verde + veredito 0 no SHA", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}}).estado).toBe("liberado"));
  it("pendente sem veredito, não vermelho", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:null}).estado).toBe("pendente"));
  it("pendente CI rodando", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"pending"}, veredito:{bloqueantes:0,sha}}).estado).toBe("pendente"));
  it("bloqueado bloqueantes>0", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:2,sha}}).estado).toBe("bloqueado"));
  it("bloqueado veredito outro SHA", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("bloqueado CI falhou e restrito", () => {
    expect(avaliar({...parecer, sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}}).estado).toBe("bloqueado");
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true}).estado).toBe("bloqueado");
  });
  it("restrito liberado com autorização do dono no head SHA exato", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("liberado"));
  it("restrito bloqueado com autorização de outro SHA", () =>
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("restrito bloqueado com autorização inválida", () => {
    for (const autorizacao of [null, {}, {sha:"curto"}, {sha:123}, "sim"])
      expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao}).estado).toBe("bloqueado");
  });
  it("autorização não dispensa CI nem veredito", () => {
    expect(avaliar({...parecer, sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:1,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({...parecer, sha, checks:{ci:"success"}, veredito:null, restrito:true, autorizacao:{sha}}).estado).toBe("pendente");
  });
  it("saída sempre 'estado: detalhe' para o workflow extrair o estado (#633)", () => {
    const liberado = avaliar({...parecer, sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}});
    expect(formatarSaida(liberado)).toBe("liberado: dev");
    expect(formatarSaida(liberado).split(":")[0]).toBe("liberado");
    const pendente = avaliar({...parecer, sha, checks:{ci:"success"}, veredito:null});
    expect(formatarSaida(pendente).split(":")[0]).toBe("pendente");
    const bloqueado = avaliar({...parecer, sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}});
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
const semChefe = { sha, checks: { ci: "success" }, veredito: { bloqueantes: 0, sha } };
const base = { ...semChefe, ...parecer };
describe("mami/gate revisor-chefe (#681)", () => {
  const implementador = "codex 1";
  const vereditoChefe = { chefe: "agy-gemini", primeiro_votante: "claude-code", rubrica: "workflow", bloqueantes: 0, importantes: 0, sha };
  const entrada = { ...base, implementador, vereditoChefe };
  const revisar = (campos) => avaliar({ ...entrada, vereditoChefe: { ...vereditoChefe, ...campos } });

  it("libera com chefe válido no head e aguarda quando ambos faltam", () => {
    expect(avaliar(semChefe).estado).toBe("pendente");
    expect(avaliar(entrada).estado).toBe("liberado");
    expect(revisar({ chefe: "codex 2", sha: sha.toUpperCase() }).estado).toBe("liberado");
  });
  it("aguarda veredito nulo ou ausente sem vermelho", () => {
    for (const dados of [{ ...entrada, vereditoChefe: null }, { ...semChefe, implementador }]) {
      expect(formatarSaida(avaliar(dados))).toBe("pendente: aguardando veredito do revisor-chefe");
    }
  });
  it("aguarda sem voto e valida o head", () => {
    expect(avaliar({ ...base, vereditoChefe: null }).estado).toBe("pendente");
    for (const valor of [null, 42, " ", "---", "🛠️"])
      expect(avaliar({ ...base, implementador: valor, vereditoChefe: null }).estado).toBe("pendente");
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
  it("exige primeiro_votante válido e sem conflito com o chefe em validarVereditoChefe (M1)", () => {
    for (const invalido of [undefined, null, "", "   ", 42, "Claude-Code", "codex 1", "russell", "russell-bot", "orquestrador", "welderbm"]) {
      const r = validarVereditoChefe({ ...vereditoChefe, primeiro_votante: invalido }, implementador, sha);
      expect(r.ok).toBe(false);
      expect(r.pendente).toBe(false);
      expect(r.motivo).toBe("primeiro votante ausente ou inválido");
      expect(revisar({ primeiro_votante: invalido }).estado).toBe("bloqueado");
    }
    for (const conflitante of ["agy-gemini", "gemini", "antigravity"]) {
      const r = validarVereditoChefe({ ...vereditoChefe, primeiro_votante: conflitante }, implementador, sha);
      expect(r.ok).toBe(false);
      expect(r.pendente).toBe(false);
      expect(r.motivo).toBe("chefe conflita com primeiro votante");
      expect(revisar({ primeiro_votante: conflitante }).estado).toBe("bloqueado");
    }
    expect(revisar({ primeiro_votante: "claude-code" }).estado).toBe("liberado");
    expect(revisar({ primeiro_votante: "codex" }).estado).toBe("liberado");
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
      const dados = { ...semChefe, implementador, ...campos };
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

describe("entrada REST do mami/gate (#681)", () => {
  const bot = "mix-parecer[bot]";
  const user = { type: "Bot", login: bot };
  const chefe = "agy-gemini";
  const voto = {
    ...parecer.vereditoChefe,
    primeiro_votante: "claude-code",
    menores: 0,
    request_id: "req-681-01",
    review_id: 32,
  };
  const comentario = (dados, autor = user) => ({
    user: autor, body: "mami-veredito-chefe: " + JSON.stringify({ ...voto, ...dados }),
  });
  const linhaDados = (dados = {}) => {
    const v = { ...voto, ...dados };
    return "mami-execucao-dados: " + JSON.stringify({
      chefe: v.chefe,
      primeiro_votante: v.primeiro_votante,
      bloqueantes: v.bloqueantes,
      importantes: v.importantes,
      menores: v.menores ?? 0,
      sha: v.sha,
      request_id: v.request_id,
    });
  };
  const revisaoDe = (dados = {}, { id, commit_id, state = "COMMENTED", autor = user, texto = "Parecer #675", eol = "\n" } = {}) => {
    const v = { ...voto, ...dados };
    return {
      id: id ?? v.review_id,
      user: autor,
      commit_id: commit_id ?? v.sha,
      state,
      body: `mami-execucao: ${v.request_id}${eol}${linhaDados(dados)}${eol}${texto}`,
    };
  };
  const review = revisaoDe();
  const commit = (login) => ({ sha, author: { login }, commit: { author: { name: login }, message: "" } });
  const entrada = { ...semChefe, bot, chefe, total: 2, commits: [commit("alice"), commit("bob")],
    comentarios: [comentario()], revisoes: [review] };
  const estado = (dados) => avaliarEntrada({ ...entrada, ...dados }).estado;
  it("só libera 0B/0I com prova completa e mantém achados vermelhos", () => {
    expect(estado({})).toBe("liberado");
    for (const campo of ["importantes", "bloqueantes"])
      expect(estado({
        comentarios: [comentario({ [campo]: 1 })],
        revisoes: [revisaoDe({ [campo]: 1 })],
      })).toBe("bloqueado");
    expect(avaliarEntrada(base).estado).toBe("pendente");
  });
  it.each(Object.keys(voto).filter((k) => k !== "menores"))("aguarda quando falta %s, sem ressuscitar aprovação", (campo) => {
    expect(estado({ comentarios: [comentario(), comentario({ [campo]: undefined })] })).toBe("pendente");
  });
  it("recusa dono, implementador, outro bot, identidade divergente e orquestrador", () => {
    for (const login of ["WelderBM", "alice", "outro[bot]"])
      expect(estado({ comentarios: [comentario({}, { ...user, login })] })).toBe("pendente");
    for (const nome of ["Russell", "russell-bot", "orquestrador", "alice", "bob"])
      expect(estado({
        chefe: nome,
        comentarios: [comentario({ chefe: nome })],
        revisoes: [revisaoDe({ chefe: nome })],
      })).toBe("pendente");
    for (const login of [bot, "AGYgemini", null])
      expect(estado({ commits: [commit("alice"), commit(login)] })).toBe("pendente");
    for (const dados of [{ bot: "" }, { chefe: "outro" }, { total: 3 }, { comentarios: [] }, { revisoes: [] }])
      expect(estado(dados)).toBe("pendente");
  });
  it("recusa SHA antigo ou curto, contagem inválida e execução divergente", () => {
    for (const dados of [{ sha: "b".repeat(40) }, { sha: sha.slice(0, 7) }, { importantes: -1 },
      { bloqueantes: 0.1 }, { importantes: "0" }, { rubrica: "outra" }, { request_id: "../" },
      { request_id: "req-681-02" }, { review_id: 33 }])
      expect(estado({ comentarios: [comentario(dados)] })).toBe("pendente");
    for (const dados of [{ commit_id: "b".repeat(40) }, { user: { login: "alice" } }, { state: "DISMISSED" }])
      expect(estado({ revisoes: [{ ...review, ...dados }] })).toBe("pendente");
  });
  it("aceita CRLF no corpo da revisão REST sem afrouxar vínculo de request_id e dados (I1/I2)", () => {
    const ld = linhaDados();
    for (const body of [
      `mami-execucao: req-681-01\r\n${ld}\r\nParecer #675`,
      `mami-execucao: req-681-01\r\n${ld}\r\n\r\nParecer #675\r\n`,
    ]) expect(estado({ revisoes: [{ ...review, body }] })).toBe("liberado");
    for (const body of [
      `mami-execucao: req-681-01-extra\r\n${ld}\r\nParecer #675`,
      `mami-execucao: req-681-01 \r\n${ld}\r\nParecer #675`,
      "mami-execucao: req-681-01\r\nParecer #675",
      `mami-execucao: req-681-01\r\n${ld}`,
      `mami-execucao: req-681-01\r\n${ld}\r\n   \r\n`,
      null,
    ]) expect(estado({ revisoes: [{ ...review, body }] })).toBe("pendente");
  });
  it("rejeita vínculo estruturado divergente entre review e voto (I1)", () => {
    for (const divergencia of [
      { chefe: "codex" },
      { primeiro_votante: "codex" },
      { menores: 2 },
      { sha: "b".repeat(40) },
      { request_id: "req-681-99" },
    ]) {
      expect(estado({
        revisoes: [{ ...review, body: `mami-execucao: req-681-01\n${linhaDados(divergencia)}\nParecer #675` }],
      })).toBe("pendente");
    }
    // Se a review da App no SHA traz dados bloqueantes, comentário divergente 0/0 nunca rebaixa o bloqueio (I1-R2)
    for (const divergenciaBloq of [{ bloqueantes: 1 }, { importantes: 1 }]) {
      expect(estado({
        revisoes: [{ ...review, body: `mami-execucao: req-681-01\n${linhaDados(divergenciaBloq)}\nParecer #675` }],
      })).toBe("bloqueado");
    }
    // Linha mami-execucao-dados malformada
    expect(estado({
      revisoes: [{ ...review, body: "mami-execucao: req-681-01\nmami-execucao-dados: {quebrado\nParecer #675" }],
    })).toBe("pendente");
  });
  it("recusa voto sem primeiro_votante ou com conflito primeiro_votante/chefe (I2)", () => {
    expect(estado({
      comentarios: [comentario({ primeiro_votante: undefined })],
    })).toBe("pendente");
    for (const ruim of ["agy-gemini", "gemini", "antigravity", "russell", "orquestrador", "welderbm", bot, "Claude-Code", ""]) {
      expect(estado({
        comentarios: [comentario({ primeiro_votante: ruim })],
        revisoes: [revisaoDe({ primeiro_votante: ruim })],
      })).toBe("pendente");
    }
  });
  it("um veredito por SHA (I3): bloqueante seguido de aprovador no mesmo SHA continua bloqueado; dois aprovadores ficam pendentes", () => {
    // Bloqueante seguido de aprovador no mesmo SHA -> bloqueado
    const votoBloq = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 1, importantes: 0, menores: 0, request_id: "req-681-r1", review_id: 41 };
    const votoAprov = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 0, menores: 0, request_id: "req-681-r2", review_id: 42 };
    expect(estado({
      comentarios: [comentario(votoBloq), comentario(votoAprov)],
      revisoes: [revisaoDe(votoBloq), revisaoDe(votoAprov)],
    })).toBe("bloqueado");

    // Importantes > 0 seguido de aprovador no mesmo SHA -> bloqueado
    const votoImp = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 1, menores: 0, request_id: "req-681-r1", review_id: 41 };
    expect(estado({
      comentarios: [comentario(votoImp), comentario(votoAprov)],
      revisoes: [revisaoDe(votoImp), revisaoDe(votoAprov)],
    })).toBe("bloqueado");

    // Dois aprovadores distintos no mesmo SHA -> pendente (nunca liberado)
    const votoAprov1 = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 0, menores: 0, request_id: "req-681-a1", review_id: 51 };
    const votoAprov2 = { chefe: "codex", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 0, menores: 0, request_id: "req-681-a2", review_id: 52 };
    expect(estado({
      chefe: "claude-code,agy-gemini,codex",
      comentarios: [comentario(votoAprov1), comentario(votoAprov2)],
      revisoes: [revisaoDe(votoAprov1), revisaoDe(votoAprov2)],
    })).toBe("pendente");

    // Bloqueante em SHA antigo seguido de aprovador no head SHA atual -> liberado
    const shaAntigo = "b".repeat(40);
    const votoAntigo = { sha: shaAntigo, bloqueantes: 1, importantes: 0, menores: 0, request_id: "req-681-old", review_id: 31 };
    expect(estado({
      comentarios: [comentario(votoAntigo), comentario()],
      revisoes: [revisaoDe(votoAntigo), review],
    })).toBe("liberado");

    // Aprovador cuja review não é a última da App no PR -> pendente (M4)
    const reviewExtra = revisaoDe({ request_id: "req-681-extra", review_id: 99 });
    expect(estado({
      comentarios: [comentario()],
      revisoes: [review, reviewExtra],
    })).toBe("pendente");
  });
  it("I1-R2 / M4: review órfã bloqueante bloqueia mesmo sem comentário ou com aprovador posterior; órfã sem comentário nunca libera", () => {
    const orfaBloqX = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 1, importantes: 0, menores: 0, request_id: "req-681-orfa-X", review_id: 61 };
    const orfaImpX = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 1, menores: 0, request_id: "req-681-orfa-imp-X", review_id: 62 };
    const orfaAprovX = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 0, menores: 0, request_id: "req-681-orfa-aprov-X", review_id: 63 };
    const aprovY = { chefe: "agy-gemini", primeiro_votante: "claude-code", bloqueantes: 0, importantes: 0, menores: 0, request_id: "req-681-aprov-Y", review_id: 64 };

    // 1) Órfã bloqueante sozinha (sem nenhum comentário) -> bloqueado
    expect(estado({ comentarios: [], revisoes: [revisaoDe(orfaBloqX)] })).toBe("bloqueado");
    expect(estado({ comentarios: [], revisoes: [revisaoDe(orfaImpX)] })).toBe("bloqueado");

    // 2) Órfã bloqueante X (sem comentário) + aprovador completo Y (0/0/0) no mesmo SHA -> bloqueado (em qualquer ordem)
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(orfaBloqX), revisaoDe(aprovY)],
    })).toBe("bloqueado");
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(aprovY), revisaoDe(orfaBloqX)],
    })).toBe("bloqueado");
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(orfaImpX), revisaoDe(aprovY)],
    })).toBe("bloqueado");

    // 3) Órfã aprovadora sem comentário + aprovador completo no mesmo SHA -> pendente (nunca liberado)
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(orfaAprovX), revisaoDe(aprovY)],
    })).toBe("pendente");
    expect(estado({
      comentarios: [],
      revisoes: [revisaoDe(orfaAprovX)],
    })).toBe("pendente");

    // 4) Órfã malformada da App no mesmo SHA + aprovador completo -> pendente (nunca liberado)
    const reviewOrfaMalformada = {
      id: 65,
      user,
      commit_id: sha,
      state: "COMMENTED",
      body: "mami-execucao: req-681-orfa-malf\nmami-execucao-dados: {quebrado\nParecer #675",
    };
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [reviewOrfaMalformada, revisaoDe(aprovY)],
    })).toBe("pendente");

    // 5) Regressão: caminho normal sem órfã (e com órfã bloqueante em SHA antigo) -> liberado
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(aprovY)],
    })).toBe("liberado");
    const orfaBloqShaAntigo = { ...orfaBloqX, sha: "b".repeat(40) };
    expect(estado({
      comentarios: [comentario(aprovY)],
      revisoes: [revisaoDe(orfaBloqShaAntigo), revisaoDe(aprovY)],
    })).toBe("liberado");
  });
  it("M2: comentário da App malformado que se apresenta como veredito deixa pendente sem quebrar comentários não-veredito", () => {
    // JSON quebrado ou SHA malformado antes de um aprovador válido -> pendente (não ignorado)
    for (const corpoRuim of [
      "mami-veredito-chefe: {json quebrado",
      "mami-veredito-chefe: []",
      "mami-veredito-chefe: null",
      'mami-veredito-chefe: {"sha":"curto","chefe":"agy-gemini"}',
      'mami-veredito-chefe: {"chefe":"agy-gemini"}',
    ]) {
      expect(estado({
        comentarios: [{ user, body: corpoRuim }, comentario()],
        revisoes: [review],
      })).toBe("pendente");
    }
    // Comentário da App malformado não mascara um veredito bloqueante válido no SHA
    const votoBloq = { bloqueantes: 1, importantes: 0, request_id: "req-681-bloq-m2", review_id: 71 };
    expect(estado({
      comentarios: [{ user, body: "mami-veredito-chefe: {json quebrado" }, comentario(votoBloq)],
      revisoes: [revisaoDe(votoBloq)],
    })).toBe("bloqueado");
    // Comentário da App que NÃO se apresenta como veredito não quebra a liberação
    expect(estado({
      comentarios: [{ user, body: "Aviso informativo da App sem prefixo de veredito." }, comentario()],
      revisoes: [review],
    })).toBe("liberado");
  });
  it("barra trailers Co-Authored-By reais (incluindo espaço inicial e e-mail), autores equivalentes e committer bot (I4/M6)", () => {
    const commitMsg = (message, extras = {}) => ({
      sha,
      author: { login: "WelderBM" },
      committer: { login: "WelderBM" },
      commit: { author: { name: "Welder Barroso de Melo" }, committer: { name: "Welder Barroso de Melo" }, message },
      ...extras,
    });
    const comChefe = (chefeNome, commits) => {
      const pv = chefeNome === "claude-code" ? "codex" : "claude-code";
      return estado({
        chefe: chefeNome,
        total: commits.length,
        commits,
        comentarios: [comentario({ chefe: chefeNome, primeiro_votante: pv })],
        revisoes: [revisaoDe({ chefe: chefeNome, primeiro_votante: pv })],
      });
    };
    // claude-code bloqueado por trailers/autores reais de Claude (incluindo espaço inicial e e-mail)
    for (const msg of [
      "fix: ajuste\n\nCo-Authored-By: Claude Code (implementador, modo texto via Russell)",
      "fix: ajuste\r\n\r\nCo-Authored-By: Claude <noreply@anthropic.com>",
      "fix: ajuste\n\n  Co-authored-by: Assistente <noreply@anthropic.com>",
    ]) expect(comChefe("claude-code", [commitMsg(msg)])).toBe("pendente");
    expect(comChefe("claude-code", [commitMsg("fix: ajuste", {
      commit: { author: { name: "Claude Code (implementador)" }, message: "fix: ajuste" },
    })])).toBe("pendente");

    // agy-gemini bloqueado por trailers/autores reais de Antigravity/Gemini (incluindo espaço inicial e e-mail)
    for (const msg of [
      "fix: ajuste\n\nCo-Authored-By: Antigravity (Gemini) <noreply@google.com>",
      "fix: ajuste\n\nCo-Authored-By: Gemini (Antigravity) <noreply@google.com>",
      "fix: ajuste\n\nCo-Authored-By: Antigravity <noreply@google.com>",
      "fix: ajuste\n\n\tCo-authored-by: Assistente <gemini@google.com>",
    ]) expect(comChefe("agy-gemini", [commitMsg(msg)])).toBe("pendente");
    expect(comChefe("agy-gemini", [commitMsg("fix: ajuste", {
      commit: { author: { name: "Antigravity (Gemini)" }, message: "fix: ajuste" },
    })])).toBe("pendente");

    // codex bloqueado por trailers/autores reais de Codex (incluindo espaço inicial e e-mail)
    for (const msg of [
      "fix: ajuste\n\nCo-Authored-By: Codex <noreply@openai.com>",
      "fix: ajuste\n\nCo-Authored-By: OpenAI Codex <noreply@openai.com>",
      "fix: ajuste\n\n   Co-authored-by: Assistente <dev@openai.com>",
    ]) expect(comChefe("codex", [commitMsg(msg)])).toBe("pendente");

    // committer da App/bot ou do próprio chefe é barrado; e-mail do bot no trailer também é barrado (M6)
    for (const committer of [{ login: bot }, { login: "mix-parecer" }, { login: "agy-gemini" }])
      expect(comChefe("agy-gemini", [commitMsg("fix: ajuste", { committer })])).toBe("pendente");
    expect(comChefe("agy-gemini", [commitMsg("fix: ajuste", {
      commit: { author: { name: "Welder Barroso de Melo" }, committer: { name: bot }, message: "fix: ajuste" },
    })])).toBe("pendente");
    expect(comChefe("agy-gemini", [commitMsg("fix: ajuste\n\nCo-Authored-By: <noreply@example.com>")])).toBe("pendente");
    expect(comChefe("agy-gemini", [commitMsg("fix: ajuste\n\nCo-Authored-By: Fulano <>")])).toBe("pendente");
    expect(comChefe("agy-gemini", [commitMsg(`fix: ajuste\n\n  Co-Authored-By: Assistente <99+${bot}@users.noreply.github.com>`)])).toBe("pendente");

    // revisão cruzada entre agentes distintos continua liberada (mesmo com espaço inicial no trailer de outro agente)
    expect(comChefe("agy-gemini", [commitMsg(
      "fix: ajuste\n\n  Co-Authored-By: Codex <noreply@openai.com>",
      { committer: { login: "web-flow" } },
    )])).toBe("liberado");
    expect(comChefe("agy-gemini", [commitMsg(
      "fix: ajuste\n\nCo-Authored-By: Claude Code (implementador, modo texto via Russell)",
      { committer: null },
    )])).toBe("liberado");
    expect(comChefe("claude-code", [commitMsg(
      "fix: ajuste\n\nCo-Authored-By: Antigravity (Gemini) <noreply@google.com>",
    )])).toBe("liberado");
  });
  it("falha fechado sem exceção quando commit tem author/message ausentes ou malformados", () => {
    for (const ruim of [
      null,
      { sha, author: { login: "alice" } },
      { sha, author: { login: "alice" }, commit: {} },
      { sha, author: { login: "alice" }, commit: { author: null, message: "" } },
      { sha, author: { login: "alice" }, commit: { author: { name: "alice" }, message: null } },
      { sha, author: { login: "alice" }, commit: { author: { name: "alice" }, message: "" }, committer: "bot" },
    ]) expect(estado({ total: 1, commits: [ruim] })).toBe("pendente");
  });
  it("aceita MAMI_CHEFE como allowlist e aplica conflito ao chefe real do voto (#783)", () => {
    const lista = "claude-code,agy-gemini,codex";
    for (const nome of ["claude-code", "agy-gemini", "codex"]) {
      const pv = nome === "claude-code" ? "codex" : "claude-code";
      expect(estado({
        chefe: lista,
        comentarios: [comentario({ chefe: nome, primeiro_votante: pv })],
        revisoes: [revisaoDe({ chefe: nome, primeiro_votante: pv })],
      })).toBe("liberado");
    }
    // espaços ao redor das vírgulas e normalização de caixa na allowlist
    expect(estado({
      chefe: " Claude-Code , agy-gemini , CODEX ",
      comentarios: [comentario({ chefe: "claude-code", primeiro_votante: "codex" })],
      revisoes: [revisaoDe({ chefe: "claude-code", primeiro_votante: "codex" })],
    })).toBe("liberado");
    // valor único continua funcionando
    expect(estado({
      chefe: "codex",
      comentarios: [comentario({ chefe: "codex", primeiro_votante: "claude-code" })],
      revisoes: [revisaoDe({ chefe: "codex", primeiro_votante: "claude-code" })],
    })).toBe("liberado");
    // voto fora da lista -> pendente
    expect(estado({
      chefe: lista,
      comentarios: [comentario({ chefe: "outro-agente", primeiro_votante: "claude-code" })],
      revisoes: [revisaoDe({ chefe: "outro-agente", primeiro_votante: "claude-code" })],
    })).toBe("pendente");
    // item vazio, malformado ou proibido na lista -> pendente (fail-closed)
    for (const ruim of [
      "",
      " , ",
      "claude-code,",
      ",agy-gemini",
      "claude-code,,codex",
      "claude-code,agy_gemini",
      "claude-code,russell,codex",
      "claude-code,orquestrador",
      "claude-code,WelderBM",
    ]) {
      expect(estado({
        chefe: ruim,
        comentarios: [comentario({ chefe: "claude-code", primeiro_votante: "codex" })],
        revisoes: [revisaoDe({ chefe: "claude-code", primeiro_votante: "codex" })],
      })).toBe("pendente");
    }
    // conflito aplicado ao chefe real do voto, não à allowlist inteira
    const commitCodex = {
      sha,
      author: { login: "WelderBM" },
      commit: { author: { name: "Welder Barroso" }, message: "fix: ajuste\n\nCo-Authored-By: Codex <noreply@openai.com>" },
    };
    expect(estado({
      chefe: lista,
      total: 1,
      commits: [commitCodex],
      comentarios: [comentario({ chefe: "codex", primeiro_votante: "claude-code" })],
      revisoes: [revisaoDe({ chefe: "codex", primeiro_votante: "claude-code" })],
    })).toBe("pendente");
    expect(estado({
      chefe: lista,
      total: 1,
      commits: [commitCodex],
      comentarios: [comentario({ chefe: "agy-gemini", primeiro_votante: "claude-code" })],
      revisoes: [revisaoDe({ chefe: "agy-gemini", primeiro_votante: "claude-code" })],
    })).toBe("liberado");
  });
});

it("o caminho automático exige sucesso do mesmo PR e fixa o head no merge", () => {
  const workflow = (nome) => readFileSync(new URL(`../../.github/workflows/${nome}.yml`, import.meta.url), "utf8");
  const gate = workflow("mami-gate");
  const auto = workflow("claude-pr-review");
  expect(gate).toContain('external_id="pr-$PR"');
  expect(gate).toContain("vars.MAMI_CHEFE_BOT");
  expect(gate).toContain("/tmp/comentarios.json");
  expect(gate).not.toContain('gh pr view "$PR" --json comments');
  expect(auto).toContain('gh api --paginate "repos/$GH_REPO/commits/$SHA/check-runs?check_name=mami%2Fgate&filter=all&per_page=100"');
  expect(auto).toContain('jq -se --arg id "pr-$PR" \'[.[].check_runs[] | select(.app.slug == "github-actions" and .external_id == $id)]');
  expect(auto).toContain('max_by(.id) | .status == "completed" and .conclusion == "success"');
  expect(auto).toContain('gh pr merge "$PR" --merge --match-head-commit "$SHA"');
});
