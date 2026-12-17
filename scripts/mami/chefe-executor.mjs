// Executor isolado do revisor-chefe (#783).
// Autentica como a GitHub App dedicada (mami-chefe-mix), valida PR aberto em dev,
// head SHA exato, commits completos, independência de autoria e idempotência por
// request_id antes de publicar a review COMMENT e o comentário mami-veredito-chefe.
// Fail-closed em todas as etapas; o script nunca loga chave privada, JWT, token
// nem o parecer (nota: no GitHub Actions, PARECER aparece no bloco env: do log
// do run por ser texto do despacho, não segredo; MAMI_CHEFE_PRIVATE_KEY é
// mascarada pelo runner e sanitizada em erros).
import { createSign } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  PREFIXO_DADOS_EXECUCAO,
  conflitaIdentidade,
  criarEhBot,
  dadosExecucaoBatem,
  extrairTrailersCoAutor,
  parseDadosExecucao,
} from "./gate.mjs";

export const CHEFES_VALIDOS = Object.freeze(["claude-code", "agy-gemini", "codex"]);
const CHEFES_SET = new Set(CHEFES_VALIDOS);
const API_BASE = "https://api.github.com";
const PREFIXO_VEREDITO = "mami-veredito-chefe:";
const LIMITE_CORPO_REVIEW = 65000;
const LIMITE_PAGINAS = 50;
const TIMEOUT_MS = 30_000;

const compacto = (s) => (typeof s === "string" ? s : "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const normalizarQuebras = (s) => (typeof s === "string" ? s.replace(/\r\n/g, "\n") : "");
const primeiraLinha = (s) => (typeof s === "string" ? s.split(/\r?\n/, 1)[0] : "");

function parseInteiroPositivo(valor, nome) {
  if (typeof valor !== "string" || !/^[1-9][0-9]*$/.test(valor)) {
    throw new Error(`${nome} inválido (esperado inteiro positivo)`);
  }
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(`${nome} inválido (esperado inteiro positivo seguro)`);
  }
  return n;
}

function parseInteiroNaoNegativo(valor, nome, permitirAusente = false) {
  if (permitirAusente && (valor == null || valor === "")) return 0;
  if (typeof valor !== "string" || !/^(0|[1-9][0-9]*)$/.test(valor)) {
    throw new Error(`${nome} inválido (esperado inteiro >= 0)`);
  }
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`${nome} inválido (esperado inteiro >= 0 seguro)`);
  }
  return n;
}

function normalizarChavePrivada(chave) {
  if (typeof chave !== "string" || !chave.trim()) return "";
  let pem = chave.trim();
  if (!pem.includes("\n") && pem.includes("\\n")) {
    pem = pem.replace(/\\n/g, "\n");
  }
  return pem.replace(/\r\n/g, "\n");
}

function coletarSegredos(valores) {
  const lista = [];
  for (const v of valores) {
    if (typeof v !== "string" || !v) continue;
    lista.push(v);
    for (const linha of v.split(/\r?\n/)) {
      const limpa = linha.trim();
      if (limpa.length >= 16 && !limpa.startsWith("-----")) lista.push(limpa);
    }
  }
  return [...new Set(lista)];
}

function sanitizar(texto, segredos) {
  if (typeof texto !== "string") return "";
  let saida = texto;
  for (const s of segredos) {
    if (s && saida.includes(s)) saida = saida.replaceAll(s, "[REDACTED]");
  }
  return saida;
}

