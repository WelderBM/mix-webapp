import { describe, expect, it, vi } from "vitest";
import { comentario, decidir, executar, jaComentado, marcador } from "./integracao-dev.mjs";

const base = "a".repeat(40);
const nova = "b".repeat(40);
const ambiente = (sha) => ({
  GITHUB_TOKEN: "fixture",
  GITHUB_REPOSITORY: "teste/repo",
  GITHUB_SHA: sha,
});
const pr = (number) => ({
  number, draft: true, labels: [], head: { sha: String(number).repeat(40) },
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
    [0, false, "nada"], [0, true, "remover"],
    [1, false, "marcar"], [2, true, "marcar"],
  ])("atraso %i, marcada %s", (n, marcada, acao) => {
    expect(decidir(n, marcada)).toBe(acao);
  });

  it("recusa comparação incompleta", () => {
    expect(() => decidir(undefined, true)).toThrow("behind_by");
  });

  it("deduplica pelo SHA completo", () => {
    const body = comentario(base, 2);
    expect(body).toContain(`<!-- integracao-dev:${base} -->`);
    expect(body).toContain("2 commits atrás");
    expect(jaComentado([{ body }], base)).toBe(true);
    expect(jaComentado([{ body }], base.slice(0, 39) + "b")).toBe(false);
  });

  it("dois PRs verdes na mesma base, merge do primeiro e atualização do segundo", async () => {
    const segundo = pr(2);
    await executar(ambiente(base), simular([pr(1), segundo], comparar(base, 0), comparar(base, 0)));
    const enviar = simular([segundo], comparar(nova, 1), [], label, [label], [], {});
    const resumo = await executar(ambiente(nova), enviar);
    expect(resumo).toMatchObject({ marcar: 1, comentarios: 1 });
    const escritas = enviar.mock.calls.filter(([, op]) => op.method === "POST");
    expect(escritas.map(([url, op]) => [new URL(url).pathname, JSON.parse(op.body)])).toEqual([
      ["/repos/teste/repo/labels", expect.objectContaining(label)],
      ["/repos/teste/repo/issues/2/labels", { labels: [label.name] }],
      ["/repos/teste/repo/issues/2/comments", { body: comentario(nova, 1) }],
    ]);
    const atualizado = { ...segundo, labels: [label], head: pr(3).head };
    const remover = simular([atualizado], comparar(nova, 0), []);
    await executar(ambiente(nova), remover);
    expect(remover).toHaveBeenLastCalledWith(expect.stringMatching(/issues\/2\/labels\/desatualizado-dev$/),
      expect.objectContaining({ method: "DELETE" }));
  });

  it("percorre PRs e comentários até a segunda página sem duplicar", async () => {
    const atuais = Array.from({ length: 100 }, (_, i) => ({ ...pr(1), number: i + 1 }));
    const enviar = simular(atuais, [{ ...pr(2), number: 101, labels: [label] }],
      ...atuais.map(() => comparar(base, 0)), comparar(base, 1),
      Array(100).fill({ body: "" }), [{ body: marcador(base) }]);
    const resumo = await executar(ambiente(base), enviar, vi.fn());
    expect(resumo).toEqual({ marcar: 1, remover: 0, nada: 100, comentarios: 0 });
    expect(enviar.mock.calls[1][0]).toContain("pulls?state=open&base=dev&per_page=100&page=2");
    expect(enviar.mock.calls.at(-1)[0]).toContain("issues/101/comments?per_page=100&page=2");
  });

  it("interrompe se dev avançar durante a execução", async () => {
    await expect(executar(ambiente(base), simular([pr(1)], comparar(nova, 1)))).rejects.toThrow("dev mudou");
  });

  it("propaga falha de escrita mesmo após ler a label existente", async () => {
    const enviar = simular([pr(1)], comparar(base, 1), [label], new Response(null, { status: 403 }));
    await expect(executar(ambiente(base), enviar)).rejects.toThrow("POST issues/1/labels: HTTP 403");
  });
});
