import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  CADENCIA_PADRAO_HORAS,
  FUSO_OPERACIONAL,
  parsePadrao,
  validarPadrao,
  resolverCadencia,
  reconciliar,
  corrigirFilas,
  reconciliarECorrigir,
  formatarRelatorio,
  executarCli,
} from './padrao-operacional.mjs';

const SHA_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const SHA_A_UPPER = SHA_A.toUpperCase();
const SHA_B = 'b2c3d4e5f60718293a4b5c6d7e8f90123456789a';
const SHA_C = 'c3d4e5f60718293a4b5c6d7e8f90123456789ab0';
const SHA_D = 'd4e5f60718293a4b5c6d7e8f90123456789ab012';
const SHA_D_UPPER = SHA_D.toUpperCase();
const SHA_E = 'e5f60718293a4b5c6d7e8f90123456789ab01234';
const SHA_F = 'f60718293a4b5c6d7e8f90123456789ab0123456';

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
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    },
    issues: [{ number: 694, state: 'open' }],
    prs: [{ number: 700, state: 'open', headSha: SHA_A_UPPER }],
    agora: '2026-12-14T12:00:00Z',
    ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    cadenciaHoras: 6,
    ...overrides,
  };
}

function criarIoMemoria(arquivosIniciais = {}, { agora } = {}) {
  const arquivos = new Map(Object.entries(arquivosIniciais));
  const saidas = [];
  const erros = [];

  return {
    arquivos,
    saidas,
    erros,
    io: {
      readFile: (caminho) => {
        if (!arquivos.has(caminho)) {
          const erro = new Error(`ENOENT: arquivo não encontrado: ${caminho}`);
          erro.code = 'ENOENT';
          throw erro;
        }
        return arquivos.get(caminho);
      },
      writeFile: (caminho, conteudo) => {
        arquivos.set(caminho, conteudo);
      },
      stdout: (texto) => {
        saidas.push(texto);
      },
      stderr: (texto) => {
        erros.push(texto);
      },
      agora,
    },
  };
}

describe('parsePadrao', () => {
  it('extrai reavaliação, cadência, releitura, passos e passosMalformados', () => {
    const parsed = parsePadrao(FIXTURE_PADRAO_VALIDO);

    expect(CADENCIA_PADRAO_HORAS).toBe(6);
    expect(FUSO_OPERACIONAL).toBe('America/Boa_Vista');
    expect(parsed.reavaliacao).toBe('2026-12-28');
    expect(parsed.cadenciaHoras).toBe(6);
    expect(parsed.temReleitura).toBe(true);
    expect(parsed.passosMalformados).toEqual([]);
    expect(parsed.passos).toEqual([
      {
        texto: 'Executar primeira reconciliação',
        dono: 'Russell',
        prazo: '2026-12-20',
        concluido: false,
        contagemDono: 1,
        contagemPrazo: 1,
      },
      {
        texto: 'Consolidar rascunho inicial',
        dono: 'Welder',
        prazo: '2026-12-01',
        concluido: true,
        contagemDono: 1,
        contagemPrazo: 1,
      },
    ]);
  });

  it('retorna null para campos ausentes no documento e captura linhas malformadas e campos repetidos', () => {
    const parsed = parsePadrao(
      `# Vazio

## Próximos passos
- [ ] Passo solto
* [ ] Despachar revisão — dono: Russell — prazo: 2026-12-20
+ [ ] Item com mais — dono: Russell — prazo: 2026-12-20
- Item sem checkbox — dono: Russell — prazo: 2026-12-20
- [ ] Passo repetido — dono: — dono: Russell — prazo: 2026-12-20 — prazo: 2026-12-25
`,
    );

    expect(parsed.reavaliacao).toBeNull();
    expect(parsed.cadenciaHoras).toBeNull();
    expect(parsed.temReleitura).toBe(false);
    expect(parsed.passosMalformados).toEqual([
      '* [ ] Despachar revisão — dono: Russell — prazo: 2026-12-20',
      '+ [ ] Item com mais — dono: Russell — prazo: 2026-12-20',
      '- Item sem checkbox — dono: Russell — prazo: 2026-12-20',
    ]);
    expect(parsed.passos).toEqual([
      {
        texto: 'Passo solto',
        dono: null,
        prazo: null,
        concluido: false,
        contagemDono: 0,
        contagemPrazo: 0,
      },
      {
        texto: 'Passo repetido',
        dono: 'Russell',
        prazo: '2026-12-25',
        concluido: false,
        contagemDono: 2,
        contagemPrazo: 2,
      },
    ]);
  });
});