export function validarEntradas(env) {
  if (!env || typeof env !== "object") {
    throw new Error("Variáveis de ambiente ausentes");
  }

  // Defesa em profundidade: antes de qualquer uso da chave, exige execução na branch padrão.
  const branchPadrao = env.BRANCH_PADRAO;
  if (typeof branchPadrao !== "string"
    || !/^[A-Za-z0-9._/-]+$/.test(branchPadrao)
    || branchPadrao.includes("..")
    || branchPadrao.startsWith("/")
    || branchPadrao.endsWith("/")) {
    throw new Error("BRANCH_PADRAO ausente ou inválida");
  }
  const refEsperado = `refs/heads/${branchPadrao}`;
  if (env.GITHUB_REF !== refEsperado) {
    throw new Error(`Execução permitida apenas na branch padrão (${branchPadrao})`);
  }

  const repoBruto = env.GITHUB_REPOSITORY;
  if (typeof repoBruto !== "string" || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repoBruto)) {
    throw new Error("GITHUB_REPOSITORY inválido (esperado owner/repo)");
  }
  const [owner, repo] = repoBruto.split("/");
  if (owner === "." || owner === ".." || repo === "." || repo === "..") {
    throw new Error("GITHUB_REPOSITORY inválido (esperado owner/repo)");
  }

  const pr = parseInteiroPositivo(env.PR, "PR");

  if (typeof env.SHA !== "string" || !/^[0-9a-f]{40}$/i.test(env.SHA)) {
    throw new Error("SHA inválido (esperado 40 caracteres hexadecimais)");
  }
  const sha = env.SHA.toLowerCase();

  if (typeof env.CHEFE !== "string" || !CHEFES_SET.has(env.CHEFE)) {
    throw new Error(`CHEFE inválido (esperado: ${CHEFES_VALIDOS.join(", ")})`);
  }
  const chefe = env.CHEFE;

  if (typeof env.PRIMEIRO_VOTANTE !== "string" || !CHEFES_SET.has(env.PRIMEIRO_VOTANTE)) {
    throw new Error(`PRIMEIRO_VOTANTE inválido (esperado: ${CHEFES_VALIDOS.join(", ")})`);
  }
  const primeiroVotante = env.PRIMEIRO_VOTANTE;
  if (primeiroVotante === chefe || conflitaIdentidade(chefe, primeiroVotante)) {
    throw new Error("CHEFE conflita com PRIMEIRO_VOTANTE; publicação recusada");
  }

  if (typeof env.REQUEST_ID !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(env.REQUEST_ID)) {
    throw new Error("REQUEST_ID inválido (esperado 8 a 80 caracteres: letras, dígitos, _ ou -)");
  }
  const requestId = env.REQUEST_ID;

  const bloqueantes = parseInteiroNaoNegativo(env.BLOQUEANTES, "BLOQUEANTES");
  const importantes = parseInteiroNaoNegativo(env.IMPORTANTES, "IMPORTANTES");
  const menores = parseInteiroNaoNegativo(env.MENORES, "MENORES", true);

  if (typeof env.PARECER !== "string" || !env.PARECER.trim()) {
    throw new Error("PARECER ausente ou vazio");
  }
  const parecer = env.PARECER.trim();
  const dadosExecucao = {
    chefe,
    primeiro_votante: primeiroVotante,
    bloqueantes,
    importantes,
    menores,
    sha,
    request_id: requestId,
  };
  const corpoReview = `mami-execucao: ${requestId}\n${PREFIXO_DADOS_EXECUCAO} ${JSON.stringify(dadosExecucao)}\n${parecer}`;
  if (corpoReview.length > LIMITE_CORPO_REVIEW) {
    throw new Error(`Corpo total da review excede o limite de ${LIMITE_CORPO_REVIEW} caracteres`);
  }

  const appIdNum = parseInteiroPositivo(env.MAMI_CHEFE_APP_ID, "MAMI_CHEFE_APP_ID");
  const appId = String(appIdNum);

  const bot = env.MAMI_CHEFE_BOT;
  if (typeof bot !== "string"
    || !/^[a-z0-9-]+\[bot\]$/i.test(bot)
    || /^(github-actions|welderbm)\[/i.test(bot)
    || /russell|orquestrador/.test(compacto(bot))) {
    throw new Error("MAMI_CHEFE_BOT inválido");
  }

  if (typeof env.MAMI_CHEFE_PRIVATE_KEY !== "string" || !env.MAMI_CHEFE_PRIVATE_KEY.trim()) {
    throw new Error("MAMI_CHEFE_PRIVATE_KEY ausente");
  }

  return {
    branchPadrao,
    owner,
    repo,
    pr,
    sha,
    chefe,
    primeiroVotante,
    requestId,
    bloqueantes,
    importantes,
    menores,
    parecer,
    corpoReview,
    appId,
    bot,
    privateKey: env.MAMI_CHEFE_PRIVATE_KEY,
  };
}

