// Etapa de decisão da cadeia de revisão (sem IA): decide se um PR revisado
// pode entrar sozinho em `dev` e se precisa do dono do repositório.
//
// Merge automático só quando TUDO vale:
//   - revisor 2 publicou veredito com zero bloqueantes e zero importantes
//   - CI ("Run Tests & Build") verde
//   - base `dev` (produção/master é sempre manual)
//   - até MAX_CHANGED_LINES linhas alteradas (fora lockfile e testes)
//   - nenhum arquivo de alto risco
//   - tela sensível só com mudança visual pequena (#479): até
//     MAX_SENSITIVE_SCREEN_LINES linhas nela e o revisor declarando
//     `"soVisual": true` no veredito
//
// Uso no workflow: node scripts/ci/pr-gate.mjs <arquivo-de-entrada.json>
// (imprime JSON com a decisão). A lógica pura é `evaluateGate`, testada.

import { readFileSync } from "node:fs";

export const MAX_CHANGED_LINES = 150;
export const MAX_SENSITIVE_SCREEN_LINES = 10;

// Caminhos que exigem intervenção do dono e bloqueiam o merge.
const OWNER_RISK = [
  /^\.github\/workflows\//,
  /(^|\/)\.env($|\.)/i,
  /(^|[\/._-])(secrets?|credentials?|permissions?|service[-_]?account)([\/._-]|$)/i,
  /^(firestore|storage)\.rules$/,
  /^src\/lib\/env\.ts$/,
  /^src\/components\/admin\/(AdminAuthGate|AdminLogin|SystemPasswordGate|SuperAdminZone)\.tsx$/,
];

// Todo alto risco bloqueia o merge automático.
export const HIGH_RISK = [
  ...OWNER_RISK,
  /^firestore\.rules$/,
  /^storage\.rules$/,
  /^firebase\.json$/,
  /^package(-lock)?\.json$/,
  /^next\.config\./,
  /^\.github\//,
  /^\.claude\/(settings\.json|agents\/)/,
  /^scripts\/(ci|hooks)\//,
  /^src\/lib\/(ribbon-pricing|cart-pricing|firebase|env)\.ts$/,
  /^src\/store\/(cartStore|authStore)\.ts$/,
  // Controle de ACESSO do admin — não a tela do admin, que é área comum de
  // trabalho (decisão de 21/10: o login saiu de app/admin/page.tsx para o
  // AdminAuthGate justamente para a tela não travar o merge automático).
  /^src\/components\/admin\/(AdminAuthGate|AdminLogin|SystemPasswordGate|SuperAdminZone)\.tsx$/,
  /^src\/app\/api\//,
];

// Tela sensível (#479): o caminho sozinho não diz se a mudança é perigosa.
// Uma classe CSS no carrinho não pesa o mesmo que a conta do carrinho. Só
// entra sozinha com poucas linhas E o revisor confirmando que, nesses
// arquivos, mudou só className, estilo ou texto.
export const SENSITIVE_SCREENS = [
  /^src\/components\/features\/CartSidebar\.tsx$/,
];

const LOCKFILE = /(^|\/)package-lock\.json$/;
// Teste não vai para produção e é o que mais infla PR bom: fica fora da
// conta de tamanho (continua revisado normalmente).
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;

// Última linha do comentário do revisor 2:
//   <!-- veredito: {"bloqueantes":0,"importantes":1,"menores":2,"soVisual":false} -->
// `soVisual` é opcional; qualquer valor que não seja `true` conta como false.
// Vale a ÚLTIMA linha: o texto da revisão pode citar o formato
// (`<!-- veredito: {...} -->`) antes do veredito de verdade (PR #494).
export function parseVerdict(body) {
  const all = [...(body ?? "").matchAll(/<!--\s*veredito:\s*(\{[^}]*\})\s*-->/g)];
  const m = all.at(-1);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    if (!Number.isInteger(v.bloqueantes) || !Number.isInteger(v.importantes)) {
      return null;
    }
    return { ...v, soVisual: v.soVisual === true };
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   verdict: {bloqueantes:number, importantes:number, soVisual?:boolean} | null,
 *   base: string,
 *   ciConclusion: string | null,   // conclusão do check "Run Tests & Build"
 *   files: {path:string, additions:number, deletions:number}[],
 *   mergeFailed?: boolean,
 * }} input
 * @returns {{ autoMerge: boolean, review: "approve"|"request-changes"|"comment", reasons: string[], needsOwner: boolean, ownerReasons: string[] }}
 */
export function evaluateGate({ verdict, base, ciConclusion, files, mergeFailed = false }) {
  const reasons = [];
  const ownerReasons = [];
  if (base !== "dev") ownerReasons.push(`destino fora de dev: ${base}`);
  for (const { path } of files) {
    if (OWNER_RISK.some((re) => re.test(path))) ownerReasons.push(`arquivo restrito: ${path}`);
  }
  if (mergeFailed === true) {
    const reason = "o merge automático falhou (conflito ou permissão)";
    ownerReasons.push(reason);
    reasons.push(reason);
  }

  if (!verdict) {
    reasons.push("o revisor não publicou um veredito legível");
  } else {
    if (verdict.bloqueantes > 0) {
      reasons.push(`${verdict.bloqueantes} achado(s) 🔴 bloqueante(s)`);
    }
    if (verdict.importantes > 0) {
      reasons.push(`${verdict.importantes} achado(s) 🟡 importante(s)`);
    }
  }

  if (ciConclusion !== "success") {
    reasons.push(`CI não está verde (${ciConclusion ?? "sem resultado"})`);
  }

  if (base !== "dev") {
    reasons.push(`destino é \`${base}\` — só \`dev\` entra sozinho`);
  }

  const changed = files
    .filter((f) => !LOCKFILE.test(f.path) && !TEST_FILE.test(f.path))
    .reduce((n, f) => n + f.additions + f.deletions, 0);
  if (changed > MAX_CHANGED_LINES) {
    reasons.push(`${changed} linhas alteradas (limite ${MAX_CHANGED_LINES})`);
  }

  const risky = files
    .map((f) => f.path)
    .filter((p) => HIGH_RISK.some((re) => re.test(p)));
  if (risky.length > 0) {
    reasons.push(`arquivo(s) de alto risco: ${risky.map((p) => `\`${p}\``).join(", ")}`);
  }

  const screens = files.filter((f) => SENSITIVE_SCREENS.some((re) => re.test(f.path)));
  if (screens.length > 0) {
    const names = screens.map((f) => `\`${f.path}\``).join(", ");
    const lines = screens.reduce((n, f) => n + f.additions + f.deletions, 0);
    if (lines > MAX_SENSITIVE_SCREEN_LINES) {
      reasons.push(`tela sensível com ${lines} linhas alteradas (limite ${MAX_SENSITIVE_SCREEN_LINES}): ${names}`);
    } else if (verdict?.soVisual !== true) {
      reasons.push(`tela sensível sem o revisor confirmar mudança só visual (\`soVisual\`): ${names}`);
    }
  }

  const review =
    !verdict || verdict.bloqueantes > 0
      ? verdict
        ? "request-changes"
        : "comment"
      : verdict.importantes > 0
        ? "comment"
        : "approve";

  return {
    autoMerge: reasons.length === 0,
    review,
    reasons,
    needsOwner: ownerReasons.length > 0,
    ownerReasons,
  };
}

if (process.argv[1] && process.argv[1].endsWith("pr-gate.mjs") && process.argv[2]) {
  const input = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const result = evaluateGate({ ...input, verdict: parseVerdict(input.reviewBody) });
  process.stdout.write(JSON.stringify(result));
}
