// Gate determinístico mami/gate: fail-closed sem falso vermelho.
// Estados: liberado | pendente (in_progress, sem vermelho) | bloqueado (vermelho).
// Pendente: CI ainda rodando ou veredito ainda não postado — não é falha,
// é espera; o workflow reexecuta em issue_comment/workflow_run/check_run.
// Bloqueado: bloqueantes>0, veredito de outro SHA, CI falhou, arquivo restrito
// sem autorização do dono vinculada ao head SHA exato, transição de label
// fora do mapa de estados (#673).
// Autorização: comentário do dono "Dono: autorizo arquivo restrito <head sha>"
// extraído pelo workflow para autorizacao:{sha}; só libera restrito naquele SHA,
// nunca dispensa CI verde nem veredito 0 bloqueantes.
//
// #681: a entrada do workflow passa por extrairParecer antes da avaliação.
//
// Máquina de estado das labels (#673): o estado da frente é UMA label
// estado:* por vez, e só anda pelas transições do mapa abaixo. O gate
// recebe a transição tentada em transicao:{de,para} (label completa
// "estado:pronta" ou nome curto "pronta") e, opcionalmente, o retrato
// pós-transição em labels:[...]. Transição fora do mapa bloqueia com o
// estado atual e o próximo válido — não há caminho manual silencioso:
// a única exceção é excecaoTransicao:{sha,de,para}, que o workflow só
// pode preencher a partir de comentário do dono (linha exata em
// docs/mami/estados-labels.md), vinculada ao head SHA e ao par de/para
// exatos. Exceção de transição não libera arquivo restrito, autorização
// de restrito não desculpa transição, e nenhuma das duas dispensa CI
// verde nem veredito 0 bloqueantes. Sem transicao/labels no JSON o gate
// não opina sobre labels (compatível com o workflow atual, que ainda
// não alimenta esses campos — fiação é arquivo restrito, ver doc).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Mapa explícito: estado atual -> próximos estados válidos.
// pronta -> em-dev -> em-review -> liberada -> mergeada é o caminho
// feliz; as voltas são retrabalho/pausa nomeados, não atalhos:
// em-dev -> pronta (liberação/pausa da reserva), em-review -> em-dev
// (bloqueante na revisão), liberada -> em-review (head novo pede
// re-revisão) e liberada -> em-dev (CI quebrou / correção). mergeada
// é terminal: nenhum próximo válido.
export const TRANSICOES = Object.freeze({
  pronta: Object.freeze(["em-dev"]),
  "em-dev": Object.freeze(["em-review", "pronta"]),
  "em-review": Object.freeze(["liberada", "em-dev"]),
  liberada: Object.freeze(["mergeada", "em-review", "em-dev"]),
  mergeada: Object.freeze([]),
});
export const ESTADOS = Object.freeze(Object.keys(TRANSICOES));
const TRANSICOES_MAP = new Map(Object.entries(TRANSICOES));

/** "estado:pronta" | "pronta" -> "pronta"; qualquer outra coisa -> null. */
export function normalizarEstado(valor) {
  if (typeof valor !== "string") return null;
  const nome = valor.trim().toLowerCase().replace(/^estado:/, "");
  return TRANSICOES_MAP.has(nome) ? nome : null;
}

const rotulo = (estado) => `estado:${estado}`;
const proximosValidos = (de) =>
  TRANSICOES_MAP.get(de).length
    ? TRANSICOES_MAP.get(de).map(rotulo).join(", ")
    : "nenhum (estado terminal)";

/**
 * Valida uma transição de label. Devolve {ok, de, para, excecao, motivo}:
 * ok só dentro do mapa ou com exceção do dono vinculada ao head SHA e
 * ao par de/para exatos. motivo sempre diz o estado atual e o próximo
 * válido quando bloqueia.
 */
