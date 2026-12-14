import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { montarEntrada, sanitizarPercentuais } from "./coleta-painel.mjs";
import { montarPainel } from "./painel-saude.mjs";

const antes = "2026-12-10T23:00:00Z";
const inicio = "2026-12-11T00:00:00Z";
const meio = "2026-12-12T00:00:00Z";
const agora = "2026-12-14T00:00:00Z";
const futuro = "2026-12-14T00:00:01Z";
const janela = { agora, janelaHoras: 72 };
const montar = (dados) => montarEntrada({ ...janela, prs: [], cabeca: sha(0), commits: [limite], itens: [], ...dados });
const sha = (n) => String(n).repeat(40).slice(0, 40);
const pr = (number, merged_at, title = "Entrega", body = null) =>
  ({ number, merged_at, title, body, merge_commit_sha: sha(number) });
const commit = (n, date, message, pais = [0]) =>
  ({ sha: sha(n), commit: { committer: { date }, message }, parents: pais.map((p) => ({ sha: sha(p) })) });
const limite = commit(0, antes, "anterior", []);
const label = (event, created_at) => ({ event, created_at, label: { name: "precisa-de-voce" } });
const comentario = (id, created_at, estado = "blocker") => ({
  id, created_at,
  body: `agente: teste\nfrente: mami\nestado: ${estado}\nhead: ${sha(1)}\nbloqueantes: 1\nproximo: revisar\ndono: teste`,
});
const item = { number: 7, closed_at: null, timeline: [], comentarios: [] };

describe("merges e reverts", () => {
  it("conta o merge direto e ignora merge e revert laterais", () => {
    const { entrada, avisos } = montar({
      prs: [pr(1, inicio)], cabeca: sha(4),
      commits: [commit(4, agora, "direto", [1, 3]), commit(3, meio, "Revert #1", [2]),
        commit(2, meio, "merge dev", [0, 1]), commit(1, inicio, "Entrega"), limite],
    });
    expect(entrada.merges.map((m) => [m.sha, m.revertAt])).toEqual([[sha(1), null], [sha(4), null]]);
    expect(avisos).toEqual([]);
  });

  it("exige cabeça e primeiro pai até cruzar o início inclusive", () => {
    expect(() => montar({ commits: [] })).toThrow(/incompleta/);
    expect(() => montar({ cabeca: sha(1), commits: [commit(1, inicio, "merge", [2, 0]), limite] }))
      .toThrow(/incompleta/);
    expect(() => montar({ cabeca: sha(1), commits: [commit(1, inicio, "raiz", [])] }))
      .toThrow(/pai ausente/);
  });

  it("liga o revert do GitHub ao PR do corpo, mesmo com a issue no título", () => {
    const { entrada, avisos } = montar({
      prs: [pr(710, meio, "feat: x (#695)"),
        pr(712, agora, 'Revert "feat: x (#695)"', "Reverts WelderBM/mix-webapp#710")],
    });
    expect(avisos).toEqual([]);
    expect(entrada.merges.find((m) => m.pr === 710).revertAt).toBe(agora);
    expect(montarPainel({ ...janela, ...entrada }).metricas.reverts48h.valor).toBe(1);
  });

  it("prioriza a linha Reverts do corpo sobre o título manual", () => {
    const { entrada } = montar({
      prs: [pr(1, inicio), pr(2, meio), pr(3, agora, "Revert #1", "Detalhes\nReverts WelderBM/mix-webapp#2")],
    });
    expect(entrada.merges.map((m) => m.revertAt)).toEqual([null, agora, null]);
  });

  it("avisa sem ligar o número da issue no título a um PR existente", () => {
    const { entrada, avisos } = montar({ prs: [pr(2, meio), pr(3, agora, 'Revert "x (#2)"')] });
    expect(entrada.merges[0].revertAt).toBeNull();
    expect(avisos).toEqual(["github-pr#3: revert sem alvo válido na janela"]);
  });

  it("inclui as duas bordas, deduplica commits e mantém o primeiro revert", () => {
    const { entrada, avisos } = montar({
      prs: [pr(3, agora, 'Revert #2'), pr(2, meio), pr(1, inicio),
        pr(4, null), pr(5, antes), pr(6, futuro, "Revert #3")],
      cabeca: sha(8),
      commits: [limite, commit(1, inicio, "merge", [0, 6]), commit(7, meio, "merge", [1, 5]),
        commit(8, agora, "Revert #1", [9]), commit(9, meio, "This reverts commit 1111111.", [7])],
    });
    expect(avisos).toEqual([]);
    expect(entrada.merges.map((m) => [m.pr, m.revertAt])).toEqual([
      [1, meio], [null, null], [2, agora], [3, null],
    ]);
    expect(entrada.merges[1].fonte).toBe("github-commit:7777777");
    expect(Object.keys(entrada).sort()).toEqual(["merges", "paradas", "percentuaisExternos"]);
    const { metricas } = montarPainel({ ...janela, ...entrada });
    expect(metricas.mergesNaJanela.valor).toBe(4);
    expect(metricas.reverts48h.valor).toBe(2);
  });

  it("registra além das 48h, prioriza SHA e avisa sem criar merge fictício", () => {
    const { entrada, avisos } = montar({
      prs: [pr(1, inicio), pr(2, meio), pr(3, agora, "Revert #2", "This reverts commit 1111111.")],
      cabeca: sha(4), commits: [limite, commit(4, agora, "Revert #404", [5]), commit(5, agora, "Revert #2")],
    });
    expect(entrada.merges.map((m) => m.revertAt)).toEqual([agora, agora, null]);
    expect(avisos).toEqual(["github-commit:4444444: revert sem alvo válido na janela"]);
    expect(montarPainel({ ...janela, ...entrada }).metricas.reverts48h.valor).toBe(1);
  });

  it("não escolhe entre prefixos ambíguos nem antecipa revert futuro", () => {
    const { entrada, avisos } = montar({
      prs: [pr(1, inicio), { ...pr(2, meio), merge_commit_sha: sha(1).slice(1) + "2" }],
      cabeca: sha(4), commits: [limite, commit(3, agora, "This reverts commit 1111111"), commit(4, futuro, "Revert #1", [3])],
    });
    expect(avisos[0]).toContain("ambíguo");
    expect(entrada.merges.every((m) => m.revertAt === null)).toBe(true);
  });

  it("recusa datas impossíveis e merge sem SHA", () => {
    expect(() => montar({ prs: [pr(1, "2026-02-30T00:00:00Z")] })).toThrow();
    expect(() => montar({ prs: [{ ...pr(1, inicio), merge_commit_sha: null }] })).toThrow();
  });
});

