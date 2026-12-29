import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { comentario, decidir, executar, jaComentado, marcador } from "./integracao-dev.mjs";

const base = "a".repeat(40);
const nova = "b".repeat(40);
const mergePr = "c".repeat(40);
const headNovo = "d".repeat(40);
const bot = { login: "github-actions[bot]", type: "Bot" };
const ambiente = (sha, extras = {}) => ({
  GITHUB_TOKEN: "fixture",
  GITHUB_REPOSITORY: "teste/repo",
  GITHUB_SHA: sha,
  ...extras,
});
const pr = (number, extras = {}) => {
  const { head, ...resto } = extras;
  return {
    number,
    state: "open",
    base: { ref: "dev" },
    draft: true,
    labels: [],
    head: {
      sha: String(number).repeat(40),
      repo: { full_name: "teste/repo" },
      ...head,
    },
    ...resto,
  };
};
const label = { name: "desatualizado-dev" };
const comparar = (sha, behind_by) => ({ base_commit: { sha }, behind_by });
const refDev = (sha) => ({ ref: "refs/heads/dev", object: { sha } });

function simular(...respostas) {
  return vi.fn(async () => {
    const dado = respostas.shift();
    if (dado === undefined) throw new Error("Requisição inesperada");
    return dado instanceof Response ? dado : Response.json(dado);
  });
}