export function validarTransicao(deBruto, paraBruto, excecao, shaHead) {
  const de = normalizarEstado(deBruto);
  const para = normalizarEstado(paraBruto);
  if (!de || !para) {
    return {
      ok: false, de, para, excecao: false,
      motivo: `transição de label desconhecida: de=${JSON.stringify(deBruto ?? null)} para=${JSON.stringify(paraBruto ?? null)}; estados válidos: ${ESTADOS.map(rotulo).join(", ")}`,
    };
  }
  if (TRANSICOES_MAP.get(de).includes(para)) {
    return { ok: true, de, para, excecao: false, motivo: null };
  }
  const excecaoValida = excecao != null && typeof excecao === "object" && !Array.isArray(excecao)
    && typeof shaHead === "string" && /^[0-9a-f]{40}$/i.test(shaHead)
    && typeof excecao.sha === "string" && /^[0-9a-f]{40}$/i.test(excecao.sha)
    && excecao.sha.toLowerCase() === shaHead.toLowerCase()
    && normalizarEstado(excecao.de) === de
    && normalizarEstado(excecao.para) === para;
  if (excecaoValida) return { ok: true, de, para, excecao: true, motivo: null };
  return {
    ok: false, de, para, excecao: false,
    motivo: `transição de label inválida: ${rotulo(de)} -> ${rotulo(para)}; de ${rotulo(de)} o próximo válido é: ${proximosValidos(de)}; exceção exige autorização registrada do dono vinculada ao head SHA e a este par de/para`,
  };
}

const RUBRICAS = new Set([
  "#675", "visual", "dados", "workflow", "preco", "texto",
  "dados-firestore", "firestore", "texto-editorial", "editorial",
  "permissao", "workflow-permissao",
]);
const identidade = (valor) =>
  typeof valor === "string"
    ? valor.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    : "";
