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
  filtrarPendenciasBloqueantes,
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

function criarIoMemoria(arquivosIniciais = {}, { agora, symlinks = {} } = {}) {
  const arquivos = new Map(Object.entries(arquivosIniciais));
  const mapaSymlinks = new Map(Object.entries(symlinks));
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
      realpath: (caminho) => {
        const resolvido = path.resolve(caminho);
        if (mapaSymlinks.has(caminho)) {
          return path.resolve(mapaSymlinks.get(caminho));
        }
        if (mapaSymlinks.has(resolvido)) {
          return path.resolve(mapaSymlinks.get(resolvido));
        }
        if (arquivos.has(caminho)) {
          return resolvido;
        }
        for (const chave of arquivos.keys()) {
          if (path.resolve(chave) === resolvido) {
            return resolvido;
          }
        }
        const erro = new Error(`ENOENT: caminho não encontrado: ${caminho}`);
        erro.code = 'ENOENT';
        throw erro;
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

  it('retorna null para campos ausentes no documento e captura linhas malformadas (incl. lista numerada) e campos repetidos', () => {
    const parsed = parsePadrao(
      `# Vazio

## Próximos passos
- [ ] Passo solto
* [ ] Despachar revisão — dono: Russell — prazo: 2026-12-20
+ [ ] Item com mais — dono: Russell — prazo: 2026-12-20
- Item sem checkbox — dono: Russell — prazo: 2026-12-20
1. Passo numerado ponto — dono: Russell — prazo: 2026-12-20
1) Passo numerado parêntese — dono: Russell — prazo: 2026-12-20
- [ ] Passo repetido — dono: — dono: Russell — prazo: 2026-12-20 — prazo: 2026-12-25
- [ ] — dono: Russell — prazo: 2026-12-20
`,
    );

    expect(parsed.reavaliacao).toBeNull();
    expect(parsed.cadenciaHoras).toBeNull();
    expect(parsed.temReleitura).toBe(false);
    expect(parsed.passosMalformados).toEqual([
      '* [ ] Despachar revisão — dono: Russell — prazo: 2026-12-20',
      '+ [ ] Item com mais — dono: Russell — prazo: 2026-12-20',
      '- Item sem checkbox — dono: Russell — prazo: 2026-12-20',
      '1. Passo numerado ponto — dono: Russell — prazo: 2026-12-20',
      '1) Passo numerado parêntese — dono: Russell — prazo: 2026-12-20',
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
      {
        texto: '',
        dono: 'Russell',
        prazo: '2026-12-20',
        concluido: false,
        contagemDono: 1,
        contagemPrazo: 1,
      },
    ]);
  });

  it('temReleitura exige título exato "## Releitura obrigatória no início de ciclo" e item de checklist contendo "reler"', () => {
    const releituraVazia = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
`;
    const releituraSoProsa = releituraVazia.replace(
      '## Releitura obrigatória no início de ciclo\n',
      '## Releitura obrigatória no início de ciclo\nReler sempre antes de começar.\n',
    );
    const releituraSemPalavraReler = releituraVazia.replace(
      '## Releitura obrigatória no início de ciclo\n',
      '## Releitura obrigatória no início de ciclo\n- [x] Checklist preenchido.\n',
    );
    const releituraTituloDiferente = releituraVazia.replace(
      '## Releitura obrigatória no início de ciclo\n',
      '## Releitura rápida\n- [ ] Reler antes de começar.\n',
    );
    const releituraValida = releituraVazia.replace(
      '## Releitura obrigatória no início de ciclo\n',
      '## Releitura obrigatória no início de ciclo\n- [x] É obrigatório RELER este documento antes de despachar.\n',
    );

    for (const casoInvalido of [
      releituraVazia,
      releituraSoProsa,
      releituraSemPalavraReler,
      releituraTituloDiferente,
    ]) {
      expect(parsePadrao(casoInvalido).temReleitura).toBe(false);
      expect(
        validarPadrao(casoInvalido, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
      ).toContain('releitura-ausente');
    }

    expect(parsePadrao(releituraValida).temReleitura).toBe(true);
    expect(validarPadrao(releituraValida, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('coleta passos de todas as seções "## Próximos passos" sem interromper, reprova seções duplicadas e cabeçalho duplicado', () => {
    const mdDuplicado = `# Padrão

Reavaliação: 2026-12-28
Reavaliação: 2026-12-30
Cadência de reconciliação (horas): 6
Cadência de reconciliação (horas): 12

## Releitura obrigatória no início de ciclo
- [ ] Reler este arquivo.

## Releitura obrigatória no início de ciclo
- [ ] Reler novamente.

## Próximos passos
- [ ] Passo da primeira seção — dono: Russell — prazo: 2026-12-20

## Notas intermediárias
- [ ] Este item de notas não pertence a Próximos passos.

## Próximos passos
- [ ] Passo vencido da segunda seção — dono: Welder — prazo: 2026-12-01
[ ] Passo sem marcador de lista — dono: Russell — prazo: 2026-12-20
`;

    const parsed = parsePadrao(mdDuplicado);
    expect(parsed.contagemReavaliacao).toBe(2);
    expect(parsed.contagemCadencia).toBe(2);
    expect(parsed.contagemSecaoReleitura).toBe(2);
    expect(parsed.contagemSecaoProximosPassos).toBe(2);
    expect(parsed.passos.map((p) => p.texto)).toEqual([
      'Passo da primeira seção',
      'Passo vencido da segunda seção',
    ]);
    expect(parsed.passosMalformados).toEqual([
      '[ ] Passo sem marcador de lista — dono: Russell — prazo: 2026-12-20',
    ]);

    const res = validarPadrao(mdDuplicado, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);
    expect(res.ok).toBe(false);
    expect(codigos.filter((c) => c === 'campo-cabecalho-duplicado')).toHaveLength(2);
    expect(codigos.filter((c) => c === 'secao-duplicada')).toHaveLength(2);
    expect(codigos).toContain('passo-vencido');
    expect(codigos).toContain('passo-malformado');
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

  it('reporta todos os problemas de passos: malformado (incl. lista numerada e [ ] sem marcador), sem texto, campo repetido, sem dono/placeholder, dono múltiplo (incl. &, ou, and, |), sem prazo, prazo inválido e vencido', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler sempre.

## Próximos passos
* [ ] Despachar revisão
1. Despachar revisão numerada — dono: Russell — prazo: 2026-12-20
1) Despachar revisão com parêntese — dono: Russell — prazo: 2026-12-20
[ ] Checkbox sem marcador de lista — dono: Russell — prazo: 2026-12-20
- [ ] — dono: Russell — prazo: 2026-12-20
- [ ] dono: Russell — prazo: 2026-12-20
- [ ] Dois donos mesmo com último válido — dono: — dono: Russell — prazo: 2026-12-20
- [ ] Dois prazos — dono: Russell — prazo: 2026-12-20 — prazo: 2026-12-21
- [ ] Sem dono — prazo: 2026-12-20
- [ ] Placeholder interrogação — dono: ? — prazo: 2026-12-20
- [ ] Placeholder TBD — dono: tbd — prazo: 2026-12-20
- [ ] Placeholder a definir — dono: A Definir — prazo: 2026-12-20
- [ ] Placeholder turma — dono: Turma — prazo: 2026-12-20
- [ ] Placeholder equipe — dono: equipe — prazo: 2026-12-20
- [ ] Placeholder todos — dono: TODOS — prazo: 2026-12-20
- [ ] Dono nomeado contendo substring — dono: Alexandre Souza — prazo: 2026-12-20
- [ ] Dono vírgula — dono: Russell, Welder — prazo: 2026-12-20
- [ ] Dono ponto e vírgula — dono: Russell; Welder — prazo: 2026-12-20
- [ ] Dono mais — dono: Russell + Welder — prazo: 2026-12-20
- [ ] Dono barra — dono: Russell / Welder — prazo: 2026-12-20
- [ ] Dono conjunção — dono: Russell e Welder — prazo: 2026-12-20
- [ ] Dono comercial — dono: Russell & Welder — prazo: 2026-12-20
- [ ] Dono ou — dono: Russell ou Welder — prazo: 2026-12-20
- [ ] Dono and — dono: Russell and Welder — prazo: 2026-12-20
- [ ] Dono pipe — dono: Russell | Welder — prazo: 2026-12-20
- [ ] Sem prazo — dono: Russell
- [ ] Prazo inexistente no calendário — dono: Russell — prazo: 2026-02-30
- [ ] Aberto vencido — dono: Russell — prazo: 2026-12-10
- [x] Concluído vencido não reprova — dono: Russell — prazo: 2026-12-01
`;

    const res = validarPadrao(md, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);

    expect(res.ok).toBe(false);
    expect(codigos.filter((c) => c === 'passo-malformado')).toHaveLength(4);
    expect(codigos.filter((c) => c === 'passo-sem-texto')).toHaveLength(2);
    expect(codigos.filter((c) => c === 'passo-campo-repetido')).toHaveLength(2);
    // 1 sem dono + 6 placeholders (?, tbd, A Definir, Turma, equipe, TODOS).
    expect(codigos.filter((c) => c === 'passo-sem-dono')).toHaveLength(7);
    expect(codigos.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(9);
    expect(codigos).toContain('passo-sem-prazo');
    expect(codigos).toContain('passo-prazo-invalido');
    expect(codigos.filter((c) => c === 'passo-vencido')).toHaveLength(1);
    expect(codigos).not.toContain('releitura-ausente');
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

  it('valida o documento real docs/fluxo/padrao-operacional.md por invariantes estruturais e ok em 2026-12-14', () => {
    const dirAtual = path.dirname(fileURLToPath(import.meta.url));
    const caminhoDoc = path.resolve(dirAtual, '../../docs/fluxo/padrao-operacional.md');
    const conteudo = readFileSync(caminhoDoc, 'utf8');

    const parsed = parsePadrao(conteudo);
    expect(parsed.reavaliacao).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parsed.contagemReavaliacao).toBe(1);
    expect(Number.isInteger(parsed.cadenciaHoras)).toBe(true);
    expect(parsed.cadenciaHoras).toBeGreaterThanOrEqual(1);
    expect(parsed.cadenciaHoras).toBeLessThanOrEqual(168);
    expect(parsed.contagemCadencia).toBe(1);
    expect(parsed.contagemSecaoReleitura).toBe(1);
    expect(parsed.contagemSecaoProximosPassos).toBe(1);
    expect(parsed.temReleitura).toBe(true);
    expect(parsed.passos.length).toBeGreaterThanOrEqual(1);
    expect(parsed.passosMalformados).toEqual([]);
    for (const passo of parsed.passos) {
      expect(typeof passo.texto).toBe('string');
      expect(passo.texto.trim().length).toBeGreaterThan(0);
      expect(typeof passo.dono).toBe('string');
      expect(passo.dono.trim().length).toBeGreaterThan(0);
      expect(passo.prazo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }

    const validacao = validarPadrao(conteudo, { hoje: '2026-12-14' });
    expect(validacao).toEqual({ ok: true, problemas: [] });
  });
});

describe('resolverCadencia', () => {
  it('aplica cadência documental como teto = min(snapshot, documento) e usa fallback constante só sem markdown', () => {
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
    expect(resolverCadencia(criarSnapshotBase({ cadenciaHoras: 168 }), FIXTURE_PADRAO_VALIDO)).toBe(6);
    expect(resolverCadencia(criarSnapshotBase({ cadenciaHoras: 12 }), doc2h)).toBe(2);
    expect(resolverCadencia(criarSnapshotBase({ cadenciaHoras: 2 }), FIXTURE_PADRAO_VALIDO)).toBe(2);
    expect(resolverCadencia(snapshotSemCadencia, undefined)).toBe(CADENCIA_PADRAO_HORAS);

    const relatorioDoc2h = reconciliar(snapshotSemCadencia, { padrao: doc2h });
    expect(relatorioDoc2h.cadenciaHoras).toBe(2);
    expect(relatorioDoc2h.cadenciaOrigem).toBe('documento');
    expect(relatorioDoc2h.cadenciaLimiteDocumental).toBe(2);
    expect(relatorioDoc2h.devida).toBe(true);
    expect(relatorioDoc2h.ok).toBe(false);
    expect(relatorioDoc2h.okAntes).toBe(false);
    expect(relatorioDoc2h.divergencias[0].codigo).toBe('reconciliacao-atrasada');

    // Cenário do chefe: snapshot 168 + doc 6 -> efetiva 6; última há 24h -> devida/atrasada.
    const relatorioTeto = reconciliar(
      criarSnapshotBase({
        cadenciaHoras: 168,
        agora: '2026-12-14T12:00:00Z',
        ultimaReconciliacaoEm: '2026-12-13T12:00:00Z',
      }),
      { padrao: FIXTURE_PADRAO_VALIDO },
    );
    expect(relatorioTeto.cadenciaHoras).toBe(6);
    expect(relatorioTeto.cadenciaOrigem).toBe('documento-teto');
    expect(relatorioTeto.cadenciaLimiteDocumental).toBe(6);
    expect(relatorioTeto.devida).toBe(true);
    expect(relatorioTeto.ok).toBe(false);
    expect(relatorioTeto.divergencias[0].codigo).toBe('reconciliacao-atrasada');

    // Snapshot mais restritivo que o documento prevalece preservando limite documental no relatório.
    const relatorioSnapshotEstrito = reconciliar(
      criarSnapshotBase({
        cadenciaHoras: 2,
        agora: '2026-12-14T10:00:00Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
      }),
      { padrao: FIXTURE_PADRAO_VALIDO },
    );
    expect(relatorioSnapshotEstrito.cadenciaHoras).toBe(2);
    expect(relatorioSnapshotEstrito.cadenciaOrigem).toBe('snapshot');
    expect(relatorioSnapshotEstrito.cadenciaLimiteDocumental).toBe(6);
    expect(relatorioSnapshotEstrito.devida).toBe(false);
    expect(relatorioSnapshotEstrito.ok).toBe(true);
  });

  it('lança Error quando markdown é fornecido sem cadência válida ou com cabeçalho duplicado (Reavaliação/Cadência), mesmo com snapshot válido', () => {
    const docInvalido = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 0',
    );
    const docSemCadencia = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6\n',
      '',
    );
    const docCadenciaDuplicada = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 6\nCadência de reconciliação (horas): 12',
    );
    const docReavaliacaoDuplicada = FIXTURE_PADRAO_VALIDO.replace(
      'Reavaliação: 2026-12-28',
      'Reavaliação: 2026-12-28\nReavaliação: 2026-12-30',
    );

    expect(() => resolverCadencia({}, docInvalido)).toThrow(Error);
    expect(() => resolverCadencia(criarSnapshotBase({ cadenciaHoras: 6 }), docInvalido)).toThrow(
      Error,
    );
    expect(() => resolverCadencia({}, docSemCadencia)).toThrow(Error);
    expect(() => resolverCadencia(criarSnapshotBase({ cadenciaHoras: 6 }), docSemCadencia)).toThrow(
      Error,
    );
    expect(() => resolverCadencia({}, docCadenciaDuplicada)).toThrow(/duplicado/i);
    expect(() =>
      resolverCadencia(criarSnapshotBase({ cadenciaHoras: 6 }), docCadenciaDuplicada),
    ).toThrow(/duplicado/i);
    expect(() => resolverCadencia({}, docReavaliacaoDuplicada)).toThrow(/duplicado/i);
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

    const ultimaDataOnly = reconciliar(
      criarSnapshotBase({ ultimaReconciliacaoEm: '2026-12-14' }),
    );
    expect(ultimaDataOnly.devida).toBe(true);
    expect(ultimaDataOnly.ok).toBe(false);
    expect(ultimaDataOnly.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(ultimaDataOnly.divergencias[0].detalhe).toMatch(/inválido/i);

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
      criarSnapshotBase({ agora: '2026-12-14' }), // data-only inválida para instante
      criarSnapshotBase({ agora: 'invalido' }),
      criarSnapshotBase({ completo: 'true' }),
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
  it('remove fechadas, inexistentes (com completo:true) e duplicatas de mesmo estado seguras, preservando duplicatas de merge com head conflitante nas duas ordens sem mutar entrada', () => {
    const montarSnapshot = (merges22) =>
      criarSnapshotBase({
        completo: true,
        filas: {
          issues: [
            { ref: 10, estado: 'aguardando' }, // inexistente (completo:true) -> remover
            { ref: 11, estado: 'despachada' }, // fechada -> remover
            { ref: 12, estado: 'aguardando' }, // aberta -> manter
            { ref: 12, estado: 'aguardando' }, // duplicata mesmo estado -> remover
            { ref: 13, estado: 'concluida' }, // concluida -> manter
          ],
          merges: [
            { ref: 20, estado: 'aguardando', headSha: SHA_A }, // inexistente (completo:true) -> remover
            { ref: 21, estado: 'despachada', headSha: SHA_B }, // merged -> remover
            ...merges22,
            { ref: 25, estado: 'aguardando', headSha: SHA_E }, // duplicata segura mesmo estado (1) -> manter
            { ref: 25, estado: 'aguardando', headSha: SHA_E.toUpperCase() }, // duplicata segura mesmo estado (2) -> remover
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

  it('preserva duplicatas ativas com estados conflitantes nas duas ordens (issues e merges) e merge duplicado com SHA inválido/ausente', () => {
    const ordensIssues = [
      [
        { ref: 12, estado: 'aguardando' },
        { ref: 12, estado: 'bloqueada' },
      ],
      [
        { ref: 12, estado: 'bloqueada' },
        { ref: 12, estado: 'aguardando' },
      ],
    ];
    for (const filaIssues of ordensIssues) {
      const snap = criarSnapshotBase({
        filas: { issues: filaIssues, merges: [] },
        issues: [{ number: 12, state: 'open' }],
        prs: [],
      });
      const res = reconciliarECorrigir(snap);
      expect(res.corrigidas).toEqual([]);
      expect(res.filasResultantes.issues).toEqual(filaIssues);
      expect(res.pendencias.map((p) => p.codigo)).toEqual(['fila-duplicada']);
      expect(res.okDepois).toBe(false);
    }

    const ordensMerges = [
      [
        { ref: 25, estado: 'aguardando', headSha: SHA_E },
        { ref: 25, estado: 'bloqueada', headSha: SHA_E },
      ],
      [
        { ref: 25, estado: 'bloqueada', headSha: SHA_E },
        { ref: 25, estado: 'aguardando', headSha: SHA_E },
      ],
    ];
    for (const filaMerges of ordensMerges) {
      const snap = criarSnapshotBase({
        filas: { issues: [], merges: filaMerges },
        issues: [],
        prs: [{ number: 25, state: 'open', headSha: SHA_E }],
      });
      const res = reconciliarECorrigir(snap);
      expect(res.corrigidas).toEqual([]);
      expect(res.filasResultantes.merges).toEqual(filaMerges);
      expect(res.pendencias.map((p) => p.codigo)).toEqual(['fila-duplicada']);
      expect(res.okDepois).toBe(false);
    }

    const casosShaInvalidoOuAusente = [
      {
        filaMerges: [
          { ref: 26, estado: 'aguardando', headSha: '' },
          { ref: 26, estado: 'aguardando', headSha: SHA_E },
        ],
        prHeadSha: SHA_E,
      },
      {
        filaMerges: [
          { ref: 26, estado: 'aguardando', headSha: 'invalido' },
          { ref: 26, estado: 'aguardando', headSha: 'invalido' },
        ],
        prHeadSha: SHA_E,
      },
      {
        filaMerges: [
          { ref: 26, estado: 'aguardando', headSha: SHA_E },
          { ref: 26, estado: 'aguardando', headSha: SHA_E },
        ],
        prHeadSha: null,
      },
    ];
    for (const { filaMerges, prHeadSha } of casosShaInvalidoOuAusente) {
      const snap = criarSnapshotBase({
        filas: { issues: [], merges: filaMerges },
        issues: [],
        prs: [{ number: 26, state: 'open', headSha: prHeadSha }],
      });
      const res = reconciliarECorrigir(snap);
      expect(res.corrigidas).toEqual([]);
      expect(res.filasResultantes.merges).toEqual(filaMerges);
      expect(res.pendencias.map((p) => p.codigo)).toContain('fila-merge-head-invalido');
      expect(res.pendencias.map((p) => p.codigo)).toContain('fila-duplicada');
      expect(res.okDepois).toBe(false);
    }
  });

  it('só deduplica ocorrências ativas profundamente iguais em todos os campos (issues e merges)', () => {
    // Issues com mesmo estado mas metadados extras divergentes -> preservadas para triagem manual.
    const issueDivergente = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 12, estado: 'aguardando', motivo: 'bloqueio A' },
          { ref: 12, estado: 'aguardando', motivo: 'bloqueio B' },
        ],
        merges: [],
      },
      issues: [{ number: 12, state: 'open' }],
      prs: [],
    });
    const resIssueDiv = reconciliarECorrigir(issueDivergente, { aplicar: true });
    expect(resIssueDiv.corrigidas).toEqual([]);
    expect(resIssueDiv.filasResultantes.issues).toEqual(issueDivergente.filas.issues);
    expect(resIssueDiv.pendencias.map((p) => p.codigo)).toEqual(['fila-duplicada']);
    expect(resIssueDiv.okDepois).toBe(false);

    // Issues profundamente iguais em todos os campos (mesmo com ordem de chaves diferente) -> deduplicadas.
    const issueIgual = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 12, estado: 'aguardando', meta: { a: 1, b: 2 } },
          { estado: 'aguardando', meta: { b: 2, a: 1 }, ref: 12 },
        ],
        merges: [],
      },
      issues: [{ number: 12, state: 'open' }],
      prs: [],
    });
    const resIssueIgual = reconciliarECorrigir(issueIgual, { aplicar: true });
    expect(resIssueIgual.corrigidas.map((c) => c.codigo)).toEqual(['fila-duplicada']);
    expect(resIssueIgual.filasResultantes.issues).toEqual([
      { ref: 12, estado: 'aguardando', meta: { a: 1, b: 2 } },
    ]);
    expect(resIssueIgual.pendencias).toEqual([]);
    expect(resIssueIgual.okDepois).toBe(true);

    // Merges com mesmo estado e headSha, mas campo extra diferente -> preservadas para triagem manual.
    const mergeDivergente = criarSnapshotBase({
      filas: {
        issues: [],
        merges: [
          { ref: 25, estado: 'aguardando', headSha: SHA_E, nota: 'revisão 1' },
          { ref: 25, estado: 'aguardando', headSha: SHA_E },
        ],
      },
      issues: [],
      prs: [{ number: 25, state: 'open', headSha: SHA_E }],
    });
    const resMergeDiv = reconciliarECorrigir(mergeDivergente, { aplicar: true });
    expect(resMergeDiv.corrigidas).toEqual([]);
    expect(resMergeDiv.filasResultantes.merges).toEqual(mergeDivergente.filas.merges);
    expect(resMergeDiv.pendencias.map((p) => p.codigo)).toEqual(['fila-duplicada']);
    expect(resMergeDiv.okDepois).toBe(false);
  });

  it('preserva itens inexistentes sem snapshot.completo===true (pendência manual), mas remove fechados confirmados e remove inexistentes quando completo:true', () => {
    for (const flagCompleto of [undefined, false]) {
      const snapIncompleto = criarSnapshotBase({
        ...(flagCompleto !== undefined ? { completo: flagCompleto } : {}),
        filas: {
          issues: [
            { ref: 694, estado: 'despachada' }, // ausente sem completo:true -> preservar
            { ref: 695, estado: 'aguardando' }, // fechada confirmada -> remover
          ],
          merges: [
            { ref: 700, estado: 'aguardando', headSha: SHA_A }, // ausente sem completo:true -> preservar
            { ref: 701, estado: 'despachada', headSha: SHA_B }, // merged confirmado -> remover
          ],
        },
        issues: [{ number: 695, state: 'closed' }],
        prs: [{ number: 701, state: 'merged', headSha: SHA_B }],
      });

      const res = reconciliarECorrigir(snapIncompleto, { aplicar: true });
      expect(res.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
      expect(res.filasResultantes.merges).toEqual([
        { ref: 700, estado: 'aguardando', headSha: SHA_A },
      ]);
      expect(res.corrigidas.map((c) => c.codigo)).toEqual([
        'fila-issue-fechada-ativa',
        'fila-merge-fechado-ativo',
      ]);
      expect(res.pendencias.map((p) => p.codigo)).toEqual([
        'fila-issue-inexistente',
        'fila-merge-inexistente',
      ]);
      expect(res.pendencias[0].detalhe).toMatch(/completude não comprovada/i);
      expect(res.pendencias[1].detalhe).toMatch(/completude não comprovada/i);
      expect(res.okDepois).toBe(false);
      expect(res.okProjetado).toBe(false);
    }

    const snapCompleto = criarSnapshotBase({
      completo: true,
      filas: {
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
      },
      issues: [],
      prs: [],
    });
    // Sem aplicar (dry-run): okProjetado=true, mas okDepois=false e correções propostas seguem como pendências bloqueantes.
    const resCompletoDryRun = reconciliarECorrigir(snapCompleto);
    expect(resCompletoDryRun.filasResultantes).toEqual({ issues: [], merges: [] });
    expect(resCompletoDryRun.corrigidas.map((c) => c.codigo)).toEqual([
      'fila-issue-inexistente',
      'fila-merge-inexistente',
    ]);
    expect(resCompletoDryRun.pendencias.map((p) => p.codigo)).toEqual([
      'fila-issue-inexistente',
      'fila-merge-inexistente',
    ]);
    expect(resCompletoDryRun.okAntes).toBe(false);
    expect(resCompletoDryRun.okDepois).toBe(false);
    expect(resCompletoDryRun.okProjetado).toBe(true);

    // Com aplicar:true: okDepois=true e pendencias=[].
    const resCompletoAplicado = reconciliarECorrigir(snapCompleto, { aplicar: true });
    expect(resCompletoAplicado.pendencias).toEqual([]);
    expect(resCompletoAplicado.okAntes).toBe(false);
    expect(resCompletoAplicado.okDepois).toBe(true);
    expect(resCompletoAplicado.okProjetado).toBe(true);
  });
});

