// Gate determinístico mami/gate: fail-closed.
// JSON: {sha, checks:{ci}, veredito:{bloqueantes,sha}, restrito}
// Veredito só vale com sha obrigatório igual ao head e bloqueantes inteiro >=0.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function avaliar(d) {
  const motivos = [];
  const shaOk = typeof d?.sha === "string" && /^[0-9a-f]{40}$/i.test(d.sha);
  if (!shaOk) motivos.push("sem SHA válido");
  if (d?.checks?.ci !== "success") motivos.push("CI não verde");
  const v = d?.veredito;
  if (!v || typeof v !== "object") motivos.push("sem veredito de revisão (fail-closed)");
  else {
    if (!Number.isInteger(v.bloqueantes) || v.bloqueantes < 0) motivos.push("veredito sem bloqueantes inteiro");
    else if (v.bloqueantes > 0) motivos.push(`${v.bloqueantes} bloqueantes`);
    if (typeof v.sha !== "string" || !/^[0-9a-f]{40}$/i.test(v.sha)) motivos.push("veredito sem sha obrigatório");
    else if (shaOk && v.sha.toLowerCase() !== d.sha.toLowerCase()) motivos.push("veredito de outro SHA");
  }
  if (d?.restrito) motivos.push("arquivo restrito: Welder");
  return motivos;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
  let d; try { d = JSON.parse(raw); } catch { console.log("BLOQUEADO: JSON inválido"); process.exit(1); }
  const m = avaliar(d);
  console.log(m.length ? "BLOQUEADO: " + m.join("; ") : "LIBERADO dev");
  process.exit(m.length ? 1 : 0);
}