describe("integração com dev", () => {
  it.each([
    [0, false, "nada"],
    [0, true, "remover"],
    [1, false, "marcar"],
    [2, true, "marcar"],
  ])("atraso %i, marcada %s", (n, marcada, acao) => {
    expect(decidir(n, marcada)).toBe(acao);
  });

  it("recusa comparação incompleta", () => {
    expect(() => decidir(undefined, true)).toThrow("behind_by");
  });

  it("deduplica pelo SHA completo exigindo autor github-actions[bot] e body string", () => {
    const body = comentario(base, 2);
    expect(body).toContain(`<!-- integracao-dev:${base} -->`);
    expect(body).toContain("2 commits atrás");
    expect(jaComentado([{ user: bot, body }], base)).toBe(true);
    expect(jaComentado([{ user: bot, body }], base.slice(0, 39) + "b")).toBe(false);
    expect(jaComentado([{ user: bot, body: null }, { body: null }], base)).toBe(false);
    expect(jaComentado([{ user: { login: "terceiro", type: "User" }, body }], base)).toBe(false);
    expect(jaComentado([{ user: { login: "github-actions[bot]", type: "User" }, body }], base)).toBe(false);
    expect(jaComentado([{ user: { login: "outro-bot[bot]", type: "Bot" }, body }], base)).toBe(false);
  });

  it("dois PRs verdes na mesma base, merge do primeiro e atualização do segundo", async () => {
    const segundo = pr(2);
    const verdes = simular([pr(1), segundo], comparar(base, 0), comparar(base, 0));
    await executar(ambiente(base), verdes, vi.fn());
    for (const [, op] of verdes.mock.calls) {
      expect(op.method).toBe("GET");
      expect(op.headers).toMatchObject({
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": expect.any(String),
      });
      expect(op.headers["Content-Type"]).toBeUndefined();
      expect("body" in op).toBe(false);
    }

    const enviar = simular(
      [segundo],
      comparar(nova, 1),
      [],
      refDev(nova),
      segundo,
      label,
      refDev(nova),
      segundo,
      [label],
      [],
      refDev(nova),
      segundo,
      [],
      {},
    );
    const resumo = await executar(ambiente(nova), enviar, vi.fn());
    expect(resumo).toMatchObject({ marcar: 1, comentarios: 1, abortados: 0 });
    const escritas = enviar.mock.calls.filter(([, op]) => op.method === "POST");
    expect(escritas.map(([url, op]) => [new URL(url).pathname, JSON.parse(op.body)])).toEqual([
      ["/repos/teste/repo/labels", expect.objectContaining(label)],
      ["/repos/teste/repo/issues/2/labels", { labels: [label.name] }],
      ["/repos/teste/repo/issues/2/comments", { body: comentario(nova, 1) }],
    ]);

    const atualizado = { ...segundo, labels: [label], head: pr(3).head };
    const remover = simular([atualizado], comparar(nova, 0), refDev(nova), atualizado, []);
    await executar(ambiente(nova), remover, vi.fn());
    const [urlDelete, opDelete] = remover.mock.calls.at(-1);
    expect(urlDelete).toMatch(/issues\/2\/labels\/desatualizado-dev$/);
    expect(opDelete.method).toBe("DELETE");
    expect(opDelete.headers["Content-Type"]).toBeUndefined();
    expect("body" in opDelete).toBe(false);
  });

  it("percorre PRs e comentários até a segunda página sem duplicar", async () => {
    const atuais = Array.from({ length: 100 }, (_, i) => ({ ...pr(1), number: i + 1 }));
    const enviar = simular(
      atuais,
      [{ ...pr(2), number: 101, labels: [label] }],
      ...atuais.map(() => comparar(base, 0)),
      comparar(base, 1),
      Array(100).fill({ user: bot, body: "" }),
      [{ user: bot, body: marcador(base) }],
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 100, comentarios: 0, abortados: 0 });
    expect(enviar.mock.calls[1][0]).toContain("pulls?state=open&base=dev&per_page=100&page=2");
    expect(enviar.mock.calls.at(-1)[0]).toContain("issues/101/comments?per_page=100&page=2");
  });

  it("não suprime aviso quando comentário com marcador foi forjado por terceiro", async () => {
    const alvo = pr(1, { labels: [label] });
    const comentarios = [{ user: { login: "externo", type: "User" }, body: marcador(base) }, { user: bot, body: null }];
    const enviar = simular(
      [alvo],
      comparar(base, 1),
      comentarios,
      refDev(base),
      alvo,
      comentarios,
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1, abortados: 0 });
    expect(enviar.mock.calls.at(-1)[0]).toMatch(/issues\/1\/comments$/);
  });

  it("trata label de forma case-insensitive na marcação e na remoção", async () => {
    const outraCaixa = { name: "Desatualizado-Dev" };
    const pr1 = pr(1);
    const pr2 = pr(2, { labels: [outraCaixa] });
    const pr3 = pr(3, { labels: [outraCaixa] });
    const enviar = simular(
      [pr1, pr2, pr3],
      comparar(base, 1),
      [outraCaixa],
      refDev(base),
      pr1,
      [outraCaixa],
      [],
      refDev(base),
      pr1,
      [],
      {},
      comparar(base, 2),
      [{ user: bot, body: marcador(base) }],
      comparar(base, 0),
      refDev(base),
      pr3,
      new Response(null, { status: 204 }),
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 2, remover: 1, nada: 0, comentarios: 1, abortados: 0 });
    const chamadas = enviar.mock.calls.map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(chamadas).not.toContainEqual(["POST", "/repos/teste/repo/labels"]);
    expect(chamadas).toContainEqual(["POST", "/repos/teste/repo/issues/1/labels"]);
    expect(chamadas).not.toContainEqual(["POST", "/repos/teste/repo/issues/2/labels"]);
    expect(chamadas).toContainEqual(["DELETE", "/repos/teste/repo/issues/3/labels/Desatualizado-Dev"]);
  });

  it("trata corrida HTTP 422 already_exists na criação da label como idempotente", async () => {
    const corrida422 = new Response(
      JSON.stringify({
        message: "Validation Failed",
        errors: [{ resource: "Label", code: "already_exists", field: "name" }],
      }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );
    const pr1 = pr(1);
    const enviar = simular(
      [pr1],
      comparar(base, 1),
      [],
      refDev(base),
      pr1,
      corrida422,
      refDev(base),
      pr1,
      [label],
      [],
      refDev(base),
      pr1,
      [],
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1, abortados: 0 });
  });

  it("falha quando POST /labels retorna 422 por erro que não é already_exists", async () => {
    const erro422 = new Response(
      JSON.stringify({
        message: "Validation Failed",
        errors: [{ resource: "Label", code: "invalid", field: "color" }],
      }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );
    const pr1 = pr(1);
    const enviar = simular([pr1], comparar(base, 1), [], refDev(base), pr1, erro422);
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("POST labels: HTTP 422");
  });

  it("trata DELETE 404 da label como idempotente e continua para os PRs restantes", async () => {
    const pr1 = pr(1, { labels: [label] });
    const pr2 = pr(2);
    const enviar = simular(
      [pr1, pr2],
      comparar(base, 0),
      refDev(base),
      pr1,
      new Response(null, { status: 404 }),
      comparar(base, 1),
      [label],
      refDev(base),
      pr2,
      [label],
      [],
      refDev(base),
      pr2,
      [],
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 1, nada: 0, comentarios: 1, abortados: 0 });
  });

  it("isola PR com compare 404, processa os restantes e falha agregado ao final", async () => {
    const pr2 = pr(2);
    const enviar = simular(
      [pr(1), pr2],
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
      comparar(base, 1),
      [label],
      refDev(base),
      pr2,
      [label],
      [],
      refDev(base),
      pr2,
      [],
      {},
    );
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow(
      /Falhas ao processar 1 PR\(s\): #1: GET compare\/dev\.\.\.1{40}: HTTP 404/,
    );
    const chamadas = enviar.mock.calls.map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(chamadas).toContainEqual(["POST", "/repos/teste/repo/issues/2/labels"]);
    expect(chamadas).toContainEqual(["POST", "/repos/teste/repo/issues/2/comments"]);
  });

  it("valida head.sha antes de compare, isola erro e continua para os PRs restantes", async () => {
    const pr3 = pr(3);
    const enviar = simular(
      [pr(1, { head: { sha: "../invalido" } }), pr(2, { head: { sha: "A".repeat(40) } }), pr3],
      comparar(base, 1),
      [label],
      refDev(base),
      pr3,
      [label],
      [],
      refDev(base),
      pr3,
      [],
      {},
    );
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow(
      /Falhas ao processar 2 PR\(s\): #1: head\.sha inválido.*#2: head\.sha inválido/,
    );
    const urls = enviar.mock.calls.map(([url]) => url);
    expect(urls.some((u) => u.includes("../invalido"))).toBe(false);
    expect(urls.some((u) => u.includes("A".repeat(40)))).toBe(false);
    expect(urls.some((u) => u.endsWith("/issues/3/comments"))).toBe(true);
  });

  it("isola payload sem base_commit sem TypeError e processa PR seguinte", async () => {
    const enviar = simular([pr(1), pr(2)], { behind_by: 1 }, comparar(base, 0));
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow(
      /Falhas ao processar 1 PR\(s\): #1: base_commit\.sha inválido/,
    );
    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it("interrompe imediatamente se dev avançar durante a execução", async () => {
    const enviar = simular([pr(1), pr(2)], comparar(nova, 1));
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("dev mudou");
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it("propaga falha de escrita mesmo após ler a label existente", async () => {
    const pr1 = pr(1);
    const enviar = simular(
      [pr1],
      comparar(base, 1),
      [label],
      refDev(base),
      pr1,
      new Response(null, { status: 403 }),
    );
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("POST issues/1/labels: HTTP 403");
  });

  it("mudança concorrente de head aborta marcação e comentário e continua para PR seguinte", async () => {
    const pr1 = pr(1);
    const pr1Atualizado = pr(1, { head: { sha: headNovo } });
    const pr2 = pr(2);
    const enviar = simular(
      [pr1, pr2],
      comparar(base, 1),
      [],
      refDev(base),
      pr1Atualizado,
      comparar(base, 1),
      [label],
      refDev(base),
      pr2,
      [label],
      [],
      refDev(base),
      pr2,
      [],
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1, abortados: 1 });
    const escritas = enviar.mock.calls
      .filter(([, op]) => op.method !== "GET")
      .map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(escritas).toEqual([
      ["POST", "/repos/teste/repo/issues/2/labels"],
      ["POST", "/repos/teste/repo/issues/2/comments"],
    ]);
  });

  it("mudança concorrente de head entre label e comentário aborta apenas o comentário", async () => {
    const pr1 = pr(1);
    const pr1Atualizado = pr(1, { head: { sha: headNovo } });
    const enviar = simular(
      [pr1],
      comparar(base, 1),
      [label],
      refDev(base),
      pr1,
      [label],
      [],
      refDev(base),
      pr1Atualizado,
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 1 });
    const escritas = enviar.mock.calls
      .filter(([, op]) => op.method !== "GET")
      .map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(escritas).toEqual([["POST", "/repos/teste/repo/issues/1/labels"]]);
  });

  it("revalida comentários imediatamente antes do POST e evita duplicar aviso em corrida", async () => {
    const pr1 = pr(1);
    const enviar = simular(
      [pr1],
      comparar(base, 1),
      [label],
      refDev(base),
      pr1,
      [label],
      [],
      refDev(base),
      pr1,
      [{ user: bot, body: marcador(base) }],
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 0, abortados: 0 });
    const chamadas = enviar.mock.calls.map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(chamadas).not.toContainEqual(["POST", "/repos/teste/repo/issues/1/comments"]);
    expect(chamadas.slice(-4)).toEqual([
      ["GET", "/repos/teste/repo/issues/1/comments"],
      ["GET", "/repos/teste/repo/git/ref/heads/dev"],
      ["GET", "/repos/teste/repo/pulls/1"],
      ["GET", "/repos/teste/repo/issues/1/comments"],
    ]);
  });

  it("mudança concorrente de head aborta remoção da label", async () => {
    const pr1 = pr(1, { labels: [label] });
    const pr1Atualizado = pr(1, { labels: [label], head: { sha: headNovo } });
    const enviar = simular([pr1], comparar(base, 0), refDev(base), pr1Atualizado);
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 1 });
    const escritas = enviar.mock.calls.filter(([, op]) => op.method !== "GET");
    expect(escritas).toEqual([]);
  });

  it("avanço concorrente de dev antes da remoção interrompe sem deletar a label", async () => {
    const pr1 = pr(1, { labels: [label] });
    const enviar = simular([pr1], comparar(base, 0), refDev(nova));
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("dev mudou");
    expect(enviar.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);
  });

  it("avanço concorrente de dev antes do POST de label interrompe sem aplicar label nem comentar", async () => {
    const pr1 = pr(1);
    const enviarLabelExistente = simular([pr1], comparar(base, 1), [label], refDev(nova));
    await expect(executar(ambiente(base), enviarLabelExistente, vi.fn())).rejects.toThrow("dev mudou");
    expect(new URL(enviarLabelExistente.mock.calls.at(-1)[0]).pathname).toBe("/repos/teste/repo/git/ref/heads/dev");
    expect(enviarLabelExistente.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);

    const enviarCriarLabel = simular([pr1], comparar(base, 1), [], refDev(nova));
    await expect(executar(ambiente(base), enviarCriarLabel, vi.fn())).rejects.toThrow("dev mudou");
    expect(new URL(enviarCriarLabel.mock.calls.at(-1)[0]).pathname).toBe("/repos/teste/repo/git/ref/heads/dev");
    expect(enviarCriarLabel.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);
  });

  it("avanço concorrente de dev antes do POST de comentário interrompe sem publicar aviso obsoleto", async () => {
    const pr1 = pr(1);
    const enviarAposLabel = simular(
      [pr1],
      comparar(base, 1),
      [label],
      refDev(base),
      pr1,
      [label],
      [],
      refDev(nova),
    );
    await expect(executar(ambiente(base), enviarAposLabel, vi.fn())).rejects.toThrow("dev mudou");
    expect(new URL(enviarAposLabel.mock.calls.at(-1)[0]).pathname).toBe("/repos/teste/repo/git/ref/heads/dev");
    const escritasAposLabel = enviarAposLabel.mock.calls
      .filter(([, op]) => op.method !== "GET")
      .map(([url, op]) => [op.method, new URL(url).pathname]);
    expect(escritasAposLabel).toEqual([["POST", "/repos/teste/repo/issues/1/labels"]]);

    const prJaMarcado = pr(2, { labels: [label] });
    const enviarJaMarcado = simular([prJaMarcado], comparar(base, 1), [], refDev(nova));
    await expect(executar(ambiente(base), enviarJaMarcado, vi.fn())).rejects.toThrow("dev mudou");
    expect(new URL(enviarJaMarcado.mock.calls.at(-1)[0]).pathname).toBe("/repos/teste/repo/git/ref/heads/dev");
    expect(enviarJaMarcado.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);
  });

  it("PR fechado ou retargeted concorrentemente antes da escrita aborta escrita sem falha", async () => {
    const pr1 = pr(1, { labels: [label] });
    const pr2 = pr(2, { labels: [label] });
    const enviar = simular(
      [pr1, pr2],
      comparar(base, 0),
      refDev(base),
      pr(1, { state: "closed", labels: [label] }),
      comparar(base, 0),
      refDev(base),
      pr(2, { base: { ref: "master" }, labels: [label] }),
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 2 });
    expect(enviar.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);
  });

  it("reconciliação remove marca de PR atualizado usando ponta atual de dev", async () => {
    const atualizado = pr(2, { labels: [label], head: { sha: headNovo } });
    const enviar = simular(
      refDev(nova),
      atualizado,
      comparar(nova, 0),
      refDev(nova),
      atualizado,
      new Response(null, { status: 204 }),
    );
    const resumo = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "2" }),
      enviar,
      vi.fn(),
    );
    expect(resumo).toEqual({ marcar: 0, remover: 1, nada: 0, comentarios: 0, abortados: 0 });
    expect(enviar.mock.calls.map(([url, op]) => [op.method, new URL(url).pathname])).toEqual([
      ["GET", "/repos/teste/repo/git/ref/heads/dev"],
      ["GET", "/repos/teste/repo/pulls/2"],
      ["GET", `/repos/teste/repo/compare/dev...${headNovo}`],
      ["GET", "/repos/teste/repo/git/ref/heads/dev"],
      ["GET", "/repos/teste/repo/pulls/2"],
      ["DELETE", "/repos/teste/repo/issues/2/labels/desatualizado-dev"],
    ]);
  });

  it("reconciliação é idempotente em PR ainda atrasado e ignora PR fechado ou fora de dev", async () => {
    const atrasado = pr(4, { labels: [label] });
    const enviarAtrasado = simular(
      refDev(nova),
      atrasado,
      comparar(nova, 2),
      [{ user: bot, body: marcador(nova) }],
    );
    const resumoAtrasado = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "4" }),
      enviarAtrasado,
      vi.fn(),
    );
    expect(resumoAtrasado).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 0, abortados: 0 });
    expect(enviarAtrasado.mock.calls.filter(([, op]) => op.method !== "GET")).toEqual([]);

    const enviarFechado = simular(refDev(nova), pr(5, { state: "closed", labels: [label] }));
    const resumoFechado = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "5" }),
      enviarFechado,
      vi.fn(),
    );
    expect(resumoFechado).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 0 });

    const enviarOutraBase = simular(refDev(nova), pr(6, { base: { ref: "master" }, labels: [label] }));
    const resumoOutraBase = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "6" }),
      enviarOutraBase,
      vi.fn(),
    );
    expect(resumoOutraBase).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 0 });
  });

  it("reconciliação falha fechado sem PR alvo válido no evento pull_request", async () => {
    await expect(
      executar(ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "" }), vi.fn(), vi.fn()),
    ).rejects.toThrow("PR alvo ausente");
    await expect(
      executar(ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "abc" }), vi.fn(), vi.fn()),
    ).rejects.toThrow("PR alvo inválido");
  });

  it("exclui PRs de fork na varredura e no modo pull_request de forma consistente", async () => {
    const forkExterno = pr(1, { head: { repo: { full_name: "externo/repo" } } });
    const forkRemovido = pr(2, { head: { repo: null } });
    const mesmoRepoOutraCaixa = pr(3, { head: { repo: { full_name: "Teste/Repo" } } });
    const enviarVarredura = simular(
      [forkExterno, forkRemovido, mesmoRepoOutraCaixa],
      comparar(base, 1),
      [label],
      refDev(base),
      mesmoRepoOutraCaixa,
      [label],
      [],
      refDev(base),
      mesmoRepoOutraCaixa,
      [],
      {},
    );
    const resumoVarredura = await executar(ambiente(base), enviarVarredura, vi.fn());
    expect(resumoVarredura).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1, abortados: 0 });
    const urlsVarredura = enviarVarredura.mock.calls.map(([url]) => new URL(url).pathname);
    expect(urlsVarredura.some((p) => p.includes("/1") || p.includes("/2"))).toBe(false);
    expect(urlsVarredura).toContain("/repos/teste/repo/issues/3/labels");
    expect(urlsVarredura).toContain("/repos/teste/repo/issues/3/comments");

    const enviarPrFork = simular(refDev(nova), forkExterno);
    const resumoPrFork = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "1" }),
      enviarPrFork,
      vi.fn(),
    );
    expect(resumoPrFork).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 0 });
    expect(enviarPrFork).toHaveBeenCalledTimes(2);

    const enviarPrForkRemovido = simular(refDev(nova), forkRemovido);
    const resumoPrForkRemovido = await executar(
      ambiente(mergePr, { GITHUB_EVENT_NAME: "pull_request", INTEGRACAO_DEV_PR: "2" }),
      enviarPrForkRemovido,
      vi.fn(),
    );
    expect(resumoPrForkRemovido).toEqual({ marcar: 0, remover: 0, nada: 0, comentarios: 0, abortados: 0 });
    expect(enviarPrForkRemovido).toHaveBeenCalledTimes(2);
  });

  it("workflow serializa varredura e pull_request em fila sem descarte e exclui forks", () => {
    const workflow = readFileSync(new URL("../../.github/workflows/integracao-dev.yml", import.meta.url), "utf8");
    expect(workflow).toMatch(
      /^\s*concurrency:\n\s*group:\s*integracao-dev\n\s*cancel-in-progress:\s*false\n\s*queue:\s*max\s*$/m,
    );
    expect(workflow).not.toContain("integracao-dev-pr-");
    expect(workflow).toContain("github.event.pull_request.head.repo.full_name == github.repository");
  });
});
