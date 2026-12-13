// Gate determinístico mami/gate: fail-closed sem falso vermelho.
// Estados: liberado | pendente (neutro) | bloqueado (vermelho).
// Pendente: CI ainda rodando ou veredito ainda não postado — não é falha,
// é espera; o workflow reexecuta em issue_comment/workflow_run/check_run.
// Bloqueado: bloqueantes>0, veredito de outro SHA, CI falhou, arquivo restrito.
// Saída sempre "estado: detalhe" — o workflow extrai o estado antes dos
// dois-pontos; "liberado dev" sem dois-pontos virava failure no check (#633).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function avaliar(d) {
  const bloqueios = [], pendencias = [];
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
  if (d?.restrito) bloqueios.push("arquivo restrito: Welder");
  const estado = bloqueios.length ? "bloqueado" : pendencias.length ? "pendente" : "liberado";
  return { estado, bloqueios, pendencias };
}
export function formatarSaida(r) {
  const detalhe = r.bloqueios.length ? r.bloqueios.join("; ")
    : r.pendencias.length ? r.pendencias.join("; ") : "dev";
  return `${r.estado}: ${detalhe}`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
  let d; try { d = JSON.parse(raw); } catch { console.log("bloqueado: JSON inválido"); process.exit(1); }
  const r = avaliar(d);
  console.log(formatarSaida(r));
  process.exit(r.estado === "bloqueado" ? 1 : 0);
}