export function criarJwt({ appId, privateKey, agora = Math.floor(Date.now() / 1000) }) {
  const idStr = typeof appId === "number" ? String(appId) : appId;
  parseInteiroPositivo(idStr, "MAMI_CHEFE_APP_ID");
  if (!Number.isSafeInteger(agora) || agora <= 0) {
    throw new Error("Timestamp inválido para emissão de JWT");
  }
  const pem = normalizarChavePrivada(privateKey);
  if (!pem) {
    throw new Error("Chave privada da App ausente ou inválida");
  }
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" }), "utf8").toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ iss: idStr, iat: agora - 60, exp: agora + 540 }),
    "utf8",
  ).toString("base64url");
  const base = `${header}.${payload}`;
  try {
    const assinatura = createSign("RSA-SHA256").update(base).end().sign(pem, "base64url");
    return `${base}.${assinatura}`;
  } catch {
    throw new Error("Chave privada da App inválida para assinatura RS256");
  }
}

function validarEstadoPr(dadosPr, sha) {
  if (!dadosPr || typeof dadosPr !== "object" || Array.isArray(dadosPr)) {
    throw new Error("Resposta do PR malformada");
  }
  if (dadosPr.state !== "open") {
    throw new Error("PR não está aberto; nada foi publicado");
  }
  if (dadosPr.base?.ref !== "dev") {
    throw new Error("PR não tem base dev; nada foi publicado");
  }
  if (typeof dadosPr.head?.sha !== "string" || dadosPr.head.sha.toLowerCase() !== sha) {
    throw new Error("Head SHA do PR diverge do SHA informado; nada foi publicado");
  }
}

export function verificarIndependencia({ chefe, bot, pr, commits, sha }) {
  const ehBot = criarEhBot(bot);
  const autorPr = pr?.user?.login;
  if (typeof autorPr !== "string" || !compacto(autorPr)) {
    throw new Error("Autor do PR ausente ou inválido");
  }
  if (ehBot(autorPr)) {
    throw new Error("PR aberto pelo próprio bot da App; publicação recusada");
  }
  if (conflitaIdentidade(chefe, autorPr)) {
    throw new Error("Chefe conflita com o autor do PR; publicação recusada");
  }

  const total = pr?.commits;
  if (!Number.isSafeInteger(total) || total <= 0 || !Array.isArray(commits) || commits.length !== total) {
    throw new Error("Lista de commits do PR incompleta ou divergente do total");
  }
  const ultimoSha = commits.at(-1)?.sha;
  if (typeof ultimoSha !== "string" || ultimoSha.toLowerCase() !== sha) {
    throw new Error("Último commit do PR diverge do SHA informado");
  }

  for (const c of commits) {
    if (!c || typeof c !== "object" || Array.isArray(c)) {
      throw new Error("Commit malformado na lista do PR");
    }
    const autor = c.author?.login;
    if (typeof autor !== "string" || !compacto(autor)) {
      throw new Error("Autor de commit ausente ou sem conta GitHub resolvida");
    }
    if (ehBot(autor) || conflitaIdentidade(chefe, autor)) {
      throw new Error("Chefe conflita com autor de commit do PR");
    }
    if (c.committer != null) {
      if (typeof c.committer !== "object" || Array.isArray(c.committer)) {
        throw new Error("Committer malformado em commit do PR");
      }
      const committer = c.committer.login;
      if (committer != null) {
        if (typeof committer !== "string" || !compacto(committer)) {
          throw new Error("Login de committer inválido em commit do PR");
        }
        if (ehBot(committer) || conflitaIdentidade(chefe, committer)) {
          throw new Error("Chefe conflita com committer de commit do PR");
        }
      }
    }
    if (!c.commit || typeof c.commit !== "object" || Array.isArray(c.commit)) {
      throw new Error("Metadados de commit ausentes ou malformados");
    }
    const autorNome = c.commit.author?.name;
    const mensagem = c.commit.message;
    if (typeof autorNome !== "string" || typeof mensagem !== "string") {
      throw new Error("Nome do autor ou mensagem de commit ausente");
    }
    const autorEmail = c.commit.author?.email;
    if (autorEmail != null) {
      if (typeof autorEmail !== "string" || !compacto(autorEmail)) {
        throw new Error("E-mail do autor inválido em commit do PR");
      }
      if (ehBot(autorEmail)) {
        throw new Error("Commit atribui e-mail de autoria ao próprio bot da App");
      }
      if (conflitaIdentidade(chefe, autorEmail)) {
        throw new Error("Chefe conflita com e-mail de autor de commit do PR");
      }
    }
    if (c.commit.committer != null && (typeof c.commit.committer !== "object" || Array.isArray(c.commit.committer))) {
      throw new Error("Metadados de committer malformados em commit do PR");
    }
    const committerNome = c.commit.committer?.name;
    if (committerNome != null && typeof committerNome !== "string") {
      throw new Error("Nome de committer inválido em commit do PR");
    }
    const committerEmail = c.commit.committer?.email;
    if (committerEmail != null) {
      if (typeof committerEmail !== "string" || !compacto(committerEmail)) {
        throw new Error("E-mail de committer inválido em commit do PR");
      }
      if (ehBot(committerEmail)) {
        throw new Error("Commit atribui e-mail de committer ao próprio bot da App");
      }
      if (conflitaIdentidade(chefe, committerEmail)) {
        throw new Error("Chefe conflita com e-mail de committer de commit do PR");
      }
    }
    const identidades = [
      autorNome,
      ...(committerNome != null ? [committerNome] : []),
    ];
    for (const trailer of extrairTrailersCoAutor(mensagem)) {
      identidades.push(trailer.nome, ...trailer.emails);
    }
    for (const id of identidades) {
      if (!compacto(id)) {
        throw new Error("Identidade de autoria vazia em commit ou trailer Co-authored-by");
      }
      if (ehBot(id)) {
        throw new Error("Commit ou trailer atribui autoria ao próprio bot da App");
      }
      if (conflitaIdentidade(chefe, id)) {
        throw new Error("Chefe conflita com autoria ou trailer Co-authored-by do PR");
      }
    }
  }
}