describe("paradas", () => {
  it("preserva a borda, reaplicação, fechamento e espera em curso", () => {
    const timeline = [label("labeled", antes), label("unlabeled", inicio), label("labeled", meio),
      { event: "closed", created_at: agora }, label("labeled", futuro)];
    const { entrada } = montar({ itens: [{ ...item, timeline }, {
      ...item, number: 9, timeline: [label("labeled", antes), label("unlabeled", futuro)],
    }] });
    expect(entrada.paradas.map((p) => [p.inicio, p.fim])).toEqual([[antes, inicio], [antes, null], [meio, agora]]);
  });

  it("só retoma com comentário válido ou fechamento", () => {
    const comentarios = [comentario(1, inicio), { ...comentario(2, inicio), body: "estado: done" },
      comentario(3, meio, "status"), comentario(4, agora), comentario(5, futuro, "done")];
    const { entrada } = montar({ itens: [{ ...item, comentarios }] });
    expect(entrada.paradas).toEqual([
      { inicio, fim: meio, fonte: "github-comentario-blocker#7:1" },
      { inicio: agora, fim: null, fonte: "github-comentario-blocker#7:4" },
    ]);
    expect(montar({ itens: [{ ...item, comentarios, closed_at: agora }] }).entrada.paradas[1].fim).toBe(agora);
  });

  it("une sobreposição e adjacência só na mesma frente", () => {
    const timeline = [label("labeled", inicio), label("unlabeled", meio)];
    const comentarios = [comentario(1, meio), comentario(2, meio), comentario(3, agora, "done")];
    const { entrada } = montar({ itens: [{ ...item, timeline, comentarios }, { ...item, timeline, number: 8 }] });
    expect(entrada.paradas[0]).toEqual({ inicio, fim: agora,
      fonte: "github-label:precisa-de-voce#7 + github-comentario-blocker#7:1 + github-comentario-blocker#7:2" });
    const { metricas } = montarPainel({ ...janela, ...entrada });
    expect(metricas.numeroParadas.valor).toBe(2);
    expect(metricas.minutosParados.valor).toBe(96 * 60);
  });
});