describe('reconciliarECorrigir', () => {
  it('distingue correções propostas (aplicar:false) de aplicadas (aplicar:true), expõe okAntes/okDepois/okProjetado e preserva entrada', () => {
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
    const proposta = reconciliarECorrigir(snapshot);

    expect(snapshot).toEqual(copiaAntes);
    expect(proposta.ok).toBe(false);
    expect(proposta.okAntes).toBe(false);
    expect(proposta.okDepois).toBe(false);
    expect(proposta.okProjetado).toBe(false);
    expect(proposta.relatorio.ok).toBe(false);
    expect(proposta.relatorio.okAntes).toBe(false);
    expect(proposta.relatorio.okDepois).toBe(false);
    expect(proposta.relatorio.okProjetado).toBe(false);
    expect(proposta.correcoesAplicadas).toBe(false);
    expect(proposta.relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'fila-issue-fechada-ativa',
      'fila-merge-head-divergente',
    ]);
    expect(proposta.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
        aplicada: false,
      },
    ]);
    expect(proposta.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
    expect(proposta.filasResultantes.merges).toEqual([
      { ref: 700, estado: 'aguardando', headSha: SHA_C },
    ]);
    // Sem aplicar, a correção apenas proposta também conta como pendência bloqueante no estado real.
    expect(proposta.pendencias.map((p) => p.codigo)).toEqual([
      'fila-issue-fechada-ativa',
      'fila-merge-head-divergente',
    ]);

    const aplicada = reconciliarECorrigir(snapshot, { aplicar: true });
    expect(aplicada.correcoesAplicadas).toBe(true);
    expect(aplicada.corrigidas[0].aplicada).toBe(true);
    expect(aplicada.pendencias.map((p) => p.codigo)).toEqual(['fila-merge-head-divergente']);

    // Alias marcarComoAplicadas mantém função pura e marca o relatório como aplicado.
    const aliasAplicada = reconciliarECorrigir(snapshot, { marcarComoAplicadas: true });
    expect(aliasAplicada.correcoesAplicadas).toBe(true);
    expect(aliasAplicada.corrigidas[0].aplicada).toBe(true);

    // Quando só há divergência corrigível automaticamente:
    // - em dry-run: okAntes=false, okDepois=false (não persistido), okProjetado=true, pendência permanece;
    // - com aplicar:true: okAntes=false, okDepois=true, okProjetado=true, pendencias=[].
    const snapSoCorrigivel = criarSnapshotBase({
      filas: {
        issues: [{ ref: 695, estado: 'aguardando' }],
        merges: [],
      },
      issues: [{ number: 695, state: 'closed' }],
      prs: [],
    });
    const soCorrigivelDryRun = reconciliarECorrigir(snapSoCorrigivel);
    expect(soCorrigivelDryRun.ok).toBe(false);
    expect(soCorrigivelDryRun.okAntes).toBe(false);
    expect(soCorrigivelDryRun.okDepois).toBe(false);
    expect(soCorrigivelDryRun.okProjetado).toBe(true);
    expect(soCorrigivelDryRun.pendencias.map((p) => p.codigo)).toEqual([
      'fila-issue-fechada-ativa',
    ]);

    const soCorrigivelAplicada = reconciliarECorrigir(snapSoCorrigivel, { aplicar: true });
    expect(soCorrigivelAplicada.ok).toBe(false);
    expect(soCorrigivelAplicada.okAntes).toBe(false);
    expect(soCorrigivelAplicada.okDepois).toBe(true);
    expect(soCorrigivelAplicada.okProjetado).toBe(true);
    expect(soCorrigivelAplicada.pendencias).toEqual([]);
  });

  it('cura reconciliacao-atrasada (primeira execução e atraso comum) e mantém só outras divergências erro como pendências bloqueantes', () => {
    expect(
      filtrarPendenciasBloqueantes([
        { codigo: 'reconciliacao-atrasada', severidade: 'erro' },
        { codigo: 'issue-aberta-fora-da-fila', severidade: 'info' },
        { codigo: 'fila-merge-head-divergente', severidade: 'erro' },
      ]).map((d) => d.codigo),
    ).toEqual(['fila-merge-head-divergente']);

    const primeira = reconciliarECorrigir(criarSnapshotBase({ ultimaReconciliacaoEm: null }));
    expect(primeira.okAntes).toBe(false);
    expect(primeira.relatorio.devida).toBe(true);
    expect(primeira.relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
    ]);
    expect(primeira.pendencias).toEqual([]);
    expect(primeira.okDepois).toBe(true);

    const atrasadaComum = reconciliarECorrigir(
      criarSnapshotBase({
        agora: '2026-12-14T18:00:00Z',
        ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        cadenciaHoras: 6,
      }),
    );
    expect(atrasadaComum.okAntes).toBe(false);
    expect(atrasadaComum.relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
    ]);
    expect(atrasadaComum.pendencias).toEqual([]);
    expect(atrasadaComum.okDepois).toBe(true);

    const atrasadaComHeadDivergente = reconciliarECorrigir(
      criarSnapshotBase({
        ultimaReconciliacaoEm: null,
        filas: {
          issues: [{ ref: 694, estado: 'despachada' }],
          merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
        },
        prs: [{ number: 700, state: 'open', headSha: SHA_D }],
      }),
    );
    expect(atrasadaComHeadDivergente.okAntes).toBe(false);
    expect(atrasadaComHeadDivergente.relatorio.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
      'fila-merge-head-divergente',
    ]);
    expect(atrasadaComHeadDivergente.pendencias.map((p) => p.codigo)).toEqual([
      'fila-merge-head-divergente',
    ]);
    expect(atrasadaComHeadDivergente.okDepois).toBe(false);
  });
});

