import { describe, it, expect } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { validarEntradas, criarJwt, executar } from "./chefe-executor.mjs";
import { avaliar as avaliarGate } from "./gate.mjs";

const { privateKey: CHAVE_PRIVADA, publicKey: CHAVE_PUBLICA } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const SHA = "a".repeat(40);
const SHA_OUTRO = "b".repeat(40);
const BOT = "mami-chefe-mix[bot]";
const TOKEN_MOCK = "ghs_TokenEfemeroSuperSecreto1234567890";
const PARECER_PADRAO = "Parecer real #675: sem achados bloqueantes ou importantes.";

function envValido(extras = {}) {
  return {
    BRANCH_PADRAO: "dev",
    GITHUB_REF: "refs/heads/dev",
    GITHUB_REPOSITORY: "WelderBM/mix-webapp",
    PR: "783",
    SHA,
    CHEFE: "agy-gemini",
    PRIMEIRO_VOTANTE: "claude-code",
    REQUEST_ID: "req-783-teste-01",
    BLOQUEANTES: "0",
    IMPORTANTES: "0",
    MENORES: "1",
    PARECER: PARECER_PADRAO,
    MAMI_CHEFE_APP_ID: "6256093",
    MAMI_CHEFE_BOT: BOT,
    MAMI_CHEFE_PRIVATE_KEY: CHAVE_PRIVADA,
    ...extras,
  };
}

function corpoReviewEsperado({
  requestId = "req-783-teste-01",
  chefe = "agy-gemini",
  primeiroVotante = "claude-code",
  bloqueantes = 0,
  importantes = 0,
  menores = 1,
  sha = SHA,
  parecer = PARECER_PADRAO,
  eol = "\n",
} = {}) {
  const dados = {
    chefe,
    primeiro_votante: primeiroVotante,
    bloqueantes,
    importantes,
    menores,
    sha,
    request_id: requestId,
  };
  return `mami-execucao: ${requestId}${eol}mami-execucao-dados: ${JSON.stringify(dados)}${eol}${parecer}`;
}

function jsonResponse(body, status = 200) {
  const texto = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return JSON.parse(texto); },
    async text() { return texto; },
  };
}

function criarCommit({
  sha = SHA,
  authorLogin = "WelderBM",
  committerLogin = "WelderBM",
  authorName = "Welder Barroso",
  committerName = "Welder Barroso",
  message = "feat: ajuste\n\nCo-Authored-By: Codex <noreply@openai.com>",
} = {}) {
  return {
    sha,
    author: authorLogin === undefined ? undefined : (authorLogin === null ? null : { login: authorLogin }),
    committer: committerLogin === null ? null : { login: committerLogin },
    commit: {
      author: { name: authorName },
      committer: committerName === null ? null : { name: committerName },
      message,
    },
  };
}

function criarMockGitHub({
  pr = {
    state: "open",
    base: { ref: "dev" },
    head: { sha: SHA },
    commits: 1,
    user: { login: "WelderBM" },
  },
  prRecheque = null,
  commits = [criarCommit()],
  revisoes = [],
  comentarios = [],
  reviewIdCriado = 4321,
  falhaEm = null,
} = {}) {
  const chamadas = [];
  let getsPr = 0;

  const fetchImpl = async (url, init = {}) => {
    const metodo = init.method ?? "GET";
    const caminho = String(url).replace("https://api.github.com", "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    chamadas.push({ metodo, caminho, headers: init.headers, body });

    if (falhaEm && falhaEm.metodo === metodo && caminho.startsWith(falhaEm.caminho)) {
      return jsonResponse(falhaEm.body ?? { message: "Erro simulado" }, falhaEm.status ?? 500);
    }

    if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/installation") {
      return jsonResponse({ id: 987654 });
    }
    if (metodo === "POST" && caminho === "/app/installations/987654/access_tokens") {
      return jsonResponse({ token: TOKEN_MOCK });
    }
    if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/pulls/783") {
      getsPr += 1;
      return jsonResponse(getsPr >= 2 && prRecheque ? prRecheque : pr);
    }
    if (metodo === "GET" && caminho.startsWith("/repos/WelderBM/mix-webapp/pulls/783/commits?")) {
      return jsonResponse(caminho.includes("page=1") ? commits : []);
    }
    if (metodo === "GET" && caminho.startsWith("/repos/WelderBM/mix-webapp/pulls/783/reviews?")) {
      return jsonResponse(caminho.includes("page=1") ? revisoes : []);
    }
    if (metodo === "GET" && caminho.startsWith("/repos/WelderBM/mix-webapp/issues/783/comments?")) {
      return jsonResponse(caminho.includes("page=1") ? comentarios : []);
    }
    if (metodo === "POST" && caminho === "/repos/WelderBM/mix-webapp/pulls/783/reviews") {
      return jsonResponse({ id: reviewIdCriado, state: "COMMENTED", commit_id: body.commit_id, body: body.body }, 200);
    }
    if (metodo === "POST" && caminho === "/repos/WelderBM/mix-webapp/issues/783/comments") {
      return jsonResponse({ id: 9001, body: body.body }, 201);
    }
    throw new Error(`Endpoint inesperado no mock: ${metodo} ${caminho}`);
  };

  return { fetchImpl, chamadas };
}