function inspecionarIdempotencia({
  bot,
  sha,
  chefe,
  primeiroVotante,
  requestId,
  bloqueantes,
  importantes,
  menores,
  corpoReview,
  comentarios,
  revisoes,
}) {
  const daApp = (item) => item?.user?.type === "Bot" && item.user.login === bot;
  const revisoesApp = revisoes.filter(daApp);
  const comentariosApp = comentarios.filter(daApp);
  const linhaExecucao = `mami-execucao: ${requestId}`;
  const corpoEsperadoNorm = normalizarQuebras(corpoReview);
  const dadosEsperados = {
    chefe,
    primeiro_votante: primeiroVotante,
    bloqueantes,
    importantes,
    menores,
    sha,
    request_id: requestId,
  };

  const revisoesDoRequest = revisoesApp.filter((r) => primeiraLinha(r?.body) === linhaExecucao);
  const votosDoRequest = [];
  const votosOutroRequestNoSha = [];

  for (const c of comentariosApp) {
    if (typeof c?.body !== "string") continue;
    const aparado = c.body.trim();
    if (!aparado.startsWith(PREFIXO_VEREDITO)) continue;
    const bruto = aparado.slice(PREFIXO_VEREDITO.length);
    let voto;
    try {
      voto = JSON.parse(bruto);
    } catch {
      const m = bruto.match(/"request_id"\s*:\s*"([^"\\]*)"/);
      if (m && m[1] === requestId) {
        throw new Error(`Comentário de veredito malformado já existe para request_id ${requestId}`);
      }
      const mSha = bruto.match(/"sha"\s*:\s*"([0-9a-f]{40})"/i);
      if (mSha && mSha[1].toLowerCase() === sha) {
        throw new Error("Comentário de veredito malformado já existe para este SHA");
      }
      continue;
    }
    if (voto && typeof voto === "object" && !Array.isArray(voto)) {
      if (voto.request_id === requestId) {
        votosDoRequest.push(voto);
      } else if (typeof voto.sha === "string" && voto.sha.toLowerCase() === sha) {
        votosOutroRequestNoSha.push(voto);
      }
    }
  }

  if (votosOutroRequestNoSha.length > 0) {
    const reqOutro = typeof votosOutroRequestNoSha[0]?.request_id === "string" && votosOutroRequestNoSha[0].request_id
      ? ` (${votosOutroRequestNoSha[0].request_id})`
      : "";
    throw new Error(`Já existe veredito publicado pela App para este SHA com outro request_id${reqOutro}; publicação recusada`);
  }

  for (const rev of revisoesApp) {
    const linhasRev = typeof rev?.body === "string" ? rev.body.split(/\r?\n/) : [];
    const linha0 = linhasRev[0] ?? "";
    const dadosRev = parseDadosExecucao(linhasRev[1]);
    const mesmoCommit = typeof rev?.commit_id === "string" && rev.commit_id.toLowerCase() === sha;
    const mesmoShaNosDados = dadosRev != null && dadosRev.sha.toLowerCase() === sha;
    if (!mesmoCommit && !mesmoShaNosDados) continue;

    if (dadosRev != null) {
      if (dadosRev.request_id !== requestId) {
        throw new Error(`Já existe review da App para este SHA com outro request_id (${dadosRev.request_id}); publicação recusada`);
      }
      if (linha0 !== linhaExecucao) {
        throw new Error(`Review da App para este SHA com request_id ${requestId} tem cabeçalho malformado ou divergente; publicação recusada`);
      }
      continue;
    }

    if (linha0 === linhaExecucao) continue;
    const prefixoExec = "mami-execucao: ";
    const reqCabecalho = linha0.startsWith(prefixoExec) ? linha0.slice(prefixoExec.length).trim() : "";
    const reqBruto = typeof linhasRev[1] === "string"
      ? linhasRev[1].match(/"request_id"\s*:\s*"([^"\\]*)"/)?.[1] ?? ""
      : "";
    const reqEncontrado = reqCabecalho || reqBruto;
    if (reqEncontrado && reqEncontrado !== requestId) {
      throw new Error(`Já existe review da App para este SHA com dados malformados de outro request_id (${reqEncontrado}); publicação recusada`);
    }
    throw new Error("Já existe review da App para este SHA com dados estruturados ausentes ou malformados; publicação recusada");
  }

  if (votosDoRequest.length > 0) {
    if (votosDoRequest.length > 1) {
      throw new Error(`Mais de um comentário de veredito encontrado para request_id ${requestId}`);
    }
    const voto = votosDoRequest[0];
    if (typeof voto.sha !== "string" || voto.sha.toLowerCase() !== sha) {
      throw new Error(`request_id ${requestId} já utilizado em outro SHA`);
    }
    const menoresExistente = Object.hasOwn(voto, "menores") ? voto.menores : 0;
    const camposOk = voto.sha === sha
      && voto.chefe === chefe
      && voto.primeiro_votante === primeiroVotante
      && voto.rubrica === "#675"
      && voto.bloqueantes === bloqueantes
      && voto.importantes === importantes
      && Number.isSafeInteger(menoresExistente)
      && menoresExistente === menores
      && Number.isSafeInteger(voto.review_id)
      && voto.review_id > 0;
    if (!camposOk) {
      throw new Error(`Veredito já publicado para request_id ${requestId} diverge dos dados informados`);
    }
    const rev = revisoesApp.find((r) => r?.id === voto.review_id);
    const linhasRev = typeof rev?.body === "string" ? rev.body.split(/\r?\n/) : [];
    const dadosRev = parseDadosExecucao(linhasRev[1]);
    const reviewOk = rev != null
      && rev.commit_id === sha
      && rev.state === "COMMENTED"
      && linhasRev[0] === linhaExecucao
      && dadosExecucaoBatem(dadosRev, dadosEsperados)
      && normalizarQuebras(rev.body) === corpoEsperadoNorm
      && revisoesDoRequest.length === 1
      && revisoesDoRequest[0].id === voto.review_id;
    if (!reviewOk) {
      throw new Error(`Review vinculada ao veredito de request_id ${requestId} ausente ou divergente`);
    }
    return { acao: "ja_publicado", reviewId: voto.review_id };
  }

  if (revisoesDoRequest.length > 0) {
    if (revisoesDoRequest.length > 1) {
      throw new Error(`Mais de uma review da App encontrada para request_id ${requestId}`);
    }
    const rev = revisoesDoRequest[0];
    if (typeof rev.commit_id !== "string" || rev.commit_id.toLowerCase() !== sha) {
      throw new Error(`Review existente para request_id ${requestId} pertence a outro SHA`);
    }
    if (rev.commit_id !== sha
      || rev.state !== "COMMENTED"
      || !Number.isSafeInteger(rev.id)
      || rev.id <= 0) {
      throw new Error(`Review existente para request_id ${requestId} diverge do estado esperado`);
    }
    const linhasRev = typeof rev.body === "string" ? rev.body.split(/\r?\n/) : [];
    const dadosRev = parseDadosExecucao(linhasRev[1]);
    if (!dadosRev || !dadosExecucaoBatem(dadosRev, dadosEsperados)) {
      throw new Error(`Review órfã para request_id ${requestId} tem dados estruturados ausentes ou divergentes das entradas`);
    }
    if (normalizarQuebras(rev.body) !== corpoEsperadoNorm) {
      throw new Error(`Review existente para request_id ${requestId} diverge do parecer esperado`);
    }
    const ultimaRevisaoApp = revisoesApp.at(-1);
    if (!ultimaRevisaoApp || ultimaRevisaoApp.id !== rev.id) {
      throw new Error(`Review órfã para request_id ${requestId} não é a última review da App no PR`);
    }
    return { acao: "completar_comentario", reviewId: rev.id };
  }

  return { acao: "publicar_tudo", reviewId: null };
}