describe('formatarRelatorio', () => {
  it('gera markdown legível com cabeçalho, origem da cadência, OK inicial, contagens, código e correção', () => {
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
    expect(texto).toContain('origem: snapshot');
    expect(texto).toContain('Devida: não');
    expect(texto).toContain('OK inicial: não');
    expect(texto).toContain('erros=1');
    expect(texto).toContain('fila-merge-head-divergente');
    expect(texto).toContain('#700');
    expect(texto).toContain('re-revisar no head atual');
  });

  it('distingue OK inicial/final/projetado, correções propostas (não aplicadas) vs aplicadas, pendências bloqueantes e gravações no markdown', () => {
    const snap = criarSnapshotBase({
      filas: {
        issues: [{ ref: 11, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
      },
      issues: [{ number: 11, state: 'closed' }],
      prs: [{ number: 700, state: 'open', headSha: SHA_D }],
    });

    const textoProposta = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }));
    expect(textoProposta).toContain('OK inicial: não');
    expect(textoProposta).toContain('OK final (estado real): não');
    expect(textoProposta).toContain('OK projetado (projeção após correções): não');
    expect(textoProposta).toContain('## Divergências detectadas');
    expect(textoProposta).toContain('## Correções propostas (não aplicadas)');
    expect(textoProposta).toContain('[PROPOSTA] `fila-issue-fechada-ativa`');
    expect(textoProposta).toContain('## Pendências bloqueantes');
    expect(textoProposta).toContain('[PENDENTE] `fila-merge-head-divergente`');

    const textoAplicada = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: true }), {
      gravacoes: { filas: true, estado: false },
      erro: 'Falha simulada ao gravar estado',
    });
    expect(textoAplicada).toContain('OK inicial: não');
    expect(textoAplicada).toContain('OK final (após correções aplicadas): não');
    expect(textoAplicada).toContain('OK projetado (projeção após correções): não');
    expect(textoAplicada).toContain('Gravações: filas=sim, estado=não');
    expect(textoAplicada).toContain('sucesso parcial');
    expect(textoAplicada).toContain('Erro de gravação: Falha simulada ao gravar estado');
    expect(textoAplicada).toContain('## Correções aplicadas');
    expect(textoAplicada).toContain('[APLICADA] `fila-issue-fechada-ativa`');
  });
});

