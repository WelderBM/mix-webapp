#!/usr/bin/env node
// Fila de prioridade das issues (regra em docs/fluxo/prioridade.md).
//
//   node scripts/prioridade.mjs                 → as duas filas
//   node scripts/prioridade.mjs --frente montador  → desempate a favor da frente atual
//
// Pontuação = 3·O + 2·S + A + D − E − R, lida das etiquetas da issue
// (o:1–5, s:1–3, a:1–3, destrava, e:p/m/g, risco). Desempate, em ordem:
// pontos → destrava → não conflita com PR aberto → mesma frente → menor
// esforço → número menor (nunca empata).

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ESFORCO = { p: 1, m: 2, g: 3 };
// Issues que não são trabalho (lembrete, resumo de vistoria, épico).
const FORA_DA_FILA = new Set(["lembrete", "vistoria-resumo", "epic"]);
const REFERENCIA_LOCAL = /(?<![\w./#-])#(\d+)\b/g;
const FECHAMENTO_LOCAL = /(?<![\w/])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[ \t]*:?[ \t]*#(\d+)\b/gi;

// Consome cada exemplo inteiro para ignorar comentários dentro de código e vice-versa.
const EXEMPLOS_NO_CORPO = new RegExp([
  /^[ \t]*(?<cerca>(?<marca>[`~])\k<marca>{2,})[^\r\n]*\r?\n[\s\S]*?(?:^[ \t]*\k<cerca>\k<marca>*[ \t]*(?=\r?$)|(?![\s\S]))/,
  /<!--[\s\S]*?(?:-->|(?![\s\S]))/,
  /(?<!`)(?<crases>`+)(?!`)[^\r\n]*?(?<!`)\k<crases>(?!`)/,
].map((expressao) => expressao.source).join("|"), "gm");

const val = (labels, prefix) => {
  const l = labels.find((x) => x.startsWith(prefix));
  return l ? l.slice(prefix.length) : null;
};

export function pontuar(labels) {
  const o = Number(val(labels, "o:"));
  const s = Number(val(labels, "s:"));
  const a = Number(val(labels, "a:"));
  const e = ESFORCO[val(labels, "e:")] ?? null;
  if (!o || !s || !a || !e) return null; // sem pontuação completa
  const d = labels.includes("destrava") ? 2 : 0;
  const r = labels.includes("risco") ? 1 : 0;
  return {
    pontos: 3 * o + 2 * s + a + d - e - r,
    o, s, a, e, destrava: d > 0, risco: r > 0,
    frente: val(labels, "frente:"),
    dono: labels.includes("precisa-de-voce") || !labels.includes("autonomo"),
  };
}

// issues: [{ number, title, labels: string[] }]
// Issues emAndamento ou com a etiqueta `reservada` (#483) saem da fila
// e fazem a frente delas contar como "conflita".
export function ordenar(issues, { frente = null, emAndamento = new Set() } = {}) {
  const frentesOcupadas = new Set();
  const pontuadas = [];
  const semPontos = [];
  for (const i of issues) {
    if (i.labels.some((l) => FORA_DA_FILA.has(l))) continue;
    if (emAndamento.has(i.number) || i.labels.includes("reservada")) {
      const frenteOcupada = val(i.labels, "frente:");
      if (frenteOcupada) frentesOcupadas.add(frenteOcupada);
      continue;
    }
    const p = pontuar(i.labels);
    if (!p) { semPontos.push(i); continue; }
    pontuadas.push({ ...i, ...p });
  }
  const cmp = (x, y) =>
    y.pontos - x.pontos ||
    Number(y.destrava) - Number(x.destrava) ||
    Number(frentesOcupadas.has(x.frente)) - Number(frentesOcupadas.has(y.frente)) ||
    Number(y.frente === frente && frente != null) - Number(x.frente === frente && frente != null) ||
    x.e - y.e ||
    x.number - y.number;
  pontuadas.sort(cmp);
  return {
    autonoma: pontuadas.filter((i) => !i.dono),
    dono: pontuadas.filter((i) => i.dono),
    semPontos,
  };
}

export function issuesEmAndamento(prs) {
  const emAndamento = new Set();
  for (const pr of prs) {
    // Uma referência local no título conta mesmo quando é só contextual.
    for (const [, numero] of pr.title.matchAll(REFERENCIA_LOCAL)) emAndamento.add(Number(numero));

    const corpo = (pr.body ?? "").replace(EXEMPLOS_NO_CORPO, "\n");
    for (const [, numero] of corpo.matchAll(FECHAMENTO_LOCAL)) emAndamento.add(Number(numero));
  }
  return emAndamento;
}

function linha(i) {
  const tags = [`O${i.o} S${i.s} A${i.a} E${i.e}`, i.destrava && "destrava", i.risco && "risco", i.frente]
    .filter(Boolean).join(" · ");
  return `${String(i.pontos).padStart(3)}  #${i.number}  ${i.title.slice(0, 70)}  (${tags})`;
}

function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf("--frente");
  const frente = fi >= 0 ? args[fi + 1] : null;
  // Só REST (`gh api`): o GraphQL que `gh issue list`/`gh pr list` usam é
  // recusado nas sessões do Claude Code na nuvem (30/11/2026).
  const api = (path) => {
    // O gh 2.46 não tem --slurp. Emitir um JSON por linha funciona em todas as páginas.
    const rows = execFileSync("gh", ["api", "--paginate", "--jq", ".[] | tojson", path], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    }).trim();
    return rows ? rows.split("\n").map((row) => JSON.parse(row)) : [];
  };
  const issues = api("repos/{owner}/{repo}/issues?state=open&per_page=100")
    // A API de issues também devolve PRs; eles ficam de fora.
    .filter((i) => !i.pull_request)
    .map((i) => ({ number: i.number, title: i.title, labels: i.labels.map((l) => l.name) }));
  const emAndamento = issuesEmAndamento(api("repos/{owner}/{repo}/pulls?state=open&per_page=100"));
  const { autonoma, dono, semPontos } = ordenar(issues, { frente, emAndamento });
  console.log(`Fila autônoma (eu pego sem perguntar)${frente ? ` — frente atual: ${frente}` : ""}`);
  autonoma.forEach((i) => console.log(linha(i)));
  console.log("\nFila do dono (decisão ou ação sua)");
  dono.forEach((i) => console.log(linha(i)));
  if (semPontos.length) {
    console.log("\nSem pontuação (pontuar na triagem):");
    semPontos.forEach((i) => console.log(`       #${i.number}  ${i.title.slice(0, 70)}`));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
