import { describe, expect, it } from 'vitest';
import { validarEvento } from './eventos.mjs';

const base = {
  MAMI_EVENTO: 'issue_comment', MAMI_ACAO: 'created',
  MAMI_REPOSITORIO: 'WelderBM/mix-webapp', MAMI_ATOR: 'WelderBM',
  MAMI_ATOR_DISPARO: 'WelderBM', MAMI_NUMERO: '614', MAMI_RUN_ID: '123',
};

describe('mami/eventos validarEvento', () => {
  it('aceita comentario allowlisted sem corpo', () => {
    const r = validarEvento(base);
    expect(r.ok).toBe(true);
    expect(r.registro).toMatchObject({ evento: 'issue_comment', numero: 614, ator: 'WelderBM' });
    expect(JSON.stringify(r.registro)).not.toContain('body');
  });
  it('bloqueia repositorio inesperado e acao fora da allowlist', () => {
    expect(validarEvento({ ...base, MAMI_REPOSITORIO: 'outro/repo' }).ok).toBe(false);
    expect(validarEvento({ ...base, MAMI_ACAO: 'deleted-evil' }).ok).toBe(false);
  });
  it('bloqueia PR de fork e sha invalido', () => {
    const pr = { ...base, MAMI_EVENTO: 'pull_request', MAMI_ACAO: 'opened', MAMI_SHA: 'a'.repeat(40), MAMI_REPO_CABECA: 'fork/mix-webapp' };
    expect(validarEvento(pr).ok).toBe(false);
    expect(validarEvento({ ...pr, MAMI_REPO_CABECA: 'WelderBM/mix-webapp', MAMI_SHA: 'xyz' }).ok).toBe(false);
  });
  it('aceita check_run concluido e bloqueia recursao', () => {
    const check = { ...base, MAMI_EVENTO: 'check_run', MAMI_ACAO: 'completed', MAMI_NUMERO: '', MAMI_SHA: 'b'.repeat(40), MAMI_CONCLUSAO: 'success', MAMI_NOME_CHECK: 'Run Tests & Build' };
    expect(validarEvento(check).ok).toBe(true);
    expect(validarEvento({ ...check, MAMI_NOME_CHECK: 'registrar' }).ok).toBe(false);
    expect(validarEvento({ ...check, MAMI_NOME_CHECK: 'Analyze (javascript-typescript)' }).ok).toBe(true);
    expect(validarEvento({ ...check, MAMI_NOME_CHECK: 'mami/gate / gate' }).ok).toBe(true);
  });
});