describe('validarPadrao', () => {
  it('valida ok no fixture válido mesmo com passo concluído vencido e aceita extremos de cadência 1h e 168h', () => {
    const resString = validarPadrao(FIXTURE_PADRAO_VALIDO, { hoje: '2026-12-14' });
    expect(resString).toEqual({ ok: true, problemas: [] });

    const base = parsePadrao(FIXTURE_PADRAO_VALIDO);
    const resObj = validarPadrao(base, {
      hoje: new Date('2026-12-14T15:30:00Z'),
    });
    expect(resObj).toEqual({ ok: true, problemas: [] });

    expect(validarPadrao({ ...base, cadenciaHoras: 1 }, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
    expect(validarPadrao({ ...base, cadenciaHoras: 168 }, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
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

  it('reporta todos os problemas de passos: malformado, campo repetido, sem dono, dono múltiplo, sem prazo, prazo inválido e vencido', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
Reler sempre.

## Próximos passos
* [ ] Despachar revisão
- [ ] Dois donos mesmo com último válido — dono: — dono: Russell — prazo: 2026-12-20
- [ ] Dois prazos — dono: Russell — prazo: 2026-12-20 — prazo: 2026-12-21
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
    expect(codigos).toContain('passo-malformado');
    expect(codigos.filter((c) => c === 'passo-campo-repetido')).toHaveLength(2);
    expect(codigos).toContain('passo-sem-dono');
    expect(codigos.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(5);
    expect(codigos).toContain('passo-sem-prazo');
    expect(codigos).toContain('passo-prazo-invalido');
    expect(codigos.filter((c) => c === 'passo-vencido')).toHaveLength(1);
  });

  it('compara vencimentos no fuso operacional America/Boa_Vista (UTC-4) e rejeita timestamp sem offset', () => {
    const mdPrazo15 = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler.

## Próximos passos
- [ ] Entregar etapa — dono: Russell — prazo: 2026-12-15
`;

    // 2026-12-16T01:00:00Z corresponde a 2026-12-15T21:00:00-04:00 em Boa Vista -> ainda não vencido.
    expect(
      validarPadrao(mdPrazo15, { hoje: new Date('2026-12-16T01:00:00Z') }),
    ).toEqual({ ok: true, problemas: [] });
    expect(
      validarPadrao(mdPrazo15, { hoje: '2026-12-16T01:00:00Z' }),
    ).toEqual({ ok: true, problemas: [] });
    expect(
      validarPadrao(mdPrazo15, { hoje: '2026-12-15T21:00:00-04:00' }),
    ).toEqual({ ok: true, problemas: [] });

    // 2026-12-16T04:00:00Z corresponde a 2026-12-16T00:00:00-04:00 -> vencido.
    const aposMeiaNoiteBv = validarPadrao(mdPrazo15, {
      hoje: new Date('2026-12-16T04:00:00Z'),
    });
    expect(aposMeiaNoiteBv.ok).toBe(false);
    expect(aposMeiaNoiteBv.problemas.map((p) => p.codigo)).toContain('passo-vencido');

    // Timestamp com hora sem offset explícito é inválido.
    expect(() => validarPadrao(mdPrazo15, { hoje: '2026-12-16T01:00:00' })).toThrow(Error);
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
    expect(parsed.passosMalformados).toEqual([]);

    const validacao = validarPadrao(conteudo, { hoje: '2026-12-14' });
    expect(validacao).toEqual({ ok: true, problemas: [] });
  });
});

describe('resolverCadencia', () => {
  it('usa cadência documental quando snapshot não informa cadenciaHoras e preserva cadência explícita do snapshot', () => {
    const doc2h = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 2',
    );
    const snapshotSemCadencia = criarSnapshotBase({
      agora: '2026-12-14T12:00:00Z',
      ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    });
    delete snapshotSemCadencia.cadenciaHoras;

    expect(resolverCadencia(snapshotSemCadencia, doc2h)).toBe(2);
    expect(resolverCadencia(criarSnapshotBase({ cadenciaHoras: 12 }), doc2h)).toBe(12);
    expect(resolverCadencia(snapshotSemCadencia, undefined)).toBe(CADENCIA_PADRAO_HORAS);

    const relatorio = reconciliar(snapshotSemCadencia, { padrao: doc2h });
    expect(relatorio.cadenciaHoras).toBe(2);
    expect(relatorio.devida).toBe(true);
    expect(relatorio.ok).toBe(false);
    expect(relatorio.divergencias[0].codigo).toBe('reconciliacao-atrasada');
  });

  it('lança Error para cadência inválida no documento quando snapshot omite cadenciaHoras', () => {
    const docInvalido = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 0',
    );
    expect(() => resolverCadencia({}, docInvalido)).toThrow(Error);
  });
});

describe('reconciliar', () => {
  it('retorna ok=true, devida=false e 0 erros para snapshot consistente e aceita extremos 1h, 168h e offset -04:00', () => {
    const relatorio = reconciliar(criarSnapshotBase());

    expect(relatorio.ok).toBe(true);
    expect(relatorio.devida).toBe(false);
    expect(relatorio.cadenciaHoras).toBe(6);
    expect(relatorio.geradoEm).toBe('2026-12-14T12:00:00.000Z');
    expect(relatorio.divergencias).toEqual([]);
    expect(relatorio.resumo).toEqual({ total: 0, erros: 0, infos: 0, porCodigo: {} });

    const comOffset = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T08:00:00-04:00',
        ultimaReconciliacaoEm: '2026-12-14T07:30:00-04:00',
        cadenciaHoras: 1,
      }),
    );
    expect(comOffset.ok).toBe(true);
    expect(comOffset.devida).toBe(false);
    expect(comOffset.geradoEm).toBe('2026-12-14T12:00:00.000Z');

    const cadenciaMax = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-20T12:00:00Z',
        ultimaReconciliacaoEm: '2026-12-14T12:00:00Z',
        cadenciaHoras: 168,
      }),
    );
    expect(cadenciaMax.ok).toBe(true);
    expect(cadenciaMax.devida).toBe(false);
  });

  it('calcula devida pela cadência, diferencia primeira/inválida/futura e trata limite exato sem erro', () => {
    const primeira = reconciliar(criarSnapshotBase({ ultimaReconciliacaoEm: null }));
    expect(primeira.devida).toBe(true);
    expect(primeira.ok).toBe(false);
    expect(primeira.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(primeira.divergencias[0].detalhe).toMatch(/Primeira reconciliação/i);

    const ultimaInvalida = reconciliar(
      criarSnapshotBase({ ultimaReconciliacaoEm: '2026-12-14T09:00:00' }),
    );
    expect(ultimaInvalida.devida).toBe(true);
    expect(ultimaInvalida.ok).toBe(false);
    expect(ultimaInvalida.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(ultimaInvalida.divergencias[0].detalhe).toMatch(/inválido/i);

    const ultimaFutura = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T12:00:00Z',
        ultimaReconciliacaoEm: '2026-12-20T09:00:00Z',
      }),
    );
    expect(ultimaFutura.devida).toBe(true);
    expect(ultimaFutura.ok).toBe(false);
    expect(ultimaFutura.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(ultimaFutura.divergencias[0].detalhe).toMatch(/Registro futuro impossível/i);

    // No limite exato: devida=true, mas sem erro reconciliacao-atrasada.
    const noLimite = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T15:00:00Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        cadenciaHoras: 6,
      }),
    );
    expect(noLimite.devida).toBe(true);
    expect(noLimite.ok).toBe(true);
    expect(noLimite.divergencias).toEqual([]);

    // Estritamente após o limite: devida=true e erro reconciliacao-atrasada.
    const aposLimite = reconciliar(
      criarSnapshotBase({
        agora: '2026-12-14T15:00:01Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        cadenciaHoras: 6,
      }),
    );
    expect(aposLimite.devida).toBe(true);
    expect(aposLimite.ok).toBe(false);
    expect(aposLimite.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(aposLimite.divergencias[0].detalhe).toMatch(/vencida/i);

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

  it('detecta cada código de divergência de filas, PRs, issues e reaberturas (fila-concluida-reaberta)', () => {
    const snapshot = criarSnapshotBase({
      ultimaReconciliacaoEm: '2026-12-14T01:00:00Z',
      filas: {
        issues: [
          { ref: 10, estado: 'aguardando' }, // inexistente
          { ref: 11, estado: 'despachada' }, // fechada ativa
          { ref: 12, estado: 'aguardando' }, // duplicada (1)
          { ref: 12, estado: 'bloqueada' }, // duplicada (2)
          { ref: 13, estado: 'concluida' }, // issue aberta apenas como concluida -> fila-concluida-reaberta
        ],
        merges: [
          { ref: 20, estado: 'aguardando', headSha: SHA_A }, // inexistente
          { ref: 21, estado: 'despachada', headSha: SHA_B }, // merged ativo
          { ref: 22, estado: 'aguardando', headSha: SHA_C }, // head divergente + duplicada (1)
          { ref: 22, estado: 'bloqueada', headSha: SHA_D }, // duplicada (2), sha igual ao PR
          { ref: 24, estado: 'concluida', headSha: SHA_F }, // PR aberto apenas como concluida -> fila-concluida-reaberta
        ],
      },
      issues: [
        { number: 11, state: 'closed' },
        { number: 12, state: 'open' },
        { number: 13, state: 'open' },
        { number: 14, state: 'open' }, // aberta fora da fila
      ],
      prs: [
        { number: 21, state: 'merged', headSha: SHA_B },
        { number: 22, state: 'open', headSha: SHA_D_UPPER },
        { number: 23, state: 'open', headSha: SHA_E }, // aberto fora da fila
        { number: 24, state: 'open', headSha: SHA_F }, // reaberto invisível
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
        'fila-concluida-reaberta',
        'issue-aberta-fora-da-fila',
        'pr-aberto-fora-da-fila',
      ]),
    );
    expect(relatorio.resumo.porCodigo['fila-duplicada']).toBe(2);
    expect(relatorio.resumo.porCodigo['fila-concluida-reaberta']).toBe(2);
    expect(relatorio.resumo.infos).toBe(2);
    expect(relatorio.resumo.erros).toBe(relatorio.resumo.total - 2);
  });

  it('bloqueia headSha ausente, vazio ou malformado em qualquer lado (fila ou PR), inclusive valores iguais malformados', () => {
    const filaSemHead = reconciliar(
      criarSnapshotBase({
        filas: { issues: [], merges: [{ ref: 700, estado: 'aguardando', headSha: '' }] },
        issues: [],
        prs: [{ number: 700, state: 'open', headSha: SHA_A }],
      }),
    );
    expect(filaSemHead.ok).toBe(false);
    expect(filaSemHead.divergencias.map((d) => d.codigo)).toEqual(['fila-merge-head-invalido']);

    const prSemHead = reconciliar(
      criarSnapshotBase({
        filas: { issues: [], merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }] },
        issues: [],
        prs: [{ number: 700, state: 'open', headSha: null }],
      }),
    );
    expect(prSemHead.ok).toBe(false);
    expect(prSemHead.divergencias.map((d) => d.codigo)).toEqual(['fila-merge-head-invalido']);

    const ambosMalformadosIguais = reconciliar(
      criarSnapshotBase({
        filas: { issues: [], merges: [{ ref: 700, estado: 'aguardando', headSha: 'invalido' }] },
        issues: [],
        prs: [{ number: 700, state: 'open', headSha: 'invalido' }],
      }),
    );
    expect(ambosMalformadosIguais.ok).toBe(false);
    expect(ambosMalformadosIguais.divergencias.map((d) => d.codigo)).toEqual([
      'fila-merge-head-invalido',
    ]);
  });

  it('não derruba ok quando há apenas divergências de severidade info', () => {
    const relatorio = reconciliar(
      criarSnapshotBase({
        issues: [
          { number: 694, state: 'open' },
          { number: 695, state: 'open' },
        ],
        prs: [
          { number: 700, state: 'open', headSha: SHA_A },
          { number: 701, state: 'open', headSha: SHA_F },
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

  it('lança Error em entrada malformada, timestamp sem offset e snapshot contraditório com number duplicado', () => {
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
      criarSnapshotBase({ agora: '2026-12-14T12:00:00' }), // sem offset
      criarSnapshotBase({ agora: 'invalido' }),
      criarSnapshotBase({ cadenciaHoras: 0 }),
      criarSnapshotBase({ cadenciaHoras: 200 }),
      criarSnapshotBase({ cadenciaHoras: 4.5 }),
    ];

    for (const caso of casosInvalidos) {
      expect(() => reconciliar(caso)).toThrow(Error);
    }

    const issueOpenDepoisClosed = criarSnapshotBase({
      issues: [
        { number: 694, state: 'open' },
        { number: 694, state: 'closed' },
      ],
    });
    const issueClosedDepoisOpen = criarSnapshotBase({
      issues: [
        { number: 694, state: 'closed' },
        { number: 694, state: 'open' },
      ],
    });
    const issueDuplicadaMesmoEstado = criarSnapshotBase({
      issues: [
        { number: 694, state: 'open' },
        { number: 694, state: 'open' },
      ],
    });
    const prHeadsConflitantes = criarSnapshotBase({
      prs: [
        { number: 700, state: 'open', headSha: SHA_A },
        { number: 700, state: 'open', headSha: SHA_B },
      ],
    });

    for (const contraditorio of [
      issueOpenDepoisClosed,
      issueClosedDepoisOpen,
      issueDuplicadaMesmoEstado,
      prHeadsConflitantes,
    ]) {
      expect(() => reconciliar(contraditorio)).toThrow(Error);
      expect(() => corrigirFilas(contraditorio)).toThrow(Error);
    }
  });
});

describe('corrigirFilas', () => {
  it('remove fechadas, inexistentes e duplicatas seguras, mas preserva duplicatas de merge com head conflitante nas duas ordens sem mutar entrada', () => {
    const montarSnapshot = (merges22) =>
      criarSnapshotBase({
        filas: {
          issues: [
            { ref: 10, estado: 'aguardando' }, // inexistente -> remover
            { ref: 11, estado: 'despachada' }, // fechada -> remover
            { ref: 12, estado: 'aguardando' }, // aberta -> manter
            { ref: 12, estado: 'bloqueada' }, // duplicata -> remover
            { ref: 13, estado: 'concluida' }, // concluida -> manter
          ],
          merges: [
            { ref: 20, estado: 'aguardando', headSha: SHA_A }, // inexistente -> remover
            { ref: 21, estado: 'despachada', headSha: SHA_B }, // merged -> remover
            ...merges22,
            { ref: 25, estado: 'aguardando', headSha: SHA_E }, // duplicata segura (1) -> manter
            { ref: 25, estado: 'bloqueada', headSha: SHA_E.toUpperCase() }, // duplicata segura (2) -> remover
          ],
        },
        issues: [
          { number: 11, state: 'closed' },
          { number: 12, state: 'open' },
        ],
        prs: [
          { number: 21, state: 'merged', headSha: SHA_B },
          { number: 22, state: 'open', headSha: SHA_D },
          { number: 25, state: 'open', headSha: SHA_E },
        ],
      });

    const ordemAntigoDepoisNovo = [
      { ref: 22, estado: 'aguardando', headSha: SHA_C },
      { ref: 22, estado: 'bloqueada', headSha: SHA_D },
    ];
    const ordemNovoDepoisAntigo = [
      { ref: 22, estado: 'bloqueada', headSha: SHA_D },
      { ref: 22, estado: 'aguardando', headSha: SHA_C },
    ];

    for (const merges22 of [ordemAntigoDepoisNovo, ordemNovoDepoisAntigo]) {
      const snapshot = montarSnapshot(merges22);
      const copiaAntes = structuredClone(snapshot);
      const resultado = corrigirFilas(snapshot);

      // Entrada original não pode ser mutada.
      expect(snapshot).toEqual(copiaAntes);

      expect(resultado.filas.issues).toEqual([
        { ref: 12, estado: 'aguardando' },
        { ref: 13, estado: 'concluida' },
      ]);
      // Ambas as ocorrências do #22 são preservadas para triagem manual; #25 é deduplicado.
      expect(resultado.filas.merges).toEqual([
        ...merges22,
        { ref: 25, estado: 'aguardando', headSha: SHA_E },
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
          ref: 25,
          acao: 'removida-duplicata-ativa',
        },
      ]);

      // Após corrigir, head divergente e duplicata conflitante do #22 permanecem como erro.
      const pos = reconciliar({ ...snapshot, filas: resultado.filas });
      expect(pos.ok).toBe(false);
      expect(pos.divergencias.map((d) => d.codigo)).toEqual([
        'fila-merge-head-divergente',
        'fila-duplicada',
      ]);
    }
  });
});

describe('reconciliarECorrigir', () => {
  it('aplica correção automática para issue fechada ativa preservando entrada e separando pendências manuais', () => {
    const snapshot = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 694, estado: 'despachada' },
          { ref: 695, estado: 'aguardando' }, // fechada ativa -> corrigida automaticamente
        ],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }], // divergente -> pendência manual
      },
      issues: [
        { number: 694, state: 'open' },
        { number: 695, state: 'closed' },
      ],
      prs: [{ number: 700, state: 'open', headSha: SHA_D }],
    });

    const copiaAntes = structuredClone(snapshot);
    const resultado = reconciliarECorrigir(snapshot);

    expect(snapshot).toEqual(copiaAntes);
    expect(resultado.relatorio.ok).toBe(false);
    expect(resultado.relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'fila-issue-fechada-ativa',
      'fila-merge-head-divergente',
    ]);
    expect(resultado.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
      },
    ]);
    expect(resultado.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
    expect(resultado.filasResultantes.merges).toEqual([
      { ref: 700, estado: 'aguardando', headSha: SHA_C },
    ]);
    expect(resultado.pendencias.map((p) => p.codigo)).toEqual(['fila-merge-head-divergente']);
  });
});

describe('formatarRelatorio', () => {
  it('gera markdown legível com cabeçalho, contagens, código e correção', () => {
    const relatorio = reconciliar(
      criarSnapshotBase({
        filas: {
          issues: [],
          merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
        },
        issues: [],
        prs: [{ number: 700, state: 'open', headSha: SHA_D }],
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

  it('distingue divergências detectadas, correções realizadas e pendências manuais no markdown combinado', () => {
    const resultado = reconciliarECorrigir(
      criarSnapshotBase({
        filas: {
          issues: [{ ref: 11, estado: 'despachada' }],
          merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
        },
        issues: [{ number: 11, state: 'closed' }],
        prs: [{ number: 700, state: 'open', headSha: SHA_D }],
      }),
    );

    const texto = formatarRelatorio(resultado);

    expect(texto).toContain('## Divergências detectadas');
    expect(texto).toContain('## Correções realizadas');
    expect(texto).toContain('[CORRIGIDA] `fila-issue-fechada-ativa`');
    expect(texto).toContain('## Pendências manuais');
    expect(texto).toContain('[PENDENTE] `fila-merge-head-divergente`');
  });
});

describe('executarCli', () => {
  it('executa validar ok (0), validar com erro (1) e comando desconhecido (2) sem process.exit', () => {
    const memOk = criarIoMemoria(
      { 'padrao.md': FIXTURE_PADRAO_VALIDO },
      { agora: '2026-12-14' },
    );
    expect(executarCli(['validar', 'padrao.md'], memOk.io)).toBe(0);
    expect(JSON.parse(memOk.saidas.join('\n'))).toEqual({ ok: true, problemas: [] });

    const memErro = criarIoMemoria(
      { 'invalido.md': '# Sem campos\n' },
      { agora: '2026-12-14' },
    );
    expect(executarCli(['validar', 'invalido.md'], memErro.io)).toBe(1);
    expect(JSON.parse(memErro.saidas.join('\n')).ok).toBe(false);

    const memDesconhecido = criarIoMemoria();
    expect(executarCli(['desconhecido'], memDesconhecido.io)).toBe(2);
    expect(memDesconhecido.erros.join('\n')).toMatch(/Comando desconhecido/i);

    const memSemSnapshot = criarIoMemoria();
    expect(executarCli(['reconciliar'], memSemSnapshot.io)).toBe(2);
  });

  it('executa reconciliar com correções automáticas, incluindo corrigidas e filasResultantes no JSON e seções no markdown', () => {
    const snap = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 694, estado: 'despachada' },
          { ref: 695, estado: 'aguardando' },
        ],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
      },
      issues: [
        { number: 694, state: 'open' },
        { number: 695, state: 'closed' },
      ],
      prs: [{ number: 700, state: 'open', headSha: SHA_A }],
    });

    const mem = criarIoMemoria({ 'snap.json': JSON.stringify(snap) });
    const exitCode = executarCli(['reconciliar', 'snap.json'], mem.io);

    expect(exitCode).toBe(0);
    const [markdown, , jsonTexto] = mem.saidas;
    expect(markdown).toContain('## Divergências detectadas');
    expect(markdown).toContain('## Correções realizadas');
    expect(markdown).toContain('## Pendências manuais');
    expect(markdown).toContain('Nenhuma pendência manual.');

    const payload = JSON.parse(jsonTexto);
    expect(payload.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
      },
    ]);
    expect(payload.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
    expect(payload.pendencias).toEqual([]);
  });

  it('aplica cadência documental via --padrao e prevalência de cadência explícita do snapshot', () => {
    const doc2h = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 2',
    );
    const snapSemCadencia = criarSnapshotBase({
      agora: '2026-12-14T12:00:00Z',
      ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    });
    delete snapSemCadencia.cadenciaHoras;

    const memDoc = criarIoMemoria({
      'snap.json': JSON.stringify(snapSemCadencia),
      'custom-padrao.md': doc2h,
    });
    const codeDoc = executarCli(
      ['reconciliar', 'snap.json', '--padrao', 'custom-padrao.md'],
      memDoc.io,
    );
    expect(codeDoc).toBe(1);
    const payloadDoc = JSON.parse(memDoc.saidas[2]);
    expect(payloadDoc.cadenciaHoras).toBe(2);
    expect(payloadDoc.devida).toBe(true);
    expect(payloadDoc.pendencias[0].codigo).toBe('reconciliacao-atrasada');

    const memSnapshotPrevalece = criarIoMemoria({
      'snap.json': JSON.stringify(criarSnapshotBase({ cadenciaHoras: 6 })),
      'custom-padrao.md': doc2h,
    });
    const codeSnap = executarCli(
      ['reconciliar', 'snap.json', '--padrao', 'custom-padrao.md'],
      memSnapshotPrevalece.io,
    );
    expect(codeSnap).toBe(0);
    const payloadSnap = JSON.parse(memSnapshotPrevalece.saidas[2]);
    expect(payloadSnap.cadenciaHoras).toBe(6);
    expect(payloadSnap.devida).toBe(false);
  });

  it('lê e grava arquivo de estado local com --estado entre execuções consecutivas', () => {
    const doc2h = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 2',
    );
    const snap1 = criarSnapshotBase({ agora: '2026-12-14T09:00:00Z' });
    delete snap1.cadenciaHoras;
    delete snap1.ultimaReconciliacaoEm;

    const mem = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': doc2h,
      'snap1.json': JSON.stringify(snap1),
    });

    // 1ª execução: estado ainda não existe -> primeira reconciliação (devida=true, exitCode=1), mas grava estado.
    const code1 = executarCli(['reconciliar', 'snap1.json', '--estado', 'estado.json'], mem.io);
    expect(code1).toBe(1);
    expect(mem.arquivos.has('estado.json')).toBe(true);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z',
    });

    // 2ª execução 1h30 depois (< 2h): lê estado gravado -> devida=false, exitCode=0, atualiza estado.
    const snap2 = criarSnapshotBase({ agora: '2026-12-14T10:30:00Z' });
    delete snap2.cadenciaHoras;
    delete snap2.ultimaReconciliacaoEm;
    mem.arquivos.set('snap2.json', JSON.stringify(snap2));
    mem.saidas.length = 0;

    const code2 = executarCli(['reconciliar', 'snap2.json', '--estado', 'estado.json'], mem.io);
    expect(code2).toBe(0);
    const payload2 = JSON.parse(mem.saidas[2]);
    expect(payload2.cadenciaHoras).toBe(2);
    expect(payload2.devida).toBe(false);
    expect(payload2.ok).toBe(true);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T10:30:00.000Z',
    });
  });
});