describe('executarCli', () => {
  it('executa validar ok (0), validar com erro (1) e comando/uso inválido (2) sem process.exit', () => {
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

    const memAplicarSemCaminho = criarIoMemoria();
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar'], memAplicarSemCaminho.io)).toBe(2);
  });

  it('B8/I9: dry-run com correção proposta sai 1 sem avançar --estado, --aplicar sai 0 e falhas de gravação emitem relatório com gravacoes e erro', () => {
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

    // B8 — Sem --aplicar (dry-run): correção só proposta conta como pendência bloqueante; okDepois=false, okProjetado=true, --estado NÃO avança e exit 1.
    const memProposta = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const codeProposta = executarCli(
      ['reconciliar', 'snap.json', '--estado', 'estado.json'],
      memProposta.io,
    );

    expect(codeProposta).toBe(1);
    expect(memProposta.arquivos.has('filas-out.json')).toBe(false);
    expect(memProposta.arquivos.has('estado.json')).toBe(false);
    const [mdProposta, , jsonProposta] = memProposta.saidas;
    expect(mdProposta).toContain('OK inicial: não');
    expect(mdProposta).toContain('OK final (estado real): não');
    expect(mdProposta).toContain('OK projetado (projeção após correções): sim');
    expect(mdProposta).toContain('## Divergências detectadas');
    expect(mdProposta).toContain('## Correções propostas (não aplicadas)');
    expect(mdProposta).toContain('[PROPOSTA] `fila-issue-fechada-ativa`');
    expect(mdProposta).toContain('## Pendências bloqueantes');
    expect(mdProposta).toContain('[PENDENTE] `fila-issue-fechada-ativa`');

    const payloadProposta = JSON.parse(jsonProposta);
    expect(payloadProposta.ok).toBe(false);
    expect(payloadProposta.okAntes).toBe(false);
    expect(payloadProposta.okDepois).toBe(false);
    expect(payloadProposta.okProjetado).toBe(true);
    expect(payloadProposta.correcoesAplicadas).toBe(false);
    expect(payloadProposta.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadProposta.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
        aplicada: false,
      },
    ]);
    expect(payloadProposta.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
    expect(payloadProposta.pendencias.map((p) => p.codigo)).toEqual(['fila-issue-fechada-ativa']);

    // Com --aplicar e --estado: grava filasResultantes ({issues, merges}), avança --estado, marca aplicada:true, okDepois:true e exit 0.
    const memAplicar = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const codeAplicar = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-out.json', '--estado', 'estado.json'],
      memAplicar.io,
    );

    expect(codeAplicar).toBe(0);
    expect(memAplicar.arquivos.has('filas-out.json')).toBe(true);
    expect(JSON.parse(memAplicar.arquivos.get('filas-out.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    expect(JSON.parse(memAplicar.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
    });
    const [mdAplicar, , jsonAplicar] = memAplicar.saidas;
    expect(mdAplicar).toContain('OK final (após correções aplicadas): sim');
    expect(mdAplicar).toContain('OK projetado (projeção após correções): sim');
    expect(mdAplicar).toContain('Gravações: filas=sim, estado=sim');
    expect(mdAplicar).toContain('## Correções aplicadas');
    expect(mdAplicar).toContain('[APLICADA] `fila-issue-fechada-ativa`');
    const payloadAplicar = JSON.parse(jsonAplicar);
    expect(payloadAplicar.correcoesAplicadas).toBe(true);
    expect(payloadAplicar.corrigidas[0].aplicada).toBe(true);
    expect(payloadAplicar.okDepois).toBe(true);
    expect(payloadAplicar.okProjetado).toBe(true);
    expect(payloadAplicar.gravacoes).toEqual({ filas: true, estado: true });
    expect(payloadAplicar.erro).toBeUndefined();

    // I9 — Falha de gravação em --aplicar: exit 1, estado não tentado, emite markdown+JSON com gravacoes:{filas:false,estado:false} e erro.
    const memFalhaFilas = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const tentativasEscrita = [];
    const ioFalhaFilas = {
      ...memFalhaFilas.io,
      writeFile: (caminho, conteudo) => {
        tentativasEscrita.push(caminho);
        if (caminho === 'filas-out.json') {
          throw new Error('EACCES: permissão negada nas filas');
        }
        memFalhaFilas.io.writeFile(caminho, conteudo);
      },
    };
    const codeFalhaFilas = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-out.json', '--estado', 'estado.json'],
      ioFalhaFilas,
    );

    expect(codeFalhaFilas).toBe(1);
    expect(memFalhaFilas.erros.join('\n')).toMatch(/EACCES|permissão negada/i);
    expect(tentativasEscrita).toEqual(['filas-out.json']);
    expect(memFalhaFilas.arquivos.has('filas-out.json')).toBe(false);
    expect(memFalhaFilas.arquivos.has('estado.json')).toBe(false);
    const [mdFalhaFilas, , jsonFalhaFilas] = memFalhaFilas.saidas;
    expect(mdFalhaFilas).toContain('Gravações: filas=não, estado=não');
    expect(mdFalhaFilas).toContain('Erro de gravação:');
    expect(mdFalhaFilas).toContain('## Correções propostas (não aplicadas)');
    expect(mdFalhaFilas).not.toContain('## Correções aplicadas');
    const payloadFalhaFilas = JSON.parse(jsonFalhaFilas);
    expect(payloadFalhaFilas.correcoesAplicadas).toBe(false);
    expect(payloadFalhaFilas.corrigidas[0].aplicada).toBe(false);
    expect(payloadFalhaFilas.okDepois).toBe(false);
    expect(payloadFalhaFilas.okProjetado).toBe(true);
    expect(payloadFalhaFilas.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadFalhaFilas.erro).toMatch(/EACCES|permissão negada/i);

    // I9 — Sucesso parcial: --aplicar grava e --estado falha -> emite markdown+JSON com gravacoes:{filas:true,estado:false} e erro, exit 1.
    const memFalhaEstado = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const ioFalhaEstado = {
      ...memFalhaEstado.io,
      writeFile: (caminho, conteudo) => {
        if (caminho === 'estado.json') {
          throw new Error('ENOSPC: sem espaço ao gravar estado');
        }
        memFalhaEstado.io.writeFile(caminho, conteudo);
      },
    };
    const codeFalhaEstado = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-out.json', '--estado', 'estado.json'],
      ioFalhaEstado,
    );

    expect(codeFalhaEstado).toBe(1);
    expect(memFalhaEstado.erros.join('\n')).toMatch(/ENOSPC|sem espaço/i);
    expect(JSON.parse(memFalhaEstado.arquivos.get('filas-out.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    expect(memFalhaEstado.arquivos.has('estado.json')).toBe(false);
    const [mdFalhaEstado, , jsonFalhaEstado] = memFalhaEstado.saidas;
    expect(mdFalhaEstado).toContain('Gravações: filas=sim, estado=não');
    expect(mdFalhaEstado).toContain('sucesso parcial');
    expect(mdFalhaEstado).toContain('Erro de gravação:');
    expect(mdFalhaEstado).toContain('## Correções aplicadas');
    const payloadFalhaEstado = JSON.parse(jsonFalhaEstado);
    expect(payloadFalhaEstado.correcoesAplicadas).toBe(true);
    expect(payloadFalhaEstado.corrigidas[0].aplicada).toBe(true);
    expect(payloadFalhaEstado.gravacoes).toEqual({ filas: true, estado: false });
    expect(payloadFalhaEstado.erro).toMatch(/ENOSPC|sem espaço/i);
  });

  it('B9: --aplicar cria destino inexistente, aplica em destino profundamente igual (ordem de chaves irrelevante) e recusa destino divergente sem escrever', () => {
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

    // Destino existente com item novo -> recusa exit 1 e mantém destino intacto.
    const destinoComItemNovo = JSON.stringify({
      issues: [
        { ref: 694, estado: 'despachada' },
        { ref: 695, estado: 'aguardando' },
        { ref: 999, estado: 'aguardando' },
      ],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    const memItemNovo = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': destinoComItemNovo,
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memItemNovo.io,
      ),
    ).toBe(1);
    expect(memItemNovo.arquivos.get('filas.json')).toBe(destinoComItemNovo);
    expect(memItemNovo.arquivos.has('estado.json')).toBe(false);
    expect(memItemNovo.erros.join('\n')).toMatch(/diverge/i);

    // Destino existente com bloqueio/estado alterado -> recusa exit 1 e mantém destino intacto.
    const destinoBloqueioAlterado = JSON.stringify({
      issues: [
        { ref: 694, estado: 'bloqueada' },
        { ref: 695, estado: 'aguardando' },
      ],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    const memBloqueio = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': destinoBloqueioAlterado,
    });
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar', 'filas.json'], memBloqueio.io)).toBe(
      1,
    );
    expect(memBloqueio.arquivos.get('filas.json')).toBe(destinoBloqueioAlterado);

    // Destino existente com ordem de itens diferente -> ordem de itens é relevante -> recusa exit 1 e mantém intacto.
    const destinoOrdemInvertida = JSON.stringify({
      issues: [
        { ref: 695, estado: 'aguardando' },
        { ref: 694, estado: 'despachada' },
      ],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    const memOrdem = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': destinoOrdemInvertida,
    });
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar', 'filas.json'], memOrdem.io)).toBe(
      1,
    );
    expect(memOrdem.arquivos.get('filas.json')).toBe(destinoOrdemInvertida);

    // Destino existente profundamente igual com ordem de chaves diferente -> aplica e sai 0.
    const destinoIgualChavesTrocadas = JSON.stringify({
      merges: [{ headSha: SHA_A, estado: 'aguardando', ref: 700 }],
      issues: [
        { estado: 'despachada', ref: 694 },
        { estado: 'aguardando', ref: 695 },
      ],
    });
    const memIgual = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': destinoIgualChavesTrocadas,
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memIgual.io,
      ),
    ).toBe(0);
    expect(JSON.parse(memIgual.arquivos.get('filas.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    expect(JSON.parse(memIgual.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
    });

    // Destino inexistente -> cria e sai 0.
    const memNovo = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar', 'filas-novo.json'], memNovo.io)).toBe(
      0,
    );
    expect(JSON.parse(memNovo.arquivos.get('filas-novo.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
  });

  it('B10: rejeita colisão de caminhos entre --aplicar, --estado e entradas (incl. variante ./ e symlink via realpath) sem escrever nada', () => {
    const snapStr = JSON.stringify(criarSnapshotBase());
    const cenarios = [
      {
        nome: '--aplicar igual a --estado',
        args: ['reconciliar', 'snap.json', '--aplicar', 'mesmo.json', '--estado', 'mesmo.json'],
      },
      {
        nome: '--aplicar ./mesmo.json igual a --estado mesmo.json',
        args: ['reconciliar', 'snap.json', '--aplicar', './mesmo.json', '--estado', 'mesmo.json'],
      },
      {
        nome: '--aplicar igual a snapshot',
        args: ['reconciliar', 'snap.json', '--aplicar', 'snap.json'],
      },
      {
        nome: '--aplicar ./snap.json igual a snapshot',
        args: ['reconciliar', 'snap.json', '--aplicar', './snap.json'],
      },
      {
        nome: '--estado ./snap.json igual a snapshot',
        args: ['reconciliar', 'snap.json', '--estado', './snap.json'],
      },
      {
        nome: '--aplicar igual a --padrao padrão com ./',
        args: ['reconciliar', 'snap.json', '--aplicar', './docs/fluxo/padrao-operacional.md'],
      },
      {
        nome: '--estado igual a --padrao customizado com ./',
        args: [
          'reconciliar',
          'snap.json',
          '--padrao',
          'custom.md',
          '--estado',
          './custom.md',
        ],
      },
      {
        nome: '--aplicar via symlink para snapshot',
        args: ['reconciliar', 'snap.json', '--aplicar', 'link-snap.json'],
        symlinks: { 'link-snap.json': 'snap.json' },
      },
      {
        nome: '--estado via symlink para --aplicar',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'link-filas.json'],
        symlinks: { 'link-filas.json': 'filas.json' },
      },
    ];

    for (const cenario of cenarios) {
      const mem = criarIoMemoria(
        {
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'custom.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': snapStr,
        },
        { symlinks: cenario.symlinks },
      );
      let escreveu = false;
      const ioEspiao = {
        ...mem.io,
        writeFile: (caminho, conteudo) => {
          escreveu = true;
          mem.io.writeFile(caminho, conteudo);
        },
      };

      const code = executarCli(cenario.args, ioEspiao);
      expect(code, cenario.nome).toBe(1);
      expect(escreveu, cenario.nome).toBe(false);
      expect(mem.saidas, cenario.nome).toEqual([]);
      expect(mem.erros.join('\n'), cenario.nome).toMatch(/Colisão de caminhos/i);
      expect(mem.arquivos.get('snap.json'), cenario.nome).toBe(snapStr);
    }
  });

  it('aplica cadência documental como teto na CLI e falha com exit 1 se padrão for ilegível ou sem cadência válida', () => {
    const doc2h = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 2',
    );
    const docSemCadencia = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6\n',
      '',
    );

    // Cenário do chefe: snapshot 168 + doc 6 -> efetiva 6; última há 24h -> devida/atrasada detectada no início, curada pela execução (exit 0).
    const memTeto168 = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(
        criarSnapshotBase({
          cadenciaHoras: 168,
          agora: '2026-12-14T12:00:00Z',
          ultimaReconciliacaoEm: '2026-12-13T12:00:00Z',
        }),
      ),
    });
    const codeTeto168 = executarCli(['reconciliar', 'snap.json'], memTeto168.io);
    expect(codeTeto168).toBe(0);
    const payloadTeto168 = JSON.parse(memTeto168.saidas[2]);
    expect(payloadTeto168.cadenciaHoras).toBe(6);
    expect(payloadTeto168.cadenciaOrigem).toBe('documento-teto');
    expect(payloadTeto168.cadenciaLimiteDocumental).toBe(6);
    expect(payloadTeto168.devida).toBe(true);
    expect(payloadTeto168.okAntes).toBe(false);
    expect(payloadTeto168.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(payloadTeto168.okDepois).toBe(true);
    expect(payloadTeto168.pendencias).toEqual([]);

    // Snapshot 6 + doc 2 via --padrao -> teto documental 2 prevalece (última há 3h -> atrasada detectada no início, curada pela execução, exit 0).
    const memTeto2 = criarIoMemoria({
      'snap.json': JSON.stringify(criarSnapshotBase({ cadenciaHoras: 6 })),
      'custom-padrao.md': doc2h,
    });
    const codeTeto2 = executarCli(
      ['reconciliar', 'snap.json', '--padrao', 'custom-padrao.md'],
      memTeto2.io,
    );
    expect(codeTeto2).toBe(0);
    const payloadTeto2 = JSON.parse(memTeto2.saidas[2]);
    expect(payloadTeto2.cadenciaHoras).toBe(2);
    expect(payloadTeto2.cadenciaOrigem).toBe('documento-teto');
    expect(payloadTeto2.cadenciaLimiteDocumental).toBe(2);
    expect(payloadTeto2.devida).toBe(true);
    expect(payloadTeto2.okAntes).toBe(false);
    expect(payloadTeto2.divergencias[0].codigo).toBe('reconciliacao-atrasada');
    expect(payloadTeto2.okDepois).toBe(true);
    expect(payloadTeto2.pendencias).toEqual([]);

    // Snapshot mais restritivo (2h) que doc (6h) -> efetiva 2h, origem 'snapshot'.
    const memEstrito = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(
        criarSnapshotBase({
          cadenciaHoras: 2,
          agora: '2026-12-14T10:00:00Z',
          ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
        }),
      ),
    });
    const codeEstrito = executarCli(['reconciliar', 'snap.json'], memEstrito.io);
    expect(codeEstrito).toBe(0);
    const payloadEstrito = JSON.parse(memEstrito.saidas[2]);
    expect(payloadEstrito.cadenciaHoras).toBe(2);
    expect(payloadEstrito.cadenciaOrigem).toBe('snapshot');
    expect(payloadEstrito.cadenciaLimiteDocumental).toBe(6);
    expect(payloadEstrito.okDepois).toBe(true);

    // Padrão ilegível/ausente -> exit 1 sem fallback silencioso mesmo quando snapshot traz cadenciaHoras.
    const memDocAusente = criarIoMemoria({
      'snap.json': JSON.stringify(criarSnapshotBase({ cadenciaHoras: 6 })),
    });
    expect(executarCli(['reconciliar', 'snap.json'], memDocAusente.io)).toBe(1);
    expect(memDocAusente.erros.join('\n')).toMatch(/ENOENT/i);

    // Padrão sem cadência válida -> exit 1 sem fallback silencioso nem reconciliar/escrever.
    const memDocSemCadencia = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': docSemCadencia,
      'snap.json': JSON.stringify(criarSnapshotBase({ cadenciaHoras: 6 })),
    });
    expect(executarCli(['reconciliar', 'snap.json'], memDocSemCadencia.io)).toBe(1);
    expect(memDocSemCadencia.erros.join('\n')).toMatch(/cadencia-ausente|Cadência.*ausente/i);
    expect(memDocSemCadencia.saidas).toEqual([]);

    // Padrão com reavaliação vencida ou inválido (ex.: cabeçalho duplicado / dono placeholder) -> exit 1 sem reconciliar nem escrever.
    const memReavaliacaoVencida = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(
        criarSnapshotBase({
          agora: '2026-12-29T12:00:00Z',
          ultimaReconciliacaoEm: '2026-12-29T10:00:00Z',
        }),
      ),
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memReavaliacaoVencida.io,
      ),
    ).toBe(1);
    expect(memReavaliacaoVencida.erros.join('\n')).toMatch(/reavaliacao-vencida/i);
    expect(memReavaliacaoVencida.saidas).toEqual([]);
    expect(memReavaliacaoVencida.arquivos.has('filas.json')).toBe(false);
    expect(memReavaliacaoVencida.arquivos.has('estado.json')).toBe(false);

    const docCabecalhoDuplicado = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 6\nCadência de reconciliação (horas): 12',
    );
    const memCabecalhoDuplicado = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': docCabecalhoDuplicado,
      'snap.json': JSON.stringify(criarSnapshotBase()),
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--estado', 'estado.json'],
        memCabecalhoDuplicado.io,
      ),
    ).toBe(1);
    expect(memCabecalhoDuplicado.erros.join('\n')).toMatch(/campo-cabecalho-duplicado/i);
    expect(memCabecalhoDuplicado.saidas).toEqual([]);
    expect(memCabecalhoDuplicado.arquivos.has('estado.json')).toBe(false);

    // Precedência: snapshot.ultimaReconciliacaoEm prevalece sobre --estado nos dois sentidos.
    const memPrecFresco = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'estado.json': JSON.stringify({ ultimaReconciliacaoEm: '2026-12-10T00:00:00Z' }),
      'snap.json': JSON.stringify(
        criarSnapshotBase({
          agora: '2026-12-14T12:00:00Z',
          ultimaReconciliacaoEm: '2026-12-14T11:00:00Z',
        }),
      ),
    });
    expect(executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memPrecFresco.io)).toBe(
      0,
    );
    const payloadPrecFresco = JSON.parse(memPrecFresco.saidas[2]);
    expect(payloadPrecFresco.devida).toBe(false);
    expect(payloadPrecFresco.okAntes).toBe(true);
    expect(payloadPrecFresco.divergencias).toEqual([]);

    const memPrecAtrasado = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'estado.json': JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T11:30:00Z' }),
      'snap.json': JSON.stringify(
        criarSnapshotBase({
          agora: '2026-12-14T12:00:00Z',
          ultimaReconciliacaoEm: '2026-12-14T01:00:00Z',
        }),
      ),
    });
    expect(
      executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memPrecAtrasado.io),
    ).toBe(0);
    const payloadPrecAtrasado = JSON.parse(memPrecAtrasado.saidas[2]);
    expect(payloadPrecAtrasado.devida).toBe(true);
    expect(payloadPrecAtrasado.okAntes).toBe(false);
    expect(payloadPrecAtrasado.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
    ]);
    expect(payloadPrecAtrasado.okDepois).toBe(true);
  });

  it('--estado grava e sai 0 quando só resta reconciliacao-atrasada ou nada (1ª execução e atrasada comum) e não grava com head divergente', () => {
    const doc2h = FIXTURE_PADRAO_VALIDO.replace(
      'Cadência de reconciliação (horas): 6',
      'Cadência de reconciliação (horas): 2',
    );
    const snapPrimeira = criarSnapshotBase({ agora: '2026-12-14T09:00:00Z' });
    delete snapPrimeira.cadenciaHoras;
    delete snapPrimeira.ultimaReconciliacaoEm;

    // 1ª execução sem estado prévio com outra pendência (head divergente) -> exit 1 e NÃO cria estado.
    const snapPrimeiraDiv = criarSnapshotBase({
      agora: '2026-12-14T09:00:00Z',
      filas: {
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
      },
      prs: [{ number: 700, state: 'open', headSha: SHA_D }],
    });
    delete snapPrimeiraDiv.cadenciaHoras;
    delete snapPrimeiraDiv.ultimaReconciliacaoEm;
    const memPrimeiraDiv = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': doc2h,
      'snap-primeira-div.json': JSON.stringify(snapPrimeiraDiv),
    });
    const codePrimeiraDiv = executarCli(
      ['reconciliar', 'snap-primeira-div.json', '--estado', 'estado.json'],
      memPrimeiraDiv.io,
    );
    expect(codePrimeiraDiv).toBe(1);
    expect(memPrimeiraDiv.arquivos.has('estado.json')).toBe(false);
    const payloadPrimeiraDiv = JSON.parse(memPrimeiraDiv.saidas[2]);
    expect(payloadPrimeiraDiv.okDepois).toBe(false);
    expect(payloadPrimeiraDiv.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
      'fila-merge-head-divergente',
    ]);
    expect(payloadPrimeiraDiv.pendencias.map((p) => p.codigo)).toEqual([
      'fila-merge-head-divergente',
    ]);

    const mem = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': doc2h,
      'snap1.json': JSON.stringify(snapPrimeira),
    });

    // 1ª execução sem estado prévio (só reconciliacao-atrasada) -> exit 0 e GRAVA estado (sem deadlock de bootstrap).
    const code1 = executarCli(['reconciliar', 'snap1.json', '--estado', 'estado.json'], mem.io);
    expect(code1).toBe(0);
    const payload1 = JSON.parse(mem.saidas[2]);
    expect(payload1.devida).toBe(true);
    expect(payload1.ok).toBe(false);
    expect(payload1.okAntes).toBe(false);
    expect(payload1.okDepois).toBe(true);
    expect(payload1.divergencias.map((d) => d.codigo)).toEqual(['reconciliacao-atrasada']);
    expect(payload1.pendencias).toEqual([]);
    expect(mem.arquivos.has('estado.json')).toBe(true);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z',
    });

    // Execução com head divergente persistente às 10:00Z -> pendência bloqueante > 0 -> exit 1 e estado NÃO avança.
    const snapDivergente = criarSnapshotBase({
      agora: '2026-12-14T10:00:00Z',
      filas: {
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
      },
      prs: [{ number: 700, state: 'open', headSha: SHA_D }],
    });
    delete snapDivergente.cadenciaHoras;
    delete snapDivergente.ultimaReconciliacaoEm;
    mem.arquivos.set('snap-div.json', JSON.stringify(snapDivergente));
    mem.saidas.length = 0;

    const codeDiv = executarCli(['reconciliar', 'snap-div.json', '--estado', 'estado.json'], mem.io);
    expect(codeDiv).toBe(1);
    const payloadDiv = JSON.parse(mem.saidas[2]);
    expect(payloadDiv.okDepois).toBe(false);
    expect(payloadDiv.pendencias.map((p) => p.codigo)).toEqual(['fila-merge-head-divergente']);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z',
    });

    // Execução atrasada (> 2h) com head divergente às 12:00Z -> head divergente bloqueia -> exit 1 e estado NÃO avança.
    const snapAtrasadaDiv = { ...snapDivergente, agora: '2026-12-14T12:00:00Z' };
    mem.arquivos.set('snap-atrasada-div.json', JSON.stringify(snapAtrasadaDiv));
    mem.saidas.length = 0;

    const codeAtrasadaDiv = executarCli(
      ['reconciliar', 'snap-atrasada-div.json', '--estado', 'estado.json'],
      mem.io,
    );
    expect(codeAtrasadaDiv).toBe(1);
    const payloadAtrasadaDiv = JSON.parse(mem.saidas[2]);
    expect(payloadAtrasadaDiv.okDepois).toBe(false);
    expect(payloadAtrasadaDiv.divergencias.map((d) => d.codigo)).toEqual([
      'reconciliacao-atrasada',
      'fila-merge-head-divergente',
    ]);
    expect(payloadAtrasadaDiv.pendencias.map((p) => p.codigo)).toEqual([
      'fila-merge-head-divergente',
    ]);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z',
    });

    // Execução atrasada comum às 12:30Z (> 2h desde 09:00Z, sem outras pendências) -> cura atraso -> exit 0 e estado avança.
    const snapAtrasadaComum = criarSnapshotBase({ agora: '2026-12-14T12:30:00Z' });
    delete snapAtrasadaComum.cadenciaHoras;
    delete snapAtrasadaComum.ultimaReconciliacaoEm;
    mem.arquivos.set('snap-atrasada.json', JSON.stringify(snapAtrasadaComum));
    mem.saidas.length = 0;

    const codeAtrasada = executarCli(
      ['reconciliar', 'snap-atrasada.json', '--estado', 'estado.json'],
      mem.io,
    );
    expect(codeAtrasada).toBe(0);
    const payloadAtrasada = JSON.parse(mem.saidas[2]);
    expect(payloadAtrasada.cadenciaHoras).toBe(2);
    expect(payloadAtrasada.devida).toBe(true);
    expect(payloadAtrasada.ok).toBe(false);
    expect(payloadAtrasada.okAntes).toBe(false);
    expect(payloadAtrasada.okDepois).toBe(true);
    expect(payloadAtrasada.divergencias.map((d) => d.codigo)).toEqual(['reconciliacao-atrasada']);
    expect(payloadAtrasada.pendencias).toEqual([]);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:30:00.000Z',
    });

    // Execução limpa em dia às 13:30Z (< 2h desde 12:30Z, 0 divergências) -> exit 0 e estado avança para 13:30Z.
    const snapLimpo = criarSnapshotBase({ agora: '2026-12-14T13:30:00Z' });
    delete snapLimpo.cadenciaHoras;
    delete snapLimpo.ultimaReconciliacaoEm;
    mem.arquivos.set('snap2.json', JSON.stringify(snapLimpo));
    mem.saidas.length = 0;

    const code2 = executarCli(['reconciliar', 'snap2.json', '--estado', 'estado.json'], mem.io);
    expect(code2).toBe(0);
    const payload2 = JSON.parse(mem.saidas[2]);
    expect(payload2.cadenciaHoras).toBe(2);
    expect(payload2.devida).toBe(false);
    expect(payload2.ok).toBe(true);
    expect(payload2.okAntes).toBe(true);
    expect(payload2.okDepois).toBe(true);
    expect(payload2.divergencias).toEqual([]);
    expect(payload2.pendencias).toEqual([]);
    expect(JSON.parse(mem.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T13:30:00.000Z',
    });
  });

  it('via CLI, snapshot incompleto (issues:[] sem completo) preserva item e sai 1; com completo:true remove e sai 0', () => {
    // Cenário exato do chefe: issues: [] sem completo -> preserva, pendência manual, exit 1.
    const snapIncompleto = criarSnapshotBase({
      filas: {
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [],
      },
      issues: [],
      prs: [],
    });

    const memIncompleto = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapIncompleto),
    });
    const codeIncompleto = executarCli(['reconciliar', 'snap.json'], memIncompleto.io);
    expect(codeIncompleto).toBe(1);
    const payloadIncompleto = JSON.parse(memIncompleto.saidas[2]);
    expect(payloadIncompleto.snapshotCompleto).toBe(false);
    expect(payloadIncompleto.okAntes).toBe(false);
    expect(payloadIncompleto.okDepois).toBe(false);
    expect(payloadIncompleto.corrigidas).toEqual([]);
    expect(payloadIncompleto.filasResultantes.issues).toEqual([{ ref: 694, estado: 'despachada' }]);
    expect(payloadIncompleto.pendencias).toHaveLength(1);
    expect(payloadIncompleto.pendencias[0].codigo).toBe('fila-issue-inexistente');
    expect(payloadIncompleto.pendencias[0].detalhe).toMatch(/completude não comprovada/i);

    // Com completo: true -> remove automaticamente, pendências == 0, okDepois: true, exit 0.
    const snapCompleto = { ...snapIncompleto, completo: true };
    const memCompleto = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapCompleto),
    });
    const codeCompleto = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json'],
      memCompleto.io,
    );
    expect(codeCompleto).toBe(0);
    const payloadCompleto = JSON.parse(memCompleto.saidas[2]);
    expect(payloadCompleto.snapshotCompleto).toBe(true);
    expect(payloadCompleto.ok).toBe(false);
    expect(payloadCompleto.okAntes).toBe(false);
    expect(payloadCompleto.okDepois).toBe(true);
    expect(payloadCompleto.pendencias).toEqual([]);
    expect(payloadCompleto.filasResultantes.issues).toEqual([]);
    expect(payloadCompleto.corrigidas).toEqual([
      {
        codigo: 'fila-issue-inexistente',
        fila: 'issues',
        ref: 694,
        acao: 'removido-item-inexistente',
        aplicada: true,
      },
    ]);
    expect(JSON.parse(memCompleto.arquivos.get('filas.json'))).toEqual({
      issues: [],
      merges: [],
    });
  });
});