describe("validarEntradas (#783)", () => {
  it("aceita entrada válida completa, normaliza SHA maiúsculo e assume MENORES=0 quando ausente/vazio", () => {
    const ok = validarEntradas(envValido({ SHA: SHA.toUpperCase(), MENORES: "" }));
    expect(ok).toMatchObject({
      branchPadrao: "dev",
      owner: "WelderBM",
      repo: "mix-webapp",
      pr: 783,
      sha: SHA,
      chefe: "agy-gemini",
      primeiroVotante: "claude-code",
      requestId: "req-783-teste-01",
      bloqueantes: 0,
      importantes: 0,
      menores: 0,
      appId: "6256093",
      bot: BOT,
    });
    expect(validarEntradas(envValido({ MENORES: undefined })).menores).toBe(0);
  });

  it.each([
    ["GITHUB_REF em branch de feature", { GITHUB_REF: "refs/heads/feat/783-chefe-executor" }],
    ["GITHUB_REF em tag", { GITHUB_REF: "refs/tags/v1" }],
    ["GITHUB_REF ausente", { GITHUB_REF: undefined }],
    ["BRANCH_PADRAO vazia", { BRANCH_PADRAO: "" }],
    ["BRANCH_PADRAO com traversal", { BRANCH_PADRAO: "../dev" }],
    ["PR zero", { PR: "0" }],
    ["PR negativo", { PR: "-5" }],
    ["PR com zero à esquerda", { PR: "07" }],
    ["PR texto", { PR: "abc" }],
    ["PR ausente", { PR: undefined }],
    ["SHA curto", { SHA: "a".repeat(39) }],
    ["SHA não-hex", { SHA: "g".repeat(40) }],
    ["SHA ausente", { SHA: undefined }],
    ["CHEFE fora da lista", { CHEFE: "russell" }],
    ["CHEFE caixa errada", { CHEFE: "Agy-Gemini" }],
    ["CHEFE vazio", { CHEFE: "" }],
    ["PRIMEIRO_VOTANTE ausente", { PRIMEIRO_VOTANTE: undefined }],
    ["PRIMEIRO_VOTANTE fora da lista", { PRIMEIRO_VOTANTE: "russell" }],
    ["PRIMEIRO_VOTANTE caixa errada", { PRIMEIRO_VOTANTE: "Claude-Code" }],
    ["PRIMEIRO_VOTANTE igual ao CHEFE", { CHEFE: "agy-gemini", PRIMEIRO_VOTANTE: "agy-gemini" }],
    ["PRIMEIRO_VOTANTE igual ao CHEFE (codex)", { CHEFE: "codex", PRIMEIRO_VOTANTE: "codex" }],
    ["REQUEST_ID curto", { REQUEST_ID: "abc1234" }],
    ["REQUEST_ID longo demais", { REQUEST_ID: "a".repeat(81) }],
    ["REQUEST_ID com caracteres inválidos", { REQUEST_ID: "../req-783" }],
    ["BLOQUEANTES negativo", { BLOQUEANTES: "-1" }],
    ["BLOQUEANTES decimal", { BLOQUEANTES: "0.5" }],
    ["BLOQUEANTES texto", { BLOQUEANTES: "zero" }],
    ["BLOQUEANTES vazio", { BLOQUEANTES: "" }],
    ["IMPORTANTES negativo", { IMPORTANTES: "-2" }],
    ["IMPORTANTES decimal", { IMPORTANTES: "1.1" }],
    ["IMPORTANTES ausente", { IMPORTANTES: undefined }],
    ["MENORES negativo", { MENORES: "-1" }],
    ["MENORES decimal", { MENORES: "2.5" }],
    ["MENORES texto", { MENORES: "um" }],
    ["PARECER vazio", { PARECER: "   \n  " }],
    ["PARECER ausente", { PARECER: undefined }],
    ["PARECER excede limite de 65000 chars no corpo total", { PARECER: "x".repeat(65000) }],
    ["MAMI_CHEFE_APP_ID zero", { MAMI_CHEFE_APP_ID: "0" }],
    ["MAMI_CHEFE_APP_ID texto", { MAMI_CHEFE_APP_ID: "abc" }],
    ["MAMI_CHEFE_BOT sem [bot]", { MAMI_CHEFE_BOT: "mami-chefe-mix" }],
    ["MAMI_CHEFE_BOT github-actions", { MAMI_CHEFE_BOT: "github-actions[bot]" }],
    ["MAMI_CHEFE_BOT russell", { MAMI_CHEFE_BOT: "russell[bot]" }],
    ["GITHUB_REPOSITORY sem barra", { GITHUB_REPOSITORY: "WelderBM" }],
    ["GITHUB_REPOSITORY com traversal", { GITHUB_REPOSITORY: "WelderBM/.." }],
    ["MAMI_CHEFE_PRIVATE_KEY ausente", { MAMI_CHEFE_PRIVATE_KEY: "" }],
  ])("recusa entrada inválida: %s", (_caso, override) => {
    expect(() => validarEntradas(envValido(override))).toThrow();
  });
});

