import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  CADENCIA_PADRAO_HORAS,
  parsePadrao,
  validarPadrao,
  reconciliar,
  corrigirFilas,
  formatarRelatorio,
} from './padrao-operacional.mjs';

const FIXTURE_PADRAO_VALIDO = `# Padrão Operacional (Fixture)

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo

- [ ] Reler antes de despachar.

## Próximos passos

- [ ] Executar primeira reconciliação — dono: Russell — prazo: 2026-12-20
- [x] Consolidar rascunho inicial — dono: Welder — prazo: 2026-12-01
`;

function criarSnapshotBase(overrides = {}) {
  return {
    filas: {
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: 'abc123def' }],
    },
    issues: [{ number: 694, state: 'open' }],
    prs: [{ number: 700, state: 'open', headSha: 'ABC123DEF' }],
    agora: '2026-12-14T12:00:00Z',
    ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    cadenciaHoras: 6,
    ...overrides,
  };
}

describe('parsePadrao', () => {
  it('extrai reavaliação, cadência, releitura e passos com estado concluido', () => {
    const parsed = parsePadrao(FIXTURE_PADRAO_VALIDO);

    expect(CADENCIA_PADRAO_HORAS).toBe(6);
    expect(parsed.reavaliacao).toBe('2026-12-28');
    expect(parsed.cadenciaHoras).toBe(6);
    expect(parsed.temReleitura).toBe(true);
    expect(parsed.passos).toEqual([
      {
        texto: 'Executar primeira reconciliação',
        dono: 'Russell',
        prazo: '2026-12-20',
        concluido: false,
      },
      {
        texto: 'Consolidar rascunho inicial',
        dono: 'Welder',
        prazo: '2026-12-01',
        concluido: true,
      },
    ]);
  });

  it('retorna null para campos ausentes no documento', () => {
    const parsed = parsePadrao('# Vazio\n\n## Próximos passos\n- [ ] Passo solto\n');

    expect(parsed.reavaliacao).toBeNull();
    expect(parsed.cadenciaHoras).toBeNull();
    expect(parsed.temReleitura).toBe(false);
    expect(parsed.passos).toEqual([
      { texto: 'Passo solto', dono: null, prazo: null, concluido: false },
    ]);
  });
});