const rubricaConhecida = (item) => typeof item === "string"
  && item.split(/[+,/]/).every((token) =>
    RUBRICAS.has(token.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")));

export function validarVereditoChefe(vereditoChefe, implementador, shaHead) {
  const v = vereditoChefe;
  const bloquear = (motivo) => ({ ok: false, pendente: false, motivo });
  const autor = identidade(implementador);
  if (!autor) return bloquear("implementador ausente ou inválido");
  if (typeof shaHead !== "string" || !/^[0-9a-f]{40}$/i.test(shaHead)) return bloquear("head SHA inválido");
  if (v == null) return { ok: false, pendente: true, motivo: "aguardando veredito do revisor-chefe" };
  if (typeof v !== "object" || Array.isArray(v)) return bloquear("veredito do chefe malformado");
  const chefe = identidade(v.chefe);
  if (!chefe) return bloquear("revisor-chefe ausente ou inválido");
  // Na dúvida, tratamos "codex 1 2" e "codex12" como a mesma sessão.
  const chefeCompacto = chefe.replaceAll(" ", "");
  if (chefeCompacto === autor.replaceAll(" ", "")) return bloquear("chefe=implementador");
  // Só abrimos exceção para uma palavra contínua como "russellville".
  if (chefeCompacto.includes("russell") && !/^russell\p{L}+$/u.test(chefe)) {
    return bloquear("Russell não pode ser revisor-chefe");
  }
  if (!votanteValido(v.primeiro_votante)) {
    return bloquear("primeiro votante ausente ou inválido");
  }
  if (conflitaIdentidade(v.chefe, v.primeiro_votante)) {
    return bloquear("chefe conflita com primeiro votante");
  }
  const rubricas = Array.isArray(v.rubrica) ? v.rubrica : [v.rubrica];
  if (!rubricas.length || !rubricas.every(rubricaConhecida)) {
    return bloquear("rubrica do chefe ausente ou desconhecida");
  }
  if (typeof v.sha !== "string" || !/^[0-9a-f]{40}$/i.test(v.sha)) return bloquear("veredito do chefe sem SHA válido");
  if (v.sha.toLowerCase() !== shaHead.toLowerCase()) return bloquear("veredito do chefe de outro SHA");
  for (const campo of ["bloqueantes", "importantes"]) {
    if (!Number.isInteger(v[campo]) || v[campo] < 0)
      return bloquear(`veredito do chefe exige inteiro não negativo em ${campo}`);
    if (v[campo] > 0) return bloquear(`veredito do chefe: ${v[campo]} ${campo}`);
  }
  return { ok: true, pendente: false, motivo: null };
}

const compacto = (s) => (typeof s === "string" ? s : "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const tokens = (s) => (typeof s === "string" ? s : "")
  .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .split(/[^a-z0-9]+/).filter(Boolean);
const FAMILIAS_AGENTE = [
  new Set(["claude", "claudecode", "anthropic"]),
  new Set(["gemini", "antigravity", "agy", "agygemini"]),
  new Set(["codex", "openai", "chatgpt", "gpt"]),
];
function familiasDe(valor) {
  const encontradas = new Set();
  const chaves = [...tokens(valor), compacto(valor)].map((t) => t.replace(/\d+$/, "")).filter(Boolean);
  for (let i = 0; i < FAMILIAS_AGENTE.length; i++) {
    if (chaves.some((k) => FAMILIAS_AGENTE[i].has(k))) encontradas.add(i);
  }
  return encontradas;
}
export function conflitaIdentidade(alvo, candidato) {
  const alvoC = compacto(alvo);
  const candC = compacto(candidato);
  if (!alvoC || !candC) return false;
  if (alvoC === candC) return true;
  const alvoTokens = tokens(alvo);
  const candTokens = new Set(tokens(candidato));
  if (alvoTokens.length > 0 && alvoTokens.every((t) => candTokens.has(t))) return true;
  const famAlvo = familiasDe(alvo);
  if (famAlvo.size > 0) {
    const famCand = familiasDe(candidato);
    for (const f of famAlvo) if (famCand.has(f)) return true;
  }
  return false;
}

export const PREFIXO_DADOS_EXECUCAO = "mami-execucao-dados:";

export function parseDadosExecucao(linha) {
  if (typeof linha !== "string" || !linha.startsWith(`${PREFIXO_DADOS_EXECUCAO} `)) return null;
  let dados;
  try {
    dados = JSON.parse(linha.slice(PREFIXO_DADOS_EXECUCAO.length));
  } catch {
    return null;
  }
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return null;
  if (typeof dados.chefe !== "string" || !dados.chefe
    || typeof dados.primeiro_votante !== "string" || !dados.primeiro_votante
    || !Number.isSafeInteger(dados.bloqueantes) || dados.bloqueantes < 0
    || !Number.isSafeInteger(dados.importantes) || dados.importantes < 0
    || !Number.isSafeInteger(dados.menores) || dados.menores < 0
    || typeof dados.sha !== "string" || !/^[0-9a-f]{40}$/i.test(dados.sha)
    || typeof dados.request_id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(dados.request_id)) {
    return null;
  }
  return dados;
}

export function dadosExecucaoBatem(dados, esperado) {
  if (!dados || typeof dados !== "object" || !esperado || typeof esperado !== "object") return false;
  const menoresEsperado = Object.hasOwn(esperado, "menores") ? esperado.menores : 0;
  return dados.chefe === esperado.chefe
    && dados.primeiro_votante === esperado.primeiro_votante
    && dados.bloqueantes === esperado.bloqueantes
    && dados.importantes === esperado.importantes
    && Number.isSafeInteger(menoresEsperado)
    && dados.menores === menoresEsperado
    && dados.sha === esperado.sha
    && dados.request_id === esperado.request_id;
}

export function criarEhBot(bot) {
  const botSlug = bot.replace(/\[bot\]$/i, "");
  const botCompacto = compacto(bot);
  const botSlugCompacto = compacto(botSlug);
  return (valor) => {
    const c = compacto(valor);
    if (!c) return false;
    if (valor === bot || c === botCompacto || c === botSlugCompacto) return true;
    if (typeof valor === "string" && valor.includes("@")) {
      const local = valor.split("@")[0];
      const partes = [local, ...local.split("+")];
      if (partes.some((p) => {
        const pc = compacto(p);
        return Boolean(pc) && (pc === botCompacto || pc === botSlugCompacto);
      })) return true;
      if (conflitaIdentidade(botSlug, valor)) return true;
    }
    return false;
  };
}

export function extrairTrailersCoAutor(mensagem) {
  if (typeof mensagem !== "string") return [];
  const trailers = [];
  for (const m of mensagem.matchAll(/^[ \t]*Co-authored-by:[ \t]*([^\r\n]*)/gim)) {
    const bruto = m[1];
    const idxAbre = bruto.indexOf("<");
    const nome = (idxAbre === -1 ? bruto : bruto.slice(0, idxAbre)).trim();
    const emails = [];
    if (idxAbre !== -1) {
      const resto = bruto.slice(idxAbre);
      const encontrados = [...resto.matchAll(/<([^>]*)>/g)];
      if (encontrados.length === 0) {
        emails.push(resto.slice(1).trim());
      } else {
        for (const e of encontrados) emails.push(e[1].trim());
      }
    }
    trailers.push({ nome, emails });
  }
  return trailers;
}

function votanteValido(valor) {
  return typeof valor === "string"
    && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(valor)
    && !/russell|orquestrador|welderbm/.test(compacto(valor));
}

function commitsIndependentes(commits, total, sha, chefeVoto, ehBot) {
  // O endpoint de commits do PR pode truncar a lista. Sem autoria
  // resolvida pelo GitHub ou com conjunto incompleto não há independência.
  if (!total || commits.length !== total || commits.at(-1)?.sha !== sha) return false;
  for (const c of commits) {
    if (!c || typeof c !== "object") return false;
    const autor = c.author?.login;
    if (typeof autor !== "string" || !compacto(autor) || ehBot(autor) || conflitaIdentidade(chefeVoto, autor)) return false;
    if (c.committer != null) {
      if (typeof c.committer !== "object" || Array.isArray(c.committer)) return false;
      const committer = c.committer.login;
      if (committer != null) {
        if (typeof committer !== "string" || !compacto(committer)
          || ehBot(committer) || conflitaIdentidade(chefeVoto, committer)) return false;
      }
    }
    if (!c.commit || typeof c.commit !== "object") return false;
    const autorNome = c.commit.author?.name;
    const mensagem = c.commit.message;
    if (typeof autorNome !== "string" || typeof mensagem !== "string") return false;
    const autorEmail = c.commit.author?.email;
    if (autorEmail != null && (typeof autorEmail !== "string" || !compacto(autorEmail)
      || ehBot(autorEmail) || conflitaIdentidade(chefeVoto, autorEmail))) return false;
    if (c.commit.committer != null && (typeof c.commit.committer !== "object" || Array.isArray(c.commit.committer))) return false;
    const committerNome = c.commit.committer?.name;
    if (committerNome != null && typeof committerNome !== "string") return false;
    const committerEmail = c.commit.committer?.email;
    if (committerEmail != null && (typeof committerEmail !== "string" || !compacto(committerEmail)
      || ehBot(committerEmail) || conflitaIdentidade(chefeVoto, committerEmail))) return false;
    const identidades = [
      autorNome,
      ...(committerNome != null ? [committerNome] : []),
    ];
    for (const trailer of extrairTrailersCoAutor(mensagem)) {
      identidades.push(trailer.nome, ...trailer.emails);
    }
    if (identidades.some((id) => !compacto(id) || ehBot(id) || conflitaIdentidade(chefeVoto, id))) return false;
  }
  return true;
}

// Dados REST do próprio PR. A App dedicada atesta a publicação; chefe aceita
// valor único ou allowlist separada por vírgula. Bloqueante no mesmo SHA nunca
// é sobrescrito; múltiplos aprovadores distintos no mesmo SHA ficam pendentes.
function parseChefesPermitidos(chefe) {
  if (typeof chefe !== "string") return null;
  const itens = chefe.split(",").map((item) => item.trim());
  if (!itens.length) return null;
  const permitidos = new Set();
  for (const item of itens) {
    if (!item || !/^[a-z0-9]+(-[a-z0-9]+)*$/i.test(item)
      || /russell|orquestrador|welderbm/.test(compacto(item))) return null;
    permitidos.add(item.toLowerCase());
  }
  return permitidos;
}

function extrairParecer({ bot, chefe, comentarios = [], revisoes = [], commits = [], total, sha }) {
  if (![comentarios, revisoes, commits].every(Array.isArray)) return null;
  if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) return null;
  const chefesPermitidos = parseChefesPermitidos(chefe);
  if (typeof bot !== "string" || !/^[a-z0-9-]+\[bot\]$/i.test(bot)
    || /^(github-actions|welderbm)\[/i.test(bot) || /russell|orquestrador/.test(compacto(bot))
    || !chefesPermitidos) return null;
  const daApp = (item) => item?.user?.type === "Bot" && item.user.login === bot;
  const ehBot = criarEhBot(bot);
  const prefixo = "mami-veredito-chefe:";
  const revisoesApp = revisoes.filter(daApp);
  const ultimaRevisaoApp = revisoesApp.at(-1) ?? null;
  const comentariosVeredito = comentarios.filter(
    (c) => daApp(c) && typeof c.body === "string" && c.body.trim().startsWith(prefixo),
  );
  const revisoesAppNoSha = revisoesApp.filter((r) => {
    const mesmoCommit = typeof r?.commit_id === "string" && r.commit_id.toLowerCase() === sha.toLowerCase();
    if (mesmoCommit) return true;
    const linhasRev = typeof r?.body === "string" ? r.body.split(/\r?\n/) : [];
    const dadosRev = parseDadosExecucao(linhasRev[1]);
    return dadosRev != null && dadosRev.sha.toLowerCase() === sha.toLowerCase();
  });
  if (!comentariosVeredito.length && !revisoesAppNoSha.length) return null;

  const registros = [];
  const revisoesVinculadasSet = new Set();
  for (const comentario of comentariosVeredito) {
    let voto;
    try { voto = JSON.parse(comentario.body.trim().slice(prefixo.length)); }
    catch { registros.push({ status: "invalido" }); continue; }
    if (!voto || typeof voto !== "object" || Array.isArray(voto)) {
      registros.push({ status: "invalido" });
      continue;
    }
    if (typeof voto.sha !== "string" || !/^[0-9a-f]{40}$/i.test(voto.sha)) {
      registros.push({ status: "invalido" });
      continue;
    }
    if (voto.sha.toLowerCase() !== sha.toLowerCase()) {
      registros.push({ status: "outro_sha" });
      continue;
    }
    if (voto.sha !== sha) {
      registros.push({ status: "invalido_no_sha" });
      continue;
    }
    const chefeVoto = voto.chefe;
    const votoValido = typeof chefeVoto === "string" && chefesPermitidos.has(chefeVoto)
      && voto.rubrica === "#675"
      && votanteValido(voto.primeiro_votante)
      && !ehBot(voto.primeiro_votante)
      && !conflitaIdentidade(chefeVoto, voto.primeiro_votante)
      && typeof voto.request_id === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(voto.request_id)
      && Number.isSafeInteger(voto.review_id) && voto.review_id > 0
      && ["bloqueantes", "importantes"].every((k) => Number.isSafeInteger(voto[k]) && voto[k] >= 0)
      && (!Object.hasOwn(voto, "menores") || (Number.isSafeInteger(voto.menores) && voto.menores >= 0));
    if (!votoValido) {
      registros.push({ status: "invalido_no_sha" });
      continue;
    }
    const revisoesVinculadas = revisoesApp.filter((r) => r?.id === voto.review_id);
    const revisao = revisoesVinculadas.length === 1 ? revisoesVinculadas[0] : null;
    const linhasRevisao = typeof revisao?.body === "string" ? revisao.body.split(/\r?\n/) : [];
    const dadosRevisao = parseDadosExecucao(linhasRevisao[1]);
    const revisaoValida = revisao != null
      && revisao.commit_id === sha
      && revisao.state === "COMMENTED"
      && linhasRevisao[0] === `mami-execucao: ${voto.request_id}`
      && dadosExecucaoBatem(dadosRevisao, voto)
      && Boolean(linhasRevisao.slice(2).join("").trim());
    if (!revisaoValida || !commitsIndependentes(commits, total, sha, chefeVoto, ehBot)) {
      registros.push({ status: "invalido_no_sha" });
      continue;
    }
    revisoesVinculadasSet.add(revisao);
    const ehBloqueante = voto.bloqueantes > 0 || voto.importantes > 0;
    const ehUltimaRevisao = ultimaRevisaoApp != null && ultimaRevisaoApp.id === revisao.id;
    registros.push({
      status: ehBloqueante ? "bloqueante" : "aprovador",
      voto,
      ehUltimaRevisao,
    });
  }

  let temRevisaoOrfaNoSha = false;
  for (const rev of revisoesAppNoSha) {
    if (revisoesVinculadasSet.has(rev)) continue;
    const linhasRev = typeof rev?.body === "string" ? rev.body.split(/\r?\n/) : [];
    const dadosRev = parseDadosExecucao(linhasRev[1]);
    const revisaoOrfaBloqueanteValida = dadosRev != null
      && (dadosRev.bloqueantes > 0 || dadosRev.importantes > 0)
      && typeof rev?.commit_id === "string" && rev.commit_id.toLowerCase() === sha.toLowerCase()
      && dadosRev.sha.toLowerCase() === sha.toLowerCase()
      && linhasRev[0] === `mami-execucao: ${dadosRev.request_id}`
      && typeof dadosRev.chefe === "string" && chefesPermitidos.has(dadosRev.chefe)
      && votanteValido(dadosRev.primeiro_votante)
      && !ehBot(dadosRev.primeiro_votante)
      && !conflitaIdentidade(dadosRev.chefe, dadosRev.primeiro_votante)
      && commitsIndependentes(commits, total, sha, dadosRev.chefe, ehBot);
    if (revisaoOrfaBloqueanteValida) {
      registros.push({
        status: "bloqueante",
        voto: {
          chefe: dadosRev.chefe,
          primeiro_votante: dadosRev.primeiro_votante,
          rubrica: "#675",
          bloqueantes: dadosRev.bloqueantes,
          importantes: dadosRev.importantes,
          menores: dadosRev.menores,
          sha: dadosRev.sha,
          request_id: dadosRev.request_id,
          review_id: rev.id,
        },
        ehUltimaRevisao: ultimaRevisaoApp === rev,
      });
    } else {
      temRevisaoOrfaNoSha = true;
    }
  }

  // Achados reais ficam vermelhos (mesmo em review órfã sem comentário).
  // Evidência inválida, ambígua ou review órfã no SHA fica pendente.
  const bloqueante = registros.find((r) => r.status === "bloqueante");
  if (bloqueante) {
    return { implementador: commits[0].author.login, vereditoChefe: bloqueante.voto };
  }
  if (temRevisaoOrfaNoSha) return null;
  if (registros.some((r) => r.status === "invalido_no_sha" || r.status === "invalido")) return null;
  const ultimo = registros.at(-1);
  if (!ultimo || ultimo.status !== "aprovador") return null;
  const aprovadores = registros.filter((r) => r.status === "aprovador");
  if (aprovadores.length !== 1) return null;
  if (!aprovadores[0].ehUltimaRevisao) return null;
  return { implementador: commits[0].author.login, vereditoChefe: aprovadores[0].voto };
}

export function avaliar(d) {
  const parecer = extrairParecer(d ?? {});
  return avaliarRegras({ ...d, implementador: parecer?.implementador, vereditoChefe: parecer?.vereditoChefe });
}

export function avaliarRegras(d) {
  const bloqueios = [], pendencias = [], excecoes = [];
  const shaOk = typeof d?.sha === "string" && /^[0-9a-f]{40}$/i.test(d.sha);
  if (!shaOk) bloqueios.push("sem SHA válido");
  const ci = d?.checks?.ci;
  if (ci === "failure" || ci === "cancelled" || ci === "timed_out") bloqueios.push("CI falhou");
  else if (ci !== "success") pendencias.push("CI pendente");
  const v = d?.veredito;
  if (!v || typeof v !== "object") pendencias.push("aguardando veredito de revisão");
  else {
    if (!Number.isInteger(v.bloqueantes) || v.bloqueantes < 0) bloqueios.push("veredito sem bloqueantes inteiro");
    else if (v.bloqueantes > 0) bloqueios.push(`${v.bloqueantes} bloqueantes`);
    if (typeof v.sha !== "string" || !/^[0-9a-f]{40}$/i.test(v.sha)) bloqueios.push("veredito sem sha obrigatório");
    else if (shaOk && v.sha.toLowerCase() !== d.sha.toLowerCase()) bloqueios.push("veredito de outro SHA");
  }
  if (d?.vereditoChefe == null) {
    pendencias.push("aguardando veredito do revisor-chefe");
  } else {
    const chefe = validarVereditoChefe(d.vereditoChefe, d.implementador, d.sha);
    if (chefe.pendente) pendencias.push(chefe.motivo);
    else if (!chefe.ok) bloqueios.push(chefe.motivo);
  }
  if (d?.restrito) {
    const a = d?.autorizacao;
    const autorizada = shaOk && a && typeof a === "object"
      && typeof a.sha === "string" && /^[0-9a-f]{40}$/i.test(a.sha)
      && a.sha.toLowerCase() === d.sha.toLowerCase();
    if (!autorizada) bloqueios.push("arquivo restrito: Welder (autorização ausente ou de outro SHA)");
  }
  // Máquina de estado das labels (#673): só opina quando a transição
  // e/ou o retrato de labels são informados; malformado falha fechado.
  let transicao = null;
  if (d?.transicao != null) {
    if (typeof d.transicao !== "object" || Array.isArray(d.transicao)) {
      bloqueios.push("transição de label malformada: esperado transicao:{de,para}");
    } else {
      transicao = validarTransicao(d.transicao.de, d.transicao.para, d.excecaoTransicao, shaOk ? d.sha : null);
      if (!transicao.ok) bloqueios.push(transicao.motivo);
      else if (transicao.excecao) excecoes.push(`${rotulo(transicao.de)} -> ${rotulo(transicao.para)}`);
    }
  }
  if (d?.labels != null) {
    if (!Array.isArray(d.labels) || d.labels.some((l) => typeof l !== "string")) {
      bloqueios.push("labels malformadas: esperado lista de nomes de label");
    } else {
      const deEstado = d.labels
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l.startsWith("estado:"));
      const desconhecidas = deEstado.filter((l) => !normalizarEstado(l));
      if (desconhecidas.length) {
        bloqueios.push(`label de estado desconhecida: ${[...new Set(desconhecidas)].join(", ")}; estados válidos: ${ESTADOS.map(rotulo).join(", ")}`);
      }
      const atuais = [...new Set(deEstado.map(normalizarEstado).filter(Boolean))];
      if (atuais.length > 1) {
        bloqueios.push(`estado ambíguo: mais de uma label de estado (${atuais.map(rotulo).join(", ")}); o estado é uma label estado:* por vez`);
      } else if (transicao?.ok && atuais.length === 0) {
        // retrato pós-transição informado tem que carregar o destino:
        // declarar a transição sem a label do para não prova nada.
        bloqueios.push(`labels divergem da transição: retrato sem ${rotulo(transicao.para)} (destino declarado da transição)`);
      } else if (atuais.length === 1 && transicao?.ok && atuais[0] !== transicao.para) {
        bloqueios.push(`labels divergem da transição: retrato está em ${rotulo(atuais[0])}, transição declarada termina em ${rotulo(transicao.para)}`);
      }
    }
  }
  const estado = bloqueios.length ? "bloqueado" : pendencias.length ? "pendente" : "liberado";
  return { estado, bloqueios, pendencias, excecoes };
}
export function formatarSaida(r) {
  const base = r.bloqueios.length ? r.bloqueios.join("; ")
    : r.pendencias.length ? r.pendencias.join("; ") : "dev";
  // exceção aplicada nunca some da saída, nem em pendente/bloqueado
  const detalhe = r.excecoes?.length ? `${base} (exceção do dono: ${r.excecoes.join(", ")})` : base;
  return `${r.estado}: ${detalhe}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
  let d; try { d = JSON.parse(raw); } catch { console.log("bloqueado: JSON inválido"); process.exit(1); }
  const r = avaliar(d);
  console.log(formatarSaida(r));
  process.exit(r.estado === "bloqueado" ? 1 : 0);
}