describe("criarJwt (#783)", () => {
  it("assina JWT RS256 válido com header/payload exatos e sem padding", () => {
    const agora = 1_700_000_000;
    const jwt = criarJwt({ appId: "6256093", privateKey: CHAVE_PRIVADA, agora });
    const partes = jwt.split(".");
    expect(partes).toHaveLength(3);
    for (const p of partes) expect(p).not.toContain("=");

    const header = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload).toEqual({ iss: "6256093", iat: agora - 60, exp: agora + 540 });

    const verif = createVerify("RSA-SHA256").update(`${partes[0]}.${partes[1]}`).end();
    expect(verif.verify(CHAVE_PUBLICA, partes[2], "base64url")).toBe(true);
  });

  it("aceita chave privada com \\n literais e normaliza antes de assinar", () => {
    const chaveUmaLinha = CHAVE_PRIVADA.replace(/\n/g, "\\n");
    expect(chaveUmaLinha).not.toContain("\n");
    const jwt = criarJwt({ appId: "6256093", privateKey: chaveUmaLinha, agora: 1_700_000_100 });
    const [h, p, s] = jwt.split(".");
    const ok = createVerify("RSA-SHA256").update(`${h}.${p}`).end().verify(CHAVE_PUBLICA, s, "base64url");
    expect(ok).toBe(true);
  });

  it("falha com erro genérico sem vazar material de chave inválida", () => {
    const chaveRuim = "SEGREDO-CONTEUDO-DE-CHAVE-INVALIDA-999999";
    let erro = null;
    try {
      criarJwt({ appId: "6256093", privateKey: chaveRuim, agora: 1_700_000_000 });
    } catch (e) {
      erro = e;
    }
    expect(erro).toBeInstanceOf(Error);
    expect(erro.message).not.toContain(chaveRuim);
  });
});

