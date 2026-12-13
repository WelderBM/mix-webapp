// Gate determinístico mami/gate: fail-closed.
// Lê JSON de stdin ou argv[2]: {sha, checks:{ci}, veredito:{bloqueantes,sha}, restrito}
import { readFileSync } from "node:fs";
const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
let d; try { d = JSON.parse(raw); } catch { console.log("BLOQUEADO: JSON inválido"); process.exit(1); }
const motivos = [];
if (!d.sha) motivos.push("sem SHA");
if (d.checks?.ci !== "success") motivos.push("CI não verde");
const v = d.veredito ?? {};
if (v.bloqueantes == null) motivos.push("sem veredito de revisão (fail-closed)");
else if (v.bloqueantes > 0) motivos.push(`${v.bloqueantes} bloqueantes`);
if (v.sha && d.sha && v.sha !== d.sha) motivos.push("veredito de outro SHA");
if (d.restrito) motivos.push("arquivo restrito: Welder");
console.log(motivos.length ? "BLOQUEADO: " + motivos.join("; ") : "LIBERADO dev");
process.exit(motivos.length ? 1 : 0);