describe('validarPadrao', () => {
  it('valida ok no fixture válido mesmo com passo concluído vencido', () => {
    const resString = validarPadrao(FIXTURE_PADRAO_VALIDO, { hoje: '2026-12-14' });
    expect(resString).toEqual({ ok: true, problemas: [] });

    // Também aceita objeto já parseado e hoje como Date.
    const resObj = validarPadrao(parsePadrao(FIXTURE_PADRAO_VALIDO), {
      hoje: new Date('2026-12-14T15:30:00Z'),
    });
    expect(resObj).toEqual({ ok: true, problemas: [] });
  });

  it('reporta reavaliacao-ausente, reavaliacao-invalida (incl. 2026-02-30) e reavaliacao-vencida', () => {
    const base = parsePadrao(FIXTURE_PADRAO_VALIDO);

    const ausente = validarPadrao({ ...base, reavaliacao: null }, { hoje: '2026-12-14' });
    expect(ausente.ok).toBe(false);
    expect(ausente.problemas.map((p) => p.codigo)).toContain('reavaliacao-ausente');

    const invalidaFev = validarPadrao({ ...base, reavaliacao: '2026-02-30' }, { hoje: '2026-12-14' });
    expect(invalidaFev.ok).toBe(false);
    expect(invalidaFev.problemas.map((p) => p.codigo)).toContain('reavaliacao-invalida');

    const vencida = validarPadrao({ ...base, reavaliacao: '2026-12-13' }, { hoje: '2026-12-14' });
    expect(vencida.ok).toBe(false);
    expect(vencida.problemas.map((p) => p.codigo)).toContain('reavaliacao-vencida');
  });

  it('reporta cadencia-ausente, cadencia-invalida, releitura-ausente e passos-ausentes', () => {
    const base = parsePadrao(FIXTURE_PADRAO_VALIDO);

    const ausente = validarPadrao(
      { ...base, cadenciaHoras: null, temReleitura: false, passos: [] },
      { hoje: '2026-12-14' },
    );
    expect(ausente.ok).toBe(false);
    expect(ausente.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['cadencia-ausente', 'releitura-ausente', 'passos-ausentes']),
    );

    for (const valor of [0, 169, 2.5, Number.NaN]) {
      const invalida = validarPadrao({ ...base, cadenciaHoras: valor }, { hoje: '2026-12-14' });
      expect(invalida.ok).toBe(false);
      expect(invalida.problemas.map((p) => p.codigo)).toContain('cadencia-invalida');
    }
  });

  it('reporta todos os problemas de passos: sem dono, dono múltiplo, sem prazo, prazo inválido e vencido', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
Reler sempre.

## Próximos passos
- [ ] Sem dono — prazo: 2026-12-20
- [ ] Dono vírgula — dono: Russell, Welder — prazo: 2026-12-20
- [ ] Dono ponto e vírgula — dono: Russell; Welder — prazo: 2026-12-20
- [ ] Dono mais — dono: Russell + Welder — prazo: 2026-12-20
- [ ] Dono barra — dono: Russell / Welder — prazo: 2026-12-20
- [ ] Dono conjunção — dono: Russell e Welder — prazo: 2026-12-20
- [ ] Sem prazo — dono: Russell
- [ ] Prazo inexistente no calendário — dono: Russell — prazo: 2026-02-30
- [ ] Aberto vencido — dono: Russell — prazo: 2026-12-10
- [x] Concluído vencido não reprova — dono: Russell — prazo: 2026-12-01
`;

    const res = validarPadrao(md, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);

    expect(res.ok).toBe(false);
    expect(codigos).toContain('passo-sem-dono');
    expect(codigos.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(5);
    expect(codigos).toContain('passo-sem-prazo');
    expect(codigos).toContain('passo-prazo-invalido');
    expect(codigos.filter((c) => c === 'passo-vencido')).toHaveLength(1);
  });

  it('valida ok o documento real docs/fluxo/padrao-operacional.md em 2026-12-14', () => {
    const dirAtual = path.dirname(fileURLToPath(import.meta.url));
    const caminhoDoc = path.resolve(dirAtual, '../../docs/fluxo/padrao-operacional.md');
    const conteudo = readFileSync(caminhoDoc, 'utf8');

    const parsed = parsePadrao(conteudo);
    expect(parsed.reavaliacao).toBe('2026-12-28');
    expect(parsed.cadenciaHoras).toBe(6);
    expect(parsed.temReleitura).toBe(true);
    expect(parsed.passos).toHaveLength(4);

    const validacao = validarPadrao(conteudo, { hoje: '2026-12-14' });
    expect(validacao).toEqual({ ok: true, problemas: [] });
  });
});

describe('reconciliar', () => {
  it('retorna ok=true, devida=false e 0 erros para snapshot consistente', () => {
    const relatorio = reconciliar(criarSnapshotBase());

    expect(relatorio.ok).toBe(true);
    expect(relatorio.devida).toBe(false);
    expect(relatorio.cadenciaHoras).toBe(6);
    expect(relatorio.geradoEm).toBe('2026-12-14T12:00:00.000Z');
    expect(relatorio.divergencias).toEqual([]);
    expect(relatorio.resumo).toEqual({ total: 0, erros: 0, infos: 0, porCodigo: {} });
  });

  it('calcula devida pela cadência e diferencia primeira reconciliação de atraso', () => {
    const primeira = reconciliar(criarSnapshotBase({ ultimaReconciliacaoEm: null }));
    expect(primeira.devida).toBe(true);
    expect(primeira.ok).toBe(false);
    expect(primeira.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(primeira.divergencias[0].detalhe).toMatch(/Primeira reconciliação/i);

    const noLimite = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T15:00:00Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        cadenciaHoras: 6,
      }),
    );
    expect(noLimite.devida).toBe(true);
    expect(noLimite.ok).toBe(false);
    expect(noLimite.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(noLimite.divergencias[0].detalhe).toMatch(/vencida/i);

    const antesDoLimite = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T14:59:59Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        cadenciaHoras: 6,
      }),
    );
    expect(antesDoLimite.devida).toBe(false);
    expect(antesDoLimite.ok).toBe(true);
  });

  it('detecta cada código de divergência de filas, PRs e issues', () => {
    const snapshot = criarSnapshotBase({
      ultimaReconciliacaoEm: '2026-12-14T01:00:00Z',
      filas: {
        issues: [
          { ref: 10, estado: 'aguardando' }, // inexistente
          { ref: 11, estado: 'despachada' }, // fechada ativa
          { ref: 12, estado: 'aguardando' }, // duplicada (1)
          { ref: 12, estado: 'bloqueada' }, // duplicada (2)
          { ref: 13, estado: 'concluida' }, // concluída não conta como fora da fila
        ],
        merges: [
          { ref: 20, estado: 'aguardando', headSha: 'aaa111' }, // inexistente
          { ref: 21, estado: 'despachada', headSha: 'bbb222' }, // merged ativo
          { ref: 22, estado: 'aguardando', headSha: 'ccc333' }, // head divergente + duplicada (1)
          { ref: 22, estado: 'bloqueada', headSha: 'ddd444' }, // duplicada (2), sha igual ao PR
        ],
      },
      issues: [
        { number: 11, state: 'closed' },
        { number: 12, state: 'open' },
        { number: 13, state: 'open' },
        { number: 14, state: 'open' }, // aberta fora da fila
      ],
      prs: [
        { number: 21, state: 'merged', headSha: 'bbb222' },
        { number: 22, state: 'open', headSha: 'DDD444' },
        { number: 23, state: 'open', headSha: 'eee555' }, // aberto fora da fila
      ],
    });

    const relatorio = reconciliar(snapshot);
    const codigos = relatorio.divergencias.map((d) => d.codigo);

    expect(relatorio.ok).toBe(false);
    expect(codigos).toEqual(
      expect.arrayContaining([
        'reconciliacao-atrasada',
        'fila-issue-inexistente',
        'fila-issue-fechada-ativa',
        'fila-merge-inexistente',
        'fila-merge-fechado-ativo',
        'fila-merge-head-divergente',
        'fila-duplicada',
        'issue-aberta-fora-da-fila',
        'pr-aberto-fora-da-fila',
      ]),
    );
    expect(relatorio.resumo.porCodigo['fila-duplicada']).toBe(2);
    expect(relatorio.resumo.infos).toBe(2);
    expect(relatorio.resumo.erros).toBe(relatorio.resumo.total - 2);
  });

  it('não derruba ok quando há apenas divergências de severidade info', () => {
    const relatorio = reconciliar(
      criarSnapshotBase({
        issues: [
          { number: 694, state: 'open' },
          { number: 695, state: 'open' },
        ],
        prs: [
          { number: 700, state: 'open', headSha: 'abc123def' },
          { number: 701, state: 'open', headSha: 'fff999' },
        ],
      }),
    );

    expect(relatorio.ok).toBe(true);
    expect(relatorio.resumo.erros).toBe(0);
    expect(relatorio.resumo.infos).toBe(2);
    expect(relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'issue-aberta-fora-da-fila',
      'pr-aberto-fora-da-fila',
    ]);
  });

  it('lança Error em entrada malformada (fail-closed)', () => {
    const casosInvalidos = [
      null,
      criarSnapshotBase({ filas: null }),
      criarSnapshotBase({ issues: 'nao-array' }),
      criarSnapshotBase({ prs: {} }),
      criarSnapshotBase({
        filas: { issues: [{ ref: 0, estado: 'aguardando' }], merges: [] },
      }),
      criarSnapshotBase({
        filas: { issues: [{ ref: 1.5, estado: 'aguardando' }], merges: [] },
      }),
      criarSnapshotBase({
        filas: { issues: [{ ref: 1, estado: 'inexistente' }], merges: [] },
      }),
      criarSnapshotBase({ agora: '2026-02-30T12:00:00Z' }),
      criarSnapshotBase({ agora: 'invalido' }),
      criarSnapshotBase({ cadenciaHoras: 0 }),
      criarSnapshotBase({ cadenciaHoras: 200 }),
      criarSnapshotBase({ cadenciaHoras: 4.5 }),
    ];

    for (const caso of casosInvalidos) {
      expect(() => reconciliar(caso)).toThrow(Error);
    }
  });
});

describe('corrigirFilas', () => {
  it('remove fechadas, inexistentes e duplicatas mantendo head divergente sem mutar entrada', () => {
    const snapshot = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 10, estado: 'aguardando' }, // inexistente -> remover
          { ref: 11, estado: 'despachada' }, // fechada -> remover
          { ref: 12, estado: 'aguardando' }, // aberta -> manter
          { ref: 12, estado: 'bloqueada' }, // duplicata -> remover
          { ref: 13, estado: 'concluida' }, // concluida -> manter
        ],
        merges: [
          { ref: 20, estado: 'aguardando', headSha: 'aaa' }, // inexistente -> remover
          { ref: 21, estado: 'despachada', headSha: 'bbb' }, // merged -> remover
          { ref: 22, estado: 'aguardando', headSha: 'sha-antigo' }, // head divergente -> MANTER
          { ref: 22, estado: 'bloqueada', headSha: 'sha-novo' }, // duplicata -> remover
        ],
      },
      issues: [
        { number: 11, state: 'closed' },
        { number: 12, state: 'open' },
      ],
      prs: [
        { number: 21, state: 'merged', headSha: 'bbb' },
        { number: 22, state: 'open', headSha: 'sha-novo' },
      ],
    });

    const copiaAntes = structuredClone(snapshot);
    const resultado = corrigirFilas(snapshot);

    // Entrada original não pode ser mutada.
    expect(snapshot).toEqual(copiaAntes);

    expect(resultado.filas.issues).toEqual([
      { ref: 12, estado: 'aguardando' },
      { ref: 13, estado: 'concluida' },
    ]);
    expect(resultado.filas.merges).toEqual([
      { ref: 22, estado: 'aguardando', headSha: 'sha-antigo' },
    ]);

    expect(resultado.corrigidas).toEqual([
      {
        codigo: 'fila-issue-inexistente',
        fila: 'issues',
        ref: 10,
        acao: 'removido-item-inexistente',
      },
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 11,
        acao: 'removido-item-fechado',
      },
      {
        codigo: 'fila-duplicada',
        fila: 'issues',
        ref: 12,
        acao: 'removida-duplicata-ativa',
      },
      {
        codigo: 'fila-merge-inexistente',
        fila: 'merges',
        ref: 20,
        acao: 'removido-item-inexistente',
      },
      {
        codigo: 'fila-merge-fechado-ativo',
        fila: 'merges',
        ref: 21,
        acao: 'removido-item-fechado',
      },
      {
        codigo: 'fila-duplicada',
        fila: 'merges',
        ref: 22,
        acao: 'removida-duplicata-ativa',
      },
    ]);

    // Após corrigir, a única divergência de erro restante deve ser o head divergente.
    const pos = reconciliar({ ...snapshot, filas: resultado.filas });
    expect(pos.ok).toBe(false);
    expect(pos.divergencias.map((d) => d.codigo)).toEqual(['fila-merge-head-divergente']);
  });
});

describe('formatarRelatorio', () => {
  it('gera markdown legível com cabeçalho, contagens, código e correção', () => {
    const relatorio = reconciliar(
      criarSnapshotBase({
        filas: {
          issues: [],
          merges: [{ ref: 700, estado: 'aguardando', headSha: 'sha-antigo' }],
        },
        issues: [],
        prs: [{ number: 700, state: 'open', headSha: 'sha-novo' }],
      }),
    );

    const texto = formatarRelatorio(relatorio);

    expect(texto).toContain('2026-12-14T12:00:00.000Z');
    expect(texto).toContain('Cadência (horas): 6');
    expect(texto).toContain('Devida: não');
    expect(texto).toContain('OK: não');
    expect(texto).toContain('erros=1');
    expect(texto).toContain('fila-merge-head-divergente');
    expect(texto).toContain('#700');
    expect(texto).toContain('re-revisar no head atual');
  });
});