describe("executar — caminho feliz, recusas, idempotência e sigilo (#783)", () => {
  it("executa na ordem esperada, publica review e comentário compatíveis com o gate", async () => {
    const { fetchImpl, chamadas } = criarMockGitHub();
    const logs = [];
    const res = await executar({
      env: envValido(),
      fetchImpl,
      agora: 1_700_000_000,
      log: (m) => logs.push(m),
    });

    expect(res).toEqual({
      status: "publicado",
      pr: 783,
      sha: SHA,
      chefe: "agy-gemini",
      primeiro_votante: "claude-code",
      request_id: "req-783-teste-01",
      review_id: 4321,
      bloqueantes: 0,
      importantes: 0,
      menores: 1,
    });

    expect(chamadas.map((c) => `${c.metodo} ${c.caminho}`)).toEqual([
      "GET /repos/WelderBM/mix-webapp/installation",
      "POST /app/installations/987654/access_tokens",
      "GET /repos/WelderBM/mix-webapp/pulls/783",
      "GET /repos/WelderBM/mix-webapp/pulls/783/commits?per_page=100&page=1",
      "GET /repos/WelderBM/mix-webapp/pulls/783/reviews?per_page=100&page=1",
      "GET /repos/WelderBM/mix-webapp/issues/783/comments?per_page=100&page=1",
      "GET /repos/WelderBM/mix-webapp/pulls/783",
      "POST /repos/WelderBM/mix-webapp/pulls/783/reviews",
      "POST /repos/WelderBM/mix-webapp/issues/783/comments",
    ]);

    // Token efêmero com escopo mínimo
    expect(chamadas[1].body).toEqual({
      repositories: ["mix-webapp"],
      permissions: { contents: "read", pull_requests: "write", issues: "write" },
    });

    // Review COMMENT exata com linha estruturada mami-execucao-dados (I1)
    const postReview = chamadas[7];
    expect(postReview.body).toEqual({
      commit_id: SHA,
      event: "COMMENT",
      body: corpoReviewEsperado(),
    });

    // Comentário de veredito exato com primeiro_votante (I2)
    const postComment = chamadas[8];
    expect(postComment.body.body.startsWith("mami-veredito-chefe: ")).toBe(true);
    const voto = JSON.parse(postComment.body.body.slice("mami-veredito-chefe: ".length));
    expect(voto).toEqual({
      chefe: "agy-gemini",
      primeiro_votante: "claude-code",
      rubrica: "#675",
      bloqueantes: 0,
      importantes: 0,
      menores: 1,
      sha: SHA,
      request_id: "req-783-teste-01",
      review_id: 4321,
    });

    // Integração ponta-a-ponta com mami/gate (allowlist rotativa)
    const gateRes = avaliarGate({
      bot: BOT,
      chefe: "claude-code,agy-gemini,codex",
      sha: SHA,
      total: 1,
      commits: [criarCommit()],
      revisoes: [{ id: 4321, user: { type: "Bot", login: BOT }, commit_id: SHA, state: "COMMENTED", body: postReview.body.body }],
      comentarios: [{ user: { type: "Bot", login: BOT }, body: postComment.body.body }],
      checks: { ci: "success" },
      veredito: { bloqueantes: 0, sha: SHA },
    });
    expect(gateRes.estado).toBe("liberado");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("review_id=4321");
  });

  it("bloqueia execução em branch de feature sem fazer nenhuma chamada de API", async () => {
    const { fetchImpl, chamadas } = criarMockGitHub();
    await expect(executar({
      env: envValido({ GITHUB_REF: "refs/heads/feat/783-chefe-executor" }),
      fetchImpl,
      log: () => {},
    })).rejects.toThrow(/branch padrão/i);
    expect(chamadas).toHaveLength(0);
  });

  it("recusa sem publicar quando PR está fechado, base != dev ou head diverge (inicial ou no re-cheque)", async () => {
    const cenarios = [
      { pr: { state: "closed", base: { ref: "dev" }, head: { sha: SHA }, commits: 1, user: { login: "WelderBM" } } },
      { pr: { state: "open", base: { ref: "master" }, head: { sha: SHA }, commits: 1, user: { login: "WelderBM" } } },
      { pr: { state: "open", base: { ref: "dev" }, head: { sha: SHA_OUTRO }, commits: 1, user: { login: "WelderBM" } } },
      { prRecheque: { state: "open", base: { ref: "dev" }, head: { sha: SHA_OUTRO }, commits: 1, user: { login: "WelderBM" } } },
    ];
    for (const cenario of cenarios) {
      const { fetchImpl, chamadas } = criarMockGitHub(cenario);
      await expect(executar({ env: envValido(), fetchImpl, log: () => {} })).rejects.toThrow();
      const postsPublicacao = chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"));
      expect(postsPublicacao).toHaveLength(0);
    }
  });

  it("recusa sem publicar quando lista de commits está incompleta ou último SHA diverge", async () => {
    const m1 = criarMockGitHub({
      pr: { state: "open", base: { ref: "dev" }, head: { sha: SHA }, commits: 2, user: { login: "WelderBM" } },
      commits: [criarCommit()],
    });
    await expect(executar({ env: envValido(), fetchImpl: m1.fetchImpl, log: () => {} })).rejects.toThrow(/incompleta/i);
    expect(m1.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    const m2 = criarMockGitHub({
      commits: [criarCommit({ sha: SHA_OUTRO })],
    });
    await expect(executar({ env: envValido(), fetchImpl: m2.fetchImpl, log: () => {} })).rejects.toThrow(/último commit/i);
    expect(m2.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
  });

  it("recusa chefe == primeiro_votante sem fazer nenhuma chamada de API (I2)", async () => {
    const { fetchImpl, chamadas } = criarMockGitHub();
    await expect(executar({
      env: envValido({ CHEFE: "agy-gemini", PRIMEIRO_VOTANTE: "agy-gemini" }),
      fetchImpl,
      log: () => {},
    })).rejects.toThrow(/PRIMEIRO_VOTANTE/i);
    expect(chamadas).toHaveLength(0);
  });

  it("recusa sem publicar quando chefe conflita com autor/trailer (incluindo espaço inicial e e-mail) ou bot (M6)", async () => {
    const cenarios = [
      {
        env: envValido({ CHEFE: "claude-code", PRIMEIRO_VOTANTE: "agy-gemini" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\nCo-Authored-By: Claude <noreply@anthropic.com>" })] },
      },
      {
        env: envValido({ CHEFE: "agy-gemini", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\nCo-Authored-By: Antigravity (Gemini) <noreply@google.com>" })] },
      },
      {
        env: envValido({ CHEFE: "codex", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ authorLogin: "codex", authorName: "Codex" })] },
      },
      {
        // M6: espaço inicial no trailer Co-authored-by
        env: envValido({ CHEFE: "codex", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\n  Co-authored-by: Codex <noreply@example.com>" })] },
      },
      {
        // M6: nome neutro mas e-mail conflita com chefe (família openai/anthropic/gemini)
        env: envValido({ CHEFE: "codex", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\nCo-authored-by: Assistente <dev@openai.com>" })] },
      },
      {
        env: envValido({ CHEFE: "claude-code", PRIMEIRO_VOTANTE: "agy-gemini" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\n\tCo-authored-by: Assistente <noreply@anthropic.com>" })] },
      },
      {
        // M6: nome neutro mas e-mail do próprio bot da App
        env: envValido({ CHEFE: "agy-gemini", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ message: `fix: algo\n\n  Co-authored-by: Assistente <12345+${BOT}@users.noreply.github.com>` })] },
      },
      {
        // M6: e-mail vazio em <>
        env: envValido({ CHEFE: "agy-gemini", PRIMEIRO_VOTANTE: "claude-code" }),
        mock: { commits: [criarCommit({ message: "fix: algo\n\nCo-authored-by: Fulano <>" })] },
      },
      {
        env: envValido({ CHEFE: "agy-gemini" }),
        mock: { pr: { state: "open", base: { ref: "dev" }, head: { sha: SHA }, commits: 1, user: { login: BOT } } },
      },
      {
        env: envValido({ CHEFE: "agy-gemini" }),
        mock: { commits: [criarCommit({ authorLogin: BOT })] },
      },
      {
        env: envValido({ CHEFE: "agy-gemini" }),
        mock: { commits: [criarCommit({ authorLogin: null })] },
      },
    ];
    for (const c of cenarios) {
      const { fetchImpl, chamadas } = criarMockGitHub(c.mock);
      await expect(executar({ env: c.env, fetchImpl, log: () => {} })).rejects.toThrow();
      expect(chamadas.filter((x) => x.metodo === "POST" && x.caminho.includes("/783/"))).toHaveLength(0);
    }
  });

  it("idempotência: já publicado íntegro retorna sucesso sem nenhum POST (aceita CRLF na review da API)", async () => {
    const reviewExistente = {
      id: 777,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado({ eol: "\r\n" }),
    };
    const comentarioExistente = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 0,
        importantes: 0,
        menores: 1,
        sha: SHA,
        request_id: "req-783-teste-01",
        review_id: 777,
      }),
    };
    const { fetchImpl, chamadas } = criarMockGitHub({
      revisoes: [reviewExistente],
      comentarios: [comentarioExistente],
    });
    const logs = [];
    const res = await executar({ env: envValido(), fetchImpl, log: (m) => logs.push(m) });

    expect(res.status).toBe("ja_publicado");
    expect(res.review_id).toBe(777);
    expect(logs[0]).toContain("já publicado");
    expect(chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
  });

  it("idempotência: mesmo request_id com contagem divergente ou em outro SHA falha sem POST", async () => {
    const reviewExistente = {
      id: 777,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado(),
    };
    const comContagemDivergente = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 2,
        importantes: 0,
        menores: 1,
        sha: SHA,
        request_id: "req-783-teste-01",
        review_id: 777,
      }),
    };
    const m1 = criarMockGitHub({ revisoes: [reviewExistente], comentarios: [comContagemDivergente] });
    await expect(executar({ env: envValido(), fetchImpl: m1.fetchImpl, log: () => {} })).rejects.toThrow(/diverge/i);
    expect(m1.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    const comOutroSha = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 0,
        importantes: 0,
        menores: 1,
        sha: SHA_OUTRO,
        request_id: "req-783-teste-01",
        review_id: 777,
      }),
    };
    const m2 = criarMockGitHub({ revisoes: [reviewExistente], comentarios: [comOutroSha] });
    await expect(executar({ env: envValido(), fetchImpl: m2.fetchImpl, log: () => {} })).rejects.toThrow(/outro SHA/i);
    expect(m2.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
  });

  it("idempotência (I1): review órfã íntegra como última review da App publica somente o comentário reusando review_id", async () => {
    const reviewOrfa = {
      id: 888,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado(),
    };
    const { fetchImpl, chamadas } = criarMockGitHub({ revisoes: [reviewOrfa], comentarios: [] });
    const res = await executar({ env: envValido(), fetchImpl, log: () => {} });

    expect(res.status).toBe("comentario_publicado");
    expect(res.review_id).toBe(888);
    const posts = chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"));
    expect(posts).toHaveLength(1);
    expect(posts[0].caminho).toBe("/repos/WelderBM/mix-webapp/issues/783/comments");
    const voto = JSON.parse(posts[0].body.body.slice("mami-veredito-chefe: ".length));
    expect(voto.review_id).toBe(888);
    expect(voto.primeiro_votante).toBe("claude-code");
  });

  it("idempotência (I1): review órfã + retry com contagem ou chefe alterados falha fechado sem POST", async () => {
    const reviewOrfaBloqueante = {
      id: 888,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado({ bloqueantes: 1, importantes: 0, menores: 1 }),
    };

    // Tentativa de alterar contagem (bloqueantes 1 -> 0) no retry do mesmo request_id + SHA
    const mContagem = criarMockGitHub({ revisoes: [reviewOrfaBloqueante], comentarios: [] });
    await expect(executar({
      env: envValido({ BLOQUEANTES: "0", IMPORTANTES: "0", MENORES: "1" }),
      fetchImpl: mContagem.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/dados estruturados/i);
    expect(mContagem.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Tentativa de alterar chefe (agy-gemini -> claude-code) no retry do mesmo request_id + SHA
    const reviewOrfaGemini = {
      id: 889,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado({ chefe: "agy-gemini", primeiroVotante: "claude-code" }),
    };
    const mChefe = criarMockGitHub({ revisoes: [reviewOrfaGemini], comentarios: [] });
    await expect(executar({
      env: envValido({ CHEFE: "claude-code", PRIMEIRO_VOTANTE: "agy-gemini" }),
      fetchImpl: mChefe.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/dados estruturados/i);
    expect(mChefe.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Review órfã antiga sem linha mami-execucao-dados falha fechado
    const reviewSemDados = {
      id: 890,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: `mami-execucao: req-783-teste-01\n${PARECER_PADRAO}`,
    };
    const mSemDados = criarMockGitHub({ revisoes: [reviewSemDados], comentarios: [] });
    await expect(executar({ env: envValido(), fetchImpl: mSemDados.fetchImpl, log: () => {} })).rejects.toThrow(/dados estruturados/i);
    expect(mSemDados.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
  });

  it("idempotência (M4): review órfã que não é a última review da App no PR falha fechado sem POST", async () => {
    const reviewOrfaAntiga = {
      id: 888,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado(),
    };
    const reviewPosteriorApp = {
      id: 999,
      user: { type: "Bot", login: BOT },
      commit_id: SHA_OUTRO,
      state: "COMMENTED",
      body: corpoReviewEsperado({ requestId: "req-783-teste-99", sha: SHA_OUTRO }),
    };
    const m = criarMockGitHub({ revisoes: [reviewOrfaAntiga, reviewPosteriorApp], comentarios: [] });
    await expect(executar({ env: envValido(), fetchImpl: m.fetchImpl, log: () => {} }))
      .rejects.toThrow(/não é a última review da App/i);
    expect(m.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
  });

  it("I1-R2 / M4: recusa novo request_id sobre review órfã bloqueante, aprovadora ou malformada no mesmo SHA (sem POST)", async () => {
    // Cenário X bloqueante órfã (sem comentário) + novo despacho Y 0/0/0 no mesmo SHA
    const reviewOrfaBloqueanteX = {
      id: 910,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado({
        requestId: "req-783-orfa-bloq-X",
        bloqueantes: 1,
        importantes: 0,
        menores: 0,
      }),
    };
    const mBloq = criarMockGitHub({ revisoes: [reviewOrfaBloqueanteX], comentarios: [] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-aprov-Y", BLOQUEANTES: "0", IMPORTANTES: "0", MENORES: "0" }),
      fetchImpl: mBloq.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/req-783-orfa-bloq-X/);
    expect(mBloq.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Cenário X aprovadora órfã (sem comentário) + novo despacho Y no mesmo SHA
    const reviewOrfaAprovadoraX = {
      id: 911,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado({
        requestId: "req-783-orfa-aprov-X",
        bloqueantes: 0,
        importantes: 0,
        menores: 0,
      }),
    };
    const mAprov = criarMockGitHub({ revisoes: [reviewOrfaAprovadoraX], comentarios: [] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-aprov-Y" }),
      fetchImpl: mAprov.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/req-783-orfa-aprov-X/);
    expect(mAprov.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Review da App no mesmo SHA com dados malformados de outro request_id
    const reviewMalformadaOutroReq = {
      id: 912,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: `mami-execucao: req-783-orfa-ruim-Z\nmami-execucao-dados: {quebrado\n${PARECER_PADRAO}`,
    };
    const mMalfOutro = criarMockGitHub({ revisoes: [reviewMalformadaOutroReq], comentarios: [] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-aprov-Y" }),
      fetchImpl: mMalfOutro.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/req-783-orfa-ruim-Z/);
    expect(mMalfOutro.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Review da App no mesmo SHA com corpo totalmente ilegível/sem dados estruturados
    const reviewIlegivel = {
      id: 913,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: "Parecer legado sem cabeçalho nem JSON",
    };
    const mIlegivel = criarMockGitHub({ revisoes: [reviewIlegivel], comentarios: [] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-aprov-Y" }),
      fetchImpl: mIlegivel.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/dados estruturados ausentes ou malformados/i);
    expect(mIlegivel.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Regressão: review órfã bloqueante em SHA anterior (SHA_OUTRO) não bloqueia novo SHA
    const reviewOrfaOutroSha = {
      id: 914,
      user: { type: "Bot", login: BOT },
      commit_id: SHA_OUTRO,
      state: "COMMENTED",
      body: corpoReviewEsperado({
        requestId: "req-783-orfa-r1",
        sha: SHA_OUTRO,
        bloqueantes: 1,
        importantes: 0,
        menores: 0,
      }),
    };
    const mNovoSha = criarMockGitHub({ revisoes: [reviewOrfaOutroSha], comentarios: [] });
    const okNovoSha = await executar({
      env: envValido({ REQUEST_ID: "req-783-novo-sha-r2" }),
      fetchImpl: mNovoSha.fetchImpl,
      log: () => {},
    });
    expect(okNovoSha.status).toBe("publicado");
  });

  it("idempotência: review órfã em outro SHA, com corpo divergente ou duplicada falha sem POST", async () => {
    const baseRev = {
      id: 888,
      user: { type: "Bot", login: BOT },
      commit_id: SHA,
      state: "COMMENTED",
      body: corpoReviewEsperado(),
    };
    for (const revisoes of [
      [{ ...baseRev, commit_id: SHA_OUTRO }],
      [{ ...baseRev, body: corpoReviewEsperado({ parecer: "Outro parecer" }) }],
      [baseRev, { ...baseRev, id: 889 }],
    ]) {
      const m = criarMockGitHub({ revisoes, comentarios: [] });
      await expect(executar({ env: envValido(), fetchImpl: m.fetchImpl, log: () => {} })).rejects.toThrow();
      expect(m.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);
    }
  });

  it("um veredito por SHA (I3): recusa novo request_id sobre SHA com veredito bloqueante ou aprovador existente; permite novo SHA", async () => {
    const votoBloqueanteExistente = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 1,
        importantes: 0,
        menores: 0,
        sha: SHA,
        request_id: "req-783-anterior-01",
        review_id: 700,
      }),
    };
    const mBloq = criarMockGitHub({ comentarios: [votoBloqueanteExistente] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-02" }),
      fetchImpl: mBloq.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/outro request_id/i);
    expect(mBloq.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    const votoAprovadorExistente = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 0,
        importantes: 0,
        menores: 0,
        sha: SHA,
        request_id: "req-783-anterior-01",
        review_id: 700,
      }),
    };
    const mAprov = criarMockGitHub({ comentarios: [votoAprovadorExistente] });
    await expect(executar({
      env: envValido({ REQUEST_ID: "req-783-novo-02" }),
      fetchImpl: mAprov.fetchImpl,
      log: () => {},
    })).rejects.toThrow(/outro request_id/i);
    expect(mAprov.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    // Re-voto legítimo em novo SHA (veredito anterior é de SHA_OUTRO) é permitido
    const votoOutroSha = {
      user: { type: "Bot", login: BOT },
      body: "mami-veredito-chefe: " + JSON.stringify({
        chefe: "agy-gemini",
        primeiro_votante: "claude-code",
        rubrica: "#675",
        bloqueantes: 1,
        importantes: 0,
        menores: 0,
        sha: SHA_OUTRO,
        request_id: "req-783-r1-01",
        review_id: 700,
      }),
    };
    const mNovoSha = criarMockGitHub({ comentarios: [votoOutroSha] });
    const resNovoSha = await executar({
      env: envValido({ REQUEST_ID: "req-783-r2-02" }),
      fetchImpl: mNovoSha.fetchImpl,
      log: () => {},
    });
    expect(resNovoSha.status).toBe("publicado");
  });

  it("pagina commits corretamente e falha fechado ao estourar o teto de 50 páginas", async () => {
    const paginaCheia = Array.from({ length: 100 }, () => criarCommit({ sha: SHA_OUTRO }));
    const ultimo = criarCommit({ sha: SHA });

    // 101 commits em 2 páginas -> sucesso
    const fetchDuasPaginas = async (url, init = {}) => {
      const metodo = init.method ?? "GET";
      const caminho = String(url).replace("https://api.github.com", "");
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/installation") return jsonResponse({ id: 987654 });
      if (metodo === "POST" && caminho === "/app/installations/987654/access_tokens") return jsonResponse({ token: TOKEN_MOCK });
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/pulls/783") {
        return jsonResponse({ state: "open", base: { ref: "dev" }, head: { sha: SHA }, commits: 101, user: { login: "WelderBM" } });
      }
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/pulls/783/commits?per_page=100&page=1") {
        return jsonResponse(paginaCheia);
      }
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/pulls/783/commits?per_page=100&page=2") {
        return jsonResponse([ultimo]);
      }
      if (metodo === "GET" && caminho.includes("/reviews?")) return jsonResponse([]);
      if (metodo === "GET" && caminho.includes("/comments?")) return jsonResponse([]);
      if (metodo === "POST" && caminho.endsWith("/reviews")) return jsonResponse({ id: 555 });
      if (metodo === "POST" && caminho.endsWith("/comments")) return jsonResponse({ id: 556 });
      throw new Error(`Inesperado: ${metodo} ${caminho}`);
    };
    const ok = await executar({ env: envValido(), fetchImpl: fetchDuasPaginas, log: () => {} });
    expect(ok.status).toBe("publicado");

    // 50 páginas sempre cheias -> estoura teto e falha sem publicar
    let posts = 0;
    const fetchEstoura = async (url, init = {}) => {
      const metodo = init.method ?? "GET";
      const caminho = String(url).replace("https://api.github.com", "");
      if (metodo === "POST" && caminho.includes("/783/")) posts += 1;
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/installation") return jsonResponse({ id: 987654 });
      if (metodo === "POST" && caminho === "/app/installations/987654/access_tokens") return jsonResponse({ token: TOKEN_MOCK });
      if (metodo === "GET" && caminho === "/repos/WelderBM/mix-webapp/pulls/783") {
        return jsonResponse({ state: "open", base: { ref: "dev" }, head: { sha: SHA }, commits: 5000, user: { login: "WelderBM" } });
      }
      if (metodo === "GET" && caminho.includes("/commits?")) return jsonResponse(paginaCheia);
      throw new Error(`Inesperado: ${metodo} ${caminho}`);
    };
    await expect(executar({ env: envValido(), fetchImpl: fetchEstoura, log: () => {} })).rejects.toThrow(/teto/i);
    expect(posts).toBe(0);
  });

  it("idempotência: comentário malformado com mesmo request_id falha; sem request_id legível é ignorado", async () => {
    const mMesmoId = criarMockGitHub({
      comentarios: [{ user: { type: "Bot", login: BOT }, body: 'mami-veredito-chefe: {"request_id": "req-783-teste-01", quebrado' }],
    });
    await expect(executar({ env: envValido(), fetchImpl: mMesmoId.fetchImpl, log: () => {} })).rejects.toThrow(/malformado/i);
    expect(mMesmoId.chamadas.filter((c) => c.metodo === "POST" && c.caminho.includes("/783/"))).toHaveLength(0);

    const mIlegivel = criarMockGitHub({
      comentarios: [{ user: { type: "Bot", login: BOT }, body: "mami-veredito-chefe: {quebrado sem id" }],
    });
    const res = await executar({ env: envValido(), fetchImpl: mIlegivel.fetchImpl, log: () => {} });
    expect(res.status).toBe("publicado");
  });

  it("sigilo: logs e erros HTTP simulados nunca vazam chave privada, JWT, token ou parecer", async () => {
    const agora = 1_700_000_000;
    const jwtEsperado = criarJwt({ appId: "6256093", privateKey: CHAVE_PRIVADA, agora });
    const linhaChave = CHAVE_PRIVADA.split("\n").find((l) => l.length >= 20 && !l.startsWith("-----"));

    // 1) Logs no caminho feliz
    const logs = [];
    const okMock = criarMockGitHub();
    await executar({ env: envValido(), fetchImpl: okMock.fetchImpl, agora, log: (m) => logs.push(m) });
    const textoLogs = logs.join("\n");
    for (const segredo of [CHAVE_PRIVADA, linhaChave, jwtEsperado, TOKEN_MOCK, PARECER_PADRAO]) {
      expect(textoLogs).not.toContain(segredo);
    }

    // 2) Erro HTTP simulado tentando ecoar segredos na mensagem da API
    const errMock = criarMockGitHub({
      falhaEm: {
        metodo: "POST",
        caminho: "/repos/WelderBM/mix-webapp/pulls/783/reviews",
        status: 422,
        body: { message: `Falha ecoando ${TOKEN_MOCK} e ${jwtEsperado} e ${linhaChave}` },
      },
    });
    let erroHttp = null;
    try {
      await executar({ env: envValido(), fetchImpl: errMock.fetchImpl, agora, log: () => {} });
    } catch (e) {
      erroHttp = e;
    }
    expect(erroHttp).toBeInstanceOf(Error);
    expect(erroHttp.message).toContain("422");
    for (const segredo of [CHAVE_PRIVADA, linhaChave, jwtEsperado, TOKEN_MOCK]) {
      expect(erroHttp.message).not.toContain(segredo);
    }
  });
});

describe("workflow .github/workflows/mami-chefe-executor.yml (#783)", () => {
  const yaml = readFileSync(
    new URL("../../.github/workflows/mami-chefe-executor.yml", import.meta.url),
    "utf8",
  );

  it("tem apenas workflow_dispatch, environment protegido, permissões mínimas e checkout seguro", () => {
    // Apenas workflow_dispatch em on:
    const blocoOn = yaml.match(/^on:\n([\s\S]*?)\npermissions:/m)?.[1] ?? "";
    const gatilhos = [...blocoOn.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1]);
    expect(gatilhos).toEqual(["workflow_dispatch"]);

    // Permissões exatas no topo: GITHUB_TOKEN só contents:read (M1)
    const blocoPerms = yaml.match(/^permissions:\n([\s\S]*?)\nconcurrency:/m)?.[1] ?? "";
    const perms = [...blocoPerms.matchAll(/^ {2}([a-z-]+):\s*(\S+)/gm)].map((m) => `${m[1]}:${m[2]}`);
    expect(perms).toEqual(["contents:read"]);

    // Concurrency por PR sem cancelamento no meio
    expect(yaml).toContain("group: mami-chefe-executor-pr-${{ inputs.pr }}");
    expect(yaml).toContain("cancel-in-progress: false");

    // Environment protegido obrigatório
    expect(yaml).toMatch(/^ {4}environment:\s*mami-chefe$/m);

    // Checkout da branch padrão com persist-credentials: false
    expect(yaml).toContain("uses: actions/checkout@v4");
    expect(yaml).toContain("ref: ${{ github.event.repository.default_branch }}");
    expect(yaml).toContain("persist-credentials: false");

    // Choice do chefe e primeiro_votante com exatamente as 3 opções (I2)
    const blocoChefe = yaml.match(/ {6}chefe:\n([\s\S]*?)\n {6}primeiro_votante:/)?.[1] ?? "";
    expect(blocoChefe).toContain("type: choice");
    const opcoesChefe = [...blocoChefe.matchAll(/^ {10}-\s*(\S+)/gm)].map((m) => m[1]);
    expect(opcoesChefe).toEqual(["claude-code", "agy-gemini", "codex"]);

    const blocoPrimeiroVotante = yaml.match(/ {6}primeiro_votante:\n([\s\S]*?)\n {6}request_id:/)?.[1] ?? "";
    expect(blocoPrimeiroVotante).toContain("type: choice");
    expect(blocoPrimeiroVotante).toContain("required: true");
    const opcoesVotante = [...blocoPrimeiroVotante.matchAll(/^ {10}-\s*(\S+)/gm)].map((m) => m[1]);
    expect(opcoesVotante).toEqual(["claude-code", "agy-gemini", "codex"]);

    // Secret e inputs só via env:, nunca interpolados no run:
    expect(yaml).toContain("PRIMEIRO_VOTANTE: ${{ inputs.primeiro_votante }}");
    expect(yaml).toContain("MAMI_CHEFE_PRIVATE_KEY: ${{ secrets.MAMI_CHEFE_PRIVATE_KEY }}");
    expect(yaml).toContain("BRANCH_PADRAO: ${{ github.event.repository.default_branch }}");
    const linhasRun = [...yaml.matchAll(/^ {8}run:\s*(.*)$/gm)].map((m) => m[1]);
    expect(linhasRun).toEqual(["node scripts/mami/chefe-executor.mjs"]);
    for (const r of linhasRun) expect(r).not.toContain("${{");
  });
});
