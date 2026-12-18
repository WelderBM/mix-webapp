import { describe, expect, it, vi } from "vitest";
import { comentario, decidir, executar, jaComentado, marcador } from "./integracao-dev.mjs";

const base = "a".repeat(40);
const nova = "b".repeat(40);
const bot = { login: "github-actions[bot]", type: "Bot" };
const ambiente = (sha) => ({
  GITHUB_TOKEN: "fixture",
  GITHUB_REPOSITORY: "teste/repo",
  GITHUB_SHA: sha,
});
const pr = (number, extras = {}) => ({
  number,
  draft: true,
  labels: [],
  head: { sha: String(number).repeat(40) },
  ...extras,
});
const label = { name: "desatualizado-dev" };
const comparar = (sha, behind_by) => ({ base_commit: { sha }, behind_by });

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

    const enviar = simular([segundo], comparar(nova, 1), [], label, [label], [], {});
    const resumo = await executar(ambiente(nova), enviar, vi.fn());
    expect(resumo).toMatchObject({ marcar: 1, comentarios: 1 });
    const escritas = enviar.mock.calls.filter(([, op]) => op.method === "POST");
    expect(escritas.map(([url, op]) => [new URL(url).pathname, JSON.parse(op.body)])).toEqual([
      ["/repos/teste/repo/labels", expect.objectContaining(label)],
      ["/repos/teste/repo/issues/2/labels", { labels: [label.name] }],
      ["/repos/teste/repo/issues/2/comments", { body: comentario(nova, 1) }],
    ]);

    const atualizado = { ...segundo, labels: [label], head: pr(3).head };
    const remover = simular([atualizado], comparar(nova, 0), []);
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
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 100, comentarios: 0 });
    expect(enviar.mock.calls[1][0]).toContain("pulls?state=open&base=dev&per_page=100&page=2");
    expect(enviar.mock.calls.at(-1)[0]).toContain("issues/101/comments?per_page=100&page=2");
  });

  it("não suprime aviso quando comentário com marcador foi forjado por terceiro", async () => {
    const enviar = simular(
      [pr(1, { labels: [label] })],
      comparar(base, 1),
      [{ user: { login: "externo", type: "User" }, body: marcador(base) }, { user: bot, body: null }],
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1 });
    expect(enviar.mock.calls.at(-1)[0]).toMatch(/issues\/1\/comments$/);
  });

  it("trata label de forma case-insensitive na marcação e na remoção", async () => {
    const outraCaixa = { name: "Desatualizado-Dev" };
    const enviar = simular(
      [pr(1), pr(2, { labels: [outraCaixa] }), pr(3, { labels: [outraCaixa] })],
      comparar(base, 1),
      [outraCaixa],
      [outraCaixa],
      [],
      {},
      comparar(base, 2),
      [{ user: bot, body: marcador(base) }],
      comparar(base, 0),
      new Response(null, { status: 204 }),
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 2, remover: 1, nada: 0, comentarios: 1 });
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
    const enviar = simular([pr(1)], comparar(base, 1), [], corrida422, [label], [], {});
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 0, comentarios: 1 });
  });

  it("falha quando POST /labels retorna 422 por erro que não é already_exists", async () => {
    const erro422 = new Response(
      JSON.stringify({
        message: "Validation Failed",
        errors: [{ resource: "Label", code: "invalid", field: "color" }],
      }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );
    const enviar = simular([pr(1)], comparar(base, 1), [], erro422);
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("POST labels: HTTP 422");
  });

  it("trata DELETE 404 da label como idempotente e continua para os PRs restantes", async () => {
    const enviar = simular(
      [pr(1, { labels: [label] }), pr(2)],
      comparar(base, 0),
      new Response(null, { status: 404 }),
      comparar(base, 1),
      [label],
      [label],
      [],
      {},
    );
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 1, nada: 0, comentarios: 1 });
  });

  it("isola PR com fork/compare 404, processa os restantes e falha agregado ao final", async () => {
    const enviar = simular(
      [pr(1), pr(2)],
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
      comparar(base, 1),
      [label],
      [label],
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
    const enviar = simular(
      [pr(1, { head: { sha: "../invalido" } }), pr(2, { head: { sha: "A".repeat(40) } }), pr(3)],
      comparar(base, 1),
      [label],
      [label],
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
    const enviar = simular([pr(1)], comparar(base, 1), [label], new Response(null, { status: 403 }));
    await expect(executar(ambiente(base), enviar, vi.fn())).rejects.toThrow("POST issues/1/labels: HTTP 403");
  });
});