it("descarta números de estimativas e exige medição completa", () => {
  const p = { nome: "x", formula: "a/b", numerador: 0, denominador: 2 };
  const estimativa = { nome: "x", estimativa: true };
  expect(sanitizarPercentuais([p, { ...p, formula: " " }, { ...p, estimativa: true }]))
    .toEqual([p, estimativa, estimativa]);
  expect(() => sanitizarPercentuais([{ nome: "x", formula: "a/b", denominador: 1 }])).toThrow(/numerador/);
  expect(() => sanitizarPercentuais([{ nome: " " }])).toThrow();
});

const cli = (args, env) => spawnSync(process.execPath, ["scripts/mami/coleta-painel.mjs", ...args], {
  encoding: "utf8", env,
});

it("recusa opção inválida sem escrever no stdout", () => {
  const r = cli(["--invalida"]);
  expect(r.status).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("--invalida");
}, 30_000);

it("CLI pagina offline, grava JSON e só publica Markdown após sucesso", () => {
  const dir = mkdtempSync(join(tmpdir(), "coleta-"));
  try {
    const arquivo = join(dir, "entrada.json");
    const env = { ...process.env, PATH: dir };
    writeFileSync(join(dir, "gh"), `#!${process.execPath}
const url = new URL(process.argv[3], "https://local/");
let dados = [];
if (url.pathname.endsWith("/commits")) {
  if (url.searchParams.has("since") || url.searchParams.has("until") || url.searchParams.get("sha") !== "dev") process.exit(1);
  const page = Number(url.searchParams.get("page"));
  if (page > 2) process.exit(1);
  dados = Array.from({ length: 100 }, (_, i) => ({ sha: (page * 100 + i).toString(16).padStart(40, "0") }));
  if (page === 1) {
    dados[0] = ${JSON.stringify(commit(4, futuro, "Revert #1", [2, 3]))};
    dados[1] = ${JSON.stringify(commit(3, agora, "Revert #404"))};
    dados[2] = ${JSON.stringify(commit(2, meio, "Revert #1"))};
    if (process.env.SEM_ALVO) dados[2].commit.message = "Revert #404";
  } else dados[0] = ${JSON.stringify(limite)};
}
if (url.pathname.endsWith("/pulls")) {
  if (url.searchParams.get("page") === "1") {
    dados = Array.from({length:100}, (_, i) => ({ number:i+10, merged_at:null, updated_at:"${meio}" }));
  } else {
    dados = [{ ...${JSON.stringify(pr(1, inicio))}, updated_at:"${inicio}" }];
  }
}
if (url.pathname.endsWith("/issues/events")) {
  dados = url.searchParams.get("page") === "1"
    ? Array.from({ length: 100 }, () => ({ event: "closed", created_at: "${agora}" }))
    : [
      { ...${JSON.stringify(label("unlabeled", meio))}, issue: { number: 7 } },
      { event: "labeled", created_at: "${inicio}", label: { name: "outra" } },
      { event: "labeled", created_at: "${antes}" },
    ];
}
if (url.pathname.endsWith("/issues/7/timeline")) {
  dados = ${JSON.stringify([label("labeled", antes), label("unlabeled", meio)])};
}
if (url.pathname === "/search/issues") {
  if (process.env.FALHA) process.exit(1);
  dados = { items: [], total_count: 0, incomplete_results: false };
}
console.log(JSON.stringify(dados));
`, { mode: 0o755 });
    const args = ["--agora", agora, "--janela-horas", "72", "--saida", arquivo, "--painel"];
    const aviso = cli(args, { ...env, SEM_ALVO: "1" });
    expect(aviso.status).toBe(2);
    expect(aviso.stdout).toBe("");
    expect(aviso.stderr).toContain("github-commit:2222222: revert sem alvo válido na janela");
    expect(aviso.stderr).toContain("--janela-horas");
    expect(existsSync(arquivo)).toBe(false);

    const r = cli(args, env);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("# Painel");
    const entrada = JSON.parse(readFileSync(arquivo, "utf8"));
    expect(entrada.merges).toMatchObject([{ pr: 1, revertAt: meio }]);
    expect(entrada.paradas).toEqual([
      { inicio: antes, fim: meio, fonte: "github-label:precisa-de-voce#7" },
    ]);
    const falha = cli(args.slice(0, 4), { ...env, FALHA: "1" });
    expect(falha.status).toBe(2);
    expect(falha.stdout).toBe("");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
