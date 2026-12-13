// Registro deterministico de eventos GitHub (MAMI #614).
// Nao le corpo/titulo de issue, comentario ou PR: so metadados allowlisted.
// Fail-closed: evento/acao/repositorio fora da allowlist => exit 1, nada registrado como valido.
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REPOSITORIO_ESPERADO = 'WelderBM/mix-webapp';

export const ACOES_PERMITIDAS = {
  issues: ['opened', 'edited', 'closed', 'reopened', 'labeled', 'unlabeled', 'assigned', 'unassigned'],
  issue_comment: ['created', 'edited', 'deleted'],
  pull_request: ['opened', 'synchronize', 'reopened', 'closed', 'ready_for_review', 'converted_to_draft', 'labeled', 'unlabeled'],
  pull_request_review: ['submitted', 'edited', 'dismissed'],
  check_run: ['completed'],
};

const LOGIN_OK = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?(\[bot\])?$/;
const SHA_OK = /^[0-9a-f]{40}$/i;
const NUMERO_OK = /^[1-9][0-9]*$/;

function texto(valor, max = 100) {
  return typeof valor === 'string' && valor.length > 0 && valor.length <= max ? valor : null;
}

export function validarEvento(env) {
  const erros = [];
  const evento = texto(env.MAMI_EVENTO, 40);
  const acao = texto(env.MAMI_ACAO, 40);
  const repositorio = texto(env.MAMI_REPOSITORIO, 100);
  const ator = texto(env.MAMI_ATOR, 50);
  const atorDisparo = texto(env.MAMI_ATOR_DISPARO, 50) || ator;

  if (!evento || !(evento in ACOES_PERMITIDAS)) erros.push('evento fora da allowlist');
  else if (!acao || !ACOES_PERMITIDAS[evento].includes(acao)) erros.push('acao fora da allowlist');
  if (repositorio !== REPOSITORIO_ESPERADO) erros.push('repositorio inesperado');
  if (!ator || !LOGIN_OK.test(ator)) erros.push('ator invalido');
  if (!atorDisparo || !LOGIN_OK.test(atorDisparo)) erros.push('ator de disparo invalido');

  // PR/review de fork nunca executa nem registra como confiavel.
  const repoCabeca = texto(env.MAMI_REPO_CABECA, 100);
  if ((evento === 'pull_request' || evento === 'pull_request_review') && repoCabeca !== REPOSITORIO_ESPERADO) {
    erros.push('cabeca fora do repositorio (fork bloqueado)');
  }

  const numeroBruto = texto(env.MAMI_NUMERO, 12);
  const numero = numeroBruto && NUMERO_OK.test(numeroBruto) ? Number(numeroBruto) : null;
  if (evento !== 'check_run' && numero === null) erros.push('numero invalido');

  const shaBruto = texto(env.MAMI_SHA, 40);
  const sha = shaBruto && SHA_OK.test(shaBruto) ? shaBruto.toLowerCase() : null;
  if ((evento === 'pull_request' || evento === 'check_run') && !sha) erros.push('sha invalido');

  const conclusao = texto(env.MAMI_CONCLUSAO, 30);
  if (evento === 'check_run' && !['success', 'failure', 'cancelled', 'skipped', 'timed_out', 'action_required', 'neutral', 'stale'].includes(conclusao || '')) {
    erros.push('conclusao de check invalida');
  }
  const nomeCheck = texto(env.MAMI_NOME_CHECK, 100);
  // Nome real do check_run e o nome do job (registrar), nao o do workflow.
  // Nomes reais incluem &, parenteses e barra: Run Tests & Build, Analyze (actions).
  if (evento === 'check_run' && (!nomeCheck || !/^[\x20-\x7E]+$/.test(nomeCheck) || nomeCheck === 'registrar' || nomeCheck.startsWith('mami/eventos'))) {
    erros.push('check invalido ou recursivo');
  }

  if (erros.length) return { ok: false, erros };

  const registro = {
    schema: 'mami-evento/1',
    evento,
    acao,
    repositorio,
    ator,
    ator_disparo: atorDisparo,
    numero,
    sha,
    conclusao: evento === 'check_run' ? conclusao : null,
    nome_check: evento === 'check_run' ? nomeCheck : null,
    run_id: texto(env.MAMI_RUN_ID, 20),
    registrado_em: new Date().toISOString(),
  };
  return { ok: true, registro };
}

export function main(env = process.env) {
  const resultado = validarEvento(env);
  if (!resultado.ok) {
    console.error(`mami/eventos BLOQUEADO (fail-closed): ${resultado.erros.join('; ')}`);
    process.exitCode = 1;
    return resultado;
  }
  const linha = JSON.stringify(resultado.registro);
  writeFileSync('mami-evento.json', `${linha}\n`, 'utf8');
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, `### mami/eventos\n\n\`\`\`json\n${linha}\n\`\`\`\n`, 'utf8');
  }
  console.log(`mami/eventos registrado: ${linha}`);
  return resultado;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