export async function executar({
  env = process.env,
  fetchImpl = globalThis.fetch,
  agora = Math.floor(Date.now() / 1000),
  log = console.log,
} = {}) {
  const cfg = validarEntradas(env);
  if (typeof fetchImpl !== "function") {
    throw new Error("Implementação de fetch indisponível");
  }

  const segredos = coletarSegredos([cfg.privateKey, normalizarChavePrivada(cfg.privateKey)]);

  async function chamarApi(metodo, caminho, credencial, body) {
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${credencial}`,
      "User-Agent": "mami-chefe-executor",
    };
    const init = {
      method: metodo,
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let res;
    try {
      res = await fetchImpl(`${API_BASE}${caminho}`, init);
    } catch {
      throw new Error(`Falha de rede ou timeout em ${metodo} ${caminho}`);
    }

    if (!res.ok) {
      let detalhe = "";
      try {
        const texto = await res.text();
        if (texto) {
          try {
            const parsed = JSON.parse(texto);
            if (typeof parsed?.message === "string") detalhe = parsed.message;
          } catch {
            // Não ecoa corpo bruto que não seja a mensagem padrão da API.
          }
        }
      } catch {
        // Ignora falha ao ler corpo de erro.
      }
      detalhe = sanitizar(detalhe, segredos).replace(/[\r\n]+/g, " ").trim().slice(0, 200);
      throw new Error(`GitHub API ${metodo} ${caminho} falhou com HTTP ${res.status}${detalhe ? `: ${detalhe}` : ""}`);
    }

    try {
      return await res.json();
    } catch {
      throw new Error(`GitHub API ${metodo} ${caminho} retornou JSON inválido`);
    }
  }

  async function listarPaginado(caminho, credencial) {
    const acumulado = [];
    for (let page = 1; page <= LIMITE_PAGINAS; page++) {
      const sep = caminho.includes("?") ? "&" : "?";
      const pagina = await chamarApi("GET", `${caminho}${sep}per_page=100&page=${page}`, credencial);
      if (!Array.isArray(pagina)) {
        throw new Error(`GitHub API GET ${caminho} não retornou lista`);
      }
      acumulado.push(...pagina);
      if (pagina.length < 100) return acumulado;
    }
    throw new Error(`Listagem ${caminho} excedeu o teto de ${LIMITE_PAGINAS} páginas`);
  }

  const jwt = criarJwt({ appId: cfg.appId, privateKey: cfg.privateKey, agora });
  segredos.push(jwt);

  const instalacao = await chamarApi("GET", `/repos/${cfg.owner}/${cfg.repo}/installation`, jwt);
  if (!Number.isSafeInteger(instalacao?.id) || instalacao.id <= 0) {
    throw new Error("Installation ID da App inválido na resposta da API");
  }

  const tokenResp = await chamarApi("POST", `/app/installations/${instalacao.id}/access_tokens`, jwt, {
    repositories: [cfg.repo],
    permissions: {
      contents: "read",
      pull_requests: "write",
      issues: "write",
    },
  });
  if (typeof tokenResp?.token !== "string" || !tokenResp.token.trim()) {
    throw new Error("Token de instalação ausente ou inválido na resposta da API");
  }
  const token = tokenResp.token;
  segredos.push(token);

  const caminhoPr = `/repos/${cfg.owner}/${cfg.repo}/pulls/${cfg.pr}`;
  const dadosPr = await chamarApi("GET", caminhoPr, token);
  validarEstadoPr(dadosPr, cfg.sha);

  const commits = await listarPaginado(`${caminhoPr}/commits`, token);
  verificarIndependencia({
    chefe: cfg.chefe,
    bot: cfg.bot,
    pr: dadosPr,
    commits,
    sha: cfg.sha,
  });

  const revisoes = await listarPaginado(`${caminhoPr}/reviews`, token);
  const comentarios = await listarPaginado(`/repos/${cfg.owner}/${cfg.repo}/issues/${cfg.pr}/comments`, token);

  const plano = inspecionarIdempotencia({
    bot: cfg.bot,
    sha: cfg.sha,
    chefe: cfg.chefe,
    primeiroVotante: cfg.primeiroVotante,
    requestId: cfg.requestId,
    bloqueantes: cfg.bloqueantes,
    importantes: cfg.importantes,
    menores: cfg.menores,
    corpoReview: cfg.corpoReview,
    comentarios,
    revisoes,
  });

  const registrarLog = (status, reviewId) => {
    log(
      `mami/chefe-executor: ${status} pr=#${cfg.pr} chefe=${cfg.chefe} primeiro_votante=${cfg.primeiroVotante} request_id=${cfg.requestId} review_id=${reviewId} bloqueantes=${cfg.bloqueantes} importantes=${cfg.importantes} menores=${cfg.menores} sha=${cfg.sha}`,
    );
  };

  if (plano.acao === "ja_publicado") {
    registrarLog("já publicado", plano.reviewId);
    return {
      status: "ja_publicado",
      pr: cfg.pr,
      sha: cfg.sha,
      chefe: cfg.chefe,
      primeiro_votante: cfg.primeiroVotante,
      request_id: cfg.requestId,
      review_id: plano.reviewId,
      bloqueantes: cfg.bloqueantes,
      importantes: cfg.importantes,
      menores: cfg.menores,
    };
  }

  // Re-cheque do head imediatamente antes de publicar.
  const prRecheque = await chamarApi("GET", caminhoPr, token);
  validarEstadoPr(prRecheque, cfg.sha);

  let reviewId = plano.reviewId;
  if (plano.acao === "publicar_tudo") {
    const reviewCriada = await chamarApi("POST", `${caminhoPr}/reviews`, token, {
      commit_id: cfg.sha,
      event: "COMMENT",
      body: cfg.corpoReview,
    });
    if (!Number.isSafeInteger(reviewCriada?.id) || reviewCriada.id <= 0) {
      throw new Error("API não retornou review_id inteiro positivo ao criar review");
    }
    reviewId = reviewCriada.id;
  }

  const veredito = {
    chefe: cfg.chefe,
    primeiro_votante: cfg.primeiroVotante,
    rubrica: "#675",
    bloqueantes: cfg.bloqueantes,
    importantes: cfg.importantes,
    menores: cfg.menores,
    sha: cfg.sha,
    request_id: cfg.requestId,
    review_id: reviewId,
  };
  await chamarApi("POST", `/repos/${cfg.owner}/${cfg.repo}/issues/${cfg.pr}/comments`, token, {
    body: `${PREFIXO_VEREDITO} ${JSON.stringify(veredito)}`,
  });

  const statusFinal = plano.acao === "completar_comentario" ? "comentario_publicado" : "publicado";
  registrarLog(statusFinal, reviewId);
  return {
    status: statusFinal,
    pr: cfg.pr,
    sha: cfg.sha,
    chefe: cfg.chefe,
    primeiro_votante: cfg.primeiroVotante,
    request_id: cfg.requestId,
    review_id: reviewId,
    bloqueantes: cfg.bloqueantes,
    importantes: cfg.importantes,
    menores: cfg.menores,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  executar().catch((err) => {
    const msg = err instanceof Error ? err.message : "Erro ao publicar parecer do chefe";
    const segredos = coletarSegredos([
      process.env.MAMI_CHEFE_PRIVATE_KEY,
      normalizarChavePrivada(process.env.MAMI_CHEFE_PRIVATE_KEY),
    ]);
    console.error(`mami/chefe-executor: erro: ${sanitizar(msg, segredos)}`);
    process.exit(1);
  });
}
