import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  ehExecutadoDireto,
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

function criarIoMemoria(
  arquivosIniciais = {},
  { agora = '2026-12-14T12:00:00Z', symlinks = {}, hardlinks = {} } = {},
) {
  let proximoIno = 1;
  let proximoFd = 100;
  const inodes = new Map();
  const entradas = new Map();
  const descritores = new Map();

  const norm = (caminho) => path.resolve(caminho);
  const criarErroFs = (code, msg) => {
    const erro = new Error(`${code}: ${msg}`);
    erro.code = code;
    return erro;
  };
  const criarArquivo = (caminho, conteudo) => {
    const abs = norm(caminho);
    const ino = proximoIno;
    proximoIno += 1;
    inodes.set(ino, { dev: 1, ino, conteudo });
    entradas.set(abs, { tipo: 'arquivo', ino });
  };

  for (const [caminho, conteudo] of Object.entries(arquivosIniciais)) {
    criarArquivo(caminho, conteudo);
  }
  for (const [caminhoLink, destino] of Object.entries(symlinks)) {
    const ino = proximoIno;
    proximoIno += 1;
    entradas.set(norm(caminhoLink), { tipo: 'symlink', destino, ino });
  }
  for (const [caminhoHardlink, alvo] of Object.entries(hardlinks)) {
    const entradaAlvo = entradas.get(norm(alvo));
    if (!entradaAlvo || entradaAlvo.tipo !== 'arquivo') {
      throw new Error(`Alvo de hardlink inexistente no mock: ${alvo}`);
    }
    entradas.set(norm(caminhoHardlink), { tipo: 'arquivo', ino: entradaAlvo.ino });
  }

  const seguirSymlinks = (caminho, { exigirExistencia }) => {
    let atual = norm(caminho);
    for (let saltos = 0; saltos <= 40; saltos += 1) {
      const entrada = entradas.get(atual);
      if (!entrada) {
        if (exigirExistencia) {
          throw criarErroFs('ENOENT', `caminho não encontrado: ${caminho}`);
        }
        return { abs: atual, entrada: null };
      }
      if (entrada.tipo === 'symlink') {
        atual = path.resolve(path.dirname(atual), entrada.destino);
        continue;
      }
      return { abs: atual, entrada };
    }
    throw criarErroFs('ELOOP', `loop de symlink ao resolver: ${caminho}`);
  };

  const arquivos = {
    has: (caminho) => {
      try {
        seguirSymlinks(caminho, { exigirExistencia: true });
        return true;
      } catch {
        return false;
      }
    },
    get: (caminho) => {
      try {
        const { entrada } = seguirSymlinks(caminho, { exigirExistencia: true });
        return inodes.get(entrada.ino)?.conteudo;
      } catch {
        return undefined;
      }
    },
    set: (caminho, conteudo) => {
      const { abs, entrada } = seguirSymlinks(caminho, { exigirExistencia: false });
      if (entrada && entrada.tipo === 'arquivo') {
        inodes.get(entrada.ino).conteudo = conteudo;
      } else {
        criarArquivo(abs, conteudo);
      }
    },
    delete: (caminho) => entradas.delete(norm(caminho)),
    hasEntradaDireta: (caminho) => entradas.has(norm(caminho)),
    listarEntradas: () => [...entradas.keys()],
  };

  const saidas = [];
  const erros = [];

  return {
    arquivos,
    entradas,
    inodes,
    saidas,
    erros,
    io: {
      readFile: (caminho) => {
        const { entrada } = seguirSymlinks(caminho, { exigirExistencia: true });
        return inodes.get(entrada.ino).conteudo;
      },
      writeFile: (caminho, conteudo, opcoes = {}) => {
        const abs = norm(caminho);
        if (opcoes?.flag === 'wx') {
          if (entradas.has(abs)) {
            throw criarErroFs('EEXIST', `arquivo já existe: ${caminho}`);
          }
          criarArquivo(abs, conteudo);
          return;
        }
        // Fiel ao POSIX: writeFile segue symlink (inclusive pendente).
        const { abs: alvoFinal, entrada } = seguirSymlinks(caminho, { exigirExistencia: false });
        if (entrada && entrada.tipo === 'arquivo') {
          inodes.get(entrada.ino).conteudo = conteudo;
        } else {
          criarArquivo(alvoFinal, conteudo);
        }
      },
      openExclusive: (caminho) => {
        const abs = norm(caminho);
        if (entradas.has(abs)) {
          throw criarErroFs('EEXIST', `arquivo já existe: ${caminho}`);
        }
        criarArquivo(abs, '');
        const fd = proximoFd;
        proximoFd += 1;
        descritores.set(fd, { ino: entradas.get(abs).ino, aberto: true });
        return fd;
      },
      writeFd: (fd, conteudo) => {
        const desc = descritores.get(fd);
        if (!desc || !desc.aberto) {
          throw criarErroFs('EBADF', `descritor inválido: ${String(fd)}`);
        }
        inodes.get(desc.ino).conteudo += String(conteudo);
      },
      closeFd: (fd) => {
        const desc = descritores.get(fd);
        if (!desc || !desc.aberto) {
          throw criarErroFs('EBADF', `descritor inválido: ${String(fd)}`);
        }
        desc.aberto = false;
      },
      rename: (origem, destino) => {
        const absOrigem = norm(origem);
        const absDestino = norm(destino);
        const entradaOrigem = entradas.get(absOrigem);
        if (!entradaOrigem) {
          throw criarErroFs('ENOENT', `origem não encontrada no rename: ${origem}`);
        }
        entradas.set(absDestino, entradaOrigem);
        entradas.delete(absOrigem);
      },
      unlink: (caminho) => {
        const abs = norm(caminho);
        if (!entradas.has(abs)) {
          throw criarErroFs('ENOENT', `arquivo não encontrado no unlink: ${caminho}`);
        }
        entradas.delete(abs);
      },
      lstat: (caminho) => {
        const abs = norm(caminho);
        const entrada = entradas.get(abs);
        if (!entrada) {
          throw criarErroFs('ENOENT', `lstat não encontrou: ${caminho}`);
        }
        return {
          dev: 1,
          ino: entrada.ino,
          isSymbolicLink: () => entrada.tipo === 'symlink',
        };
      },
      stat: (caminho) => {
        const { entrada } = seguirSymlinks(caminho, { exigirExistencia: true });
        const inode = inodes.get(entrada.ino);
        let nlink = 0;
        for (const item of entradas.values()) {
          if (item.tipo === 'arquivo' && item.ino === entrada.ino) {
            nlink += 1;
          }
        }
        return {
          dev: inode.dev,
          ino: inode.ino,
          nlink,
          isSymbolicLink: () => false,
        };
      },
      readlink: (caminho) => {
        const abs = norm(caminho);
        const entrada = entradas.get(abs);
        if (!entrada) {
          throw criarErroFs('ENOENT', `readlink não encontrou: ${caminho}`);
        }
        if (entrada.tipo !== 'symlink') {
          throw criarErroFs('EINVAL', `não é symlink: ${caminho}`);
        }
        return entrada.destino;
      },
      realpath: (caminho) => {
        const { abs } = seguirSymlinks(caminho, { exigirExistencia: true });
        return abs;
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

function criarIoEspiaoZeroEscrita(ioBase) {
  let escreveu = false;
  return {
    obterEscreveu: () => escreveu,
    io: {
      ...ioBase,
      writeFile: (caminho, conteudo, opcoes) => {
        escreveu = true;
        return ioBase.writeFile(caminho, conteudo, opcoes);
      },
      openExclusive: (caminho) => {
        escreveu = true;
        return ioBase.openExclusive(caminho);
      },
      writeFd: (fd, conteudo) => {
        escreveu = true;
        return ioBase.writeFd(fd, conteudo);
      },
      rename: (origem, destino) => {
        escreveu = true;
        return ioBase.rename(origem, destino);
      },
      unlink: (caminho) => {
        escreveu = true;
        return ioBase.unlink(caminho);
      },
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

  it('valida o documento real docs/fluxo/padrao-operacional.md por invariantes estruturais e em data derivada do menor prazo aberto', () => {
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
    expect(parsed.secoesProximosPassosInvalidas).toEqual([]);
    expect(parsed.blocoCodigoAberto).toBe(false);
    expect(parsed.cercasIndentadas).toEqual([]);
    expect(parsed.comentarioHtmlAberto).toBe(false);
    expect(parsed.comentariosHtmlInlineAbertos).toEqual([]);
    expect(parsed.temReleitura).toBe(true);
    expect(parsed.passos.length).toBeGreaterThanOrEqual(1);
    expect(parsed.passosMalformados).toEqual([]);
    for (const passo of parsed.passos) {
      expect(typeof passo.texto).toBe('string');
      expect(passo.texto.trim().length).toBeGreaterThan(0);
      expect(typeof passo.dono).toBe('string');
      expect(passo.dono.trim().length).toBeGreaterThan(0);
      expect(passo.prazo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(passo.contagemDono).toBe(1);
      expect(passo.contagemPrazo).toBe(1);
    }

    const prazosAbertos = parsed.passos.filter((p) => !p.concluido).map((p) => p.prazo);
    const [dataReferenciaValida] = [parsed.reavaliacao, ...prazosAbertos].sort();
    expect(validarPadrao(conteudo, { hoje: dataReferenciaValida })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I17: reconhece rótulos formatados (**dono:**, **prazo:**, backticks) no parse e contagem; único aceita e repetido reprova', () => {
    const mdFormatadosValidos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Negrito com dois pontos dentro — **dono:** Russell — **prazo:** 2026-12-20
- [ ] Negrito com dois pontos fora — **dono**: Welder — **prazo**: 2026-12-21
- [ ] Backtick com dois pontos dentro — \`dono:\` Russell — \`prazo:\` 2026-12-22
- [ ] Backtick com dois pontos fora — \`dono\`: Welder — \`prazo\`: 2026-12-23
- [ ] Segmento inteiro em negrito — **dono: Russell** — **prazo: 2026-12-24**
- [ ] Segmento inteiro em backtick — \`dono: Welder\` — \`prazo: 2026-12-25\`
- [ ] Separador hifen com bold - **dono:** **Russell** - **prazo:** 2026-12-26
`;

    const parsedValido = parsePadrao(mdFormatadosValidos);
    expect(parsedValido.passosMalformados).toEqual([]);
    expect(parsedValido.passos).toHaveLength(7);
    expect(parsedValido.passos.map((p) => ({ dono: p.dono, prazo: p.prazo }))).toEqual([
      { dono: 'Russell', prazo: '2026-12-20' },
      { dono: 'Welder', prazo: '2026-12-21' },
      { dono: 'Russell', prazo: '2026-12-22' },
      { dono: 'Welder', prazo: '2026-12-23' },
      { dono: 'Russell', prazo: '2026-12-24' },
      { dono: 'Welder', prazo: '2026-12-25' },
      { dono: '**Russell**', prazo: '2026-12-26' },
    ]);
    for (const passo of parsedValido.passos) {
      expect(passo.contagemDono).toBe(1);
      expect(passo.contagemPrazo).toBe(1);
    }
    expect(validarPadrao(mdFormatadosValidos, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    const mdFormatadosRepetidos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Simples e bold dono — dono: Russell — **dono:** Welder — prazo: 2026-12-20
- [ ] Dois bold dono — **dono:** Russell — **dono**: Welder — **prazo:** 2026-12-20
- [ ] Backtick e bold prazo — **dono:** Russell — \`prazo:\` 2026-12-20 — **prazo:** 2026-12-21
- [ ] Repetido inline com vírgula — **dono:** Russell, \`dono:\` Welder — **prazo:** 2026-12-20
Executar sem marcador — **dono:** Russell — \`prazo\`: 2026-12-20
`;

    const parsedRep = parsePadrao(mdFormatadosRepetidos);
    expect(parsedRep.passos[0].contagemDono).toBe(2);
    expect(parsedRep.passos[1].contagemDono).toBe(2);
    expect(parsedRep.passos[2].contagemPrazo).toBe(2);
    expect(parsedRep.passos[3].contagemDono).toBe(2);
    expect(parsedRep.passosMalformados).toEqual([
      'Executar sem marcador — **dono:** Russell — `prazo`: 2026-12-20',
    ]);

    const resRep = validarPadrao(mdFormatadosRepetidos, { hoje: '2026-12-14' });
    const codigosRep = resRep.problemas.map((p) => p.codigo);
    expect(resRep.ok).toBe(false);
    expect(codigosRep.filter((c) => c === 'passo-campo-repetido')).toHaveLength(4);
    expect(codigosRep.filter((c) => c === 'passo-malformado')).toHaveLength(1);
  });

  it('placeholders variantes (TBD., [TBD], <dono>, Responsável, N/A) reprovam como passo-sem-dono e blocos de código cercados são ignorados pelo parser', () => {
    const mdPlaceholders = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Variante ponto — dono: TBD. — prazo: 2026-12-20
- [ ] Variante colchete — dono: [TBD] — prazo: 2026-12-20
- [ ] Variante angular dono — dono: <dono> — prazo: 2026-12-20
- [ ] Variante angular genérico — dono: <agente> — prazo: 2026-12-20
- [ ] Variante Responsável — dono: Responsável — prazo: 2026-12-20
- [ ] Variante Responsavel sem acento — dono: Responsavel — prazo: 2026-12-20
- [ ] Variante N/A — dono: N/A — prazo: 2026-12-20
- [ ] Variante N/A colchete — dono: [N/A.] — prazo: 2026-12-20
- [ ] Dono real com abreviação — dono: João Jr. — prazo: 2026-12-20
`;

    const resPlaceholders = validarPadrao(mdPlaceholders, { hoje: '2026-12-14' });
    const codigosPlaceholders = resPlaceholders.problemas.map((p) => p.codigo);
    expect(resPlaceholders.ok).toBe(false);
    expect(codigosPlaceholders.filter((c) => c === 'passo-sem-dono')).toHaveLength(8);
    expect(codigosPlaceholders).not.toContain('passo-dono-multiplo');

    // Blocos de código cercados (``` e ~~~ e cercas aninhadas) são ignorados no cabeçalho, seções e passos.
    const mdComBlocosCodigo = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

\`\`\`markdown
Reavaliação: 2020-01-01
Cadência de reconciliação (horas): 999

## Releitura obrigatória no início de ciclo
- [ ] Reler exemplo

## Próximos passos
- [ ] Passo exemplo vencido — dono: TBD — prazo: 2020-01-01
\`\`\`

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

~~~md
## Próximos passos — exemplo inválido
* Item malformado de exemplo — dono: ? — prazo: 2020-01-01
~~~

## Próximos passos

\`\`\`\`markdown
\`\`\`
- [ ] Exemplo aninhado ignorado — dono: TBD — prazo: 2020-01-01
\`\`\`
## Outra seção dentro de bloco de código
\`\`\`\`

- [ ] Passo real válido — dono: Russell — prazo: 2026-12-20
`;

    const parsedBlocos = parsePadrao(mdComBlocosCodigo);
    expect(parsedBlocos.reavaliacao).toBe('2026-12-28');
    expect(parsedBlocos.cadenciaHoras).toBe(6);
    expect(parsedBlocos.contagemReavaliacao).toBe(1);
    expect(parsedBlocos.contagemCadencia).toBe(1);
    expect(parsedBlocos.contagemSecaoReleitura).toBe(1);
    expect(parsedBlocos.contagemSecaoProximosPassos).toBe(1);
    expect(parsedBlocos.secoesProximosPassosInvalidas).toEqual([]);
    expect(parsedBlocos.passosMalformados).toEqual([]);
    expect(parsedBlocos.passos).toHaveLength(1);
    expect(parsedBlocos.passos[0].texto).toBe('Passo real válido');
    expect(validarPadrao(mdComBlocosCodigo, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // Documento cujos campos existem apenas dentro de bloco cercado reprova como ausente.
    const mdSoEmCodigo = `# Exemplo

\`\`\`markdown
Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo apenas em código — dono: Russell — prazo: 2026-12-20
\`\`\`
`;
    const resSoCodigo = validarPadrao(mdSoEmCodigo, { hoje: '2026-12-14' });
    expect(resSoCodigo.ok).toBe(false);
    expect(resSoCodigo.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining([
        'reavaliacao-ausente',
        'cadencia-ausente',
        'releitura-ausente',
        'passos-ausentes',
      ]),
    );
  });

  it('I13: normaliza markdown no dono, exige letra, barra novos placeholders, linhas com dono:/prazo: sem item e variações de título de Próximos passos', () => {
    const mdDonos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Dono markdown TBD — dono: **TBD** — prazo: 2026-12-20
- [ ] Dono backtick TODO — dono: \`TODO\` — prazo: 2026-12-20
- [ ] Dono markdown composto — dono: **\`a definir\`** — prazo: 2026-12-20
- [ ] Dono dupla interrogação — dono: ?? — prazo: 2026-12-20
- [ ] Dono hifen — dono: - — prazo: 2026-12-20
- [ ] Dono reticências — dono: ... — prazo: 2026-12-20
- [ ] Dono ninguém — dono: Ninguém — prazo: 2026-12-20
- [ ] Dono pendente — dono: **pendente** — prazo: 2026-12-20
- [ ] Dono só números — dono: 12345 — prazo: 2026-12-20
- [ ] Dono só emoji — dono: 🤖 — prazo: 2026-12-20
- [ ] Dono nominal válido em negrito — dono: **Russell** — prazo: 2026-12-20
- [ ] Dono nominal válido em backtick — dono: \`Welder\` — prazo: 2026-12-20
Executar sem marcador — dono: Russell — prazo: 2026-12-20
Prazo solto sem item prazo: 2026-12-20
`;

    const resDonos = validarPadrao(mdDonos, { hoje: '2026-12-14' });
    const codigosDonos = resDonos.problemas.map((p) => p.codigo);
    expect(resDonos.ok).toBe(false);
    // 10 donos inválidos/placeholders; **Russell** e `Welder` são válidos.
    expect(codigosDonos.filter((c) => c === 'passo-sem-dono')).toHaveLength(10);
    // 2 linhas sem gramática de item contendo dono:/prazo:.
    expect(codigosDonos.filter((c) => c === 'passo-malformado')).toHaveLength(2);

    const mdTituloH1 = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler sempre.

# Próximos passos
- [ ] Passo sob H1 — dono: Russell — prazo: 2026-12-20
`;
    const resTituloH1 = validarPadrao(mdTituloH1, { hoje: '2026-12-14' });
    expect(resTituloH1.ok).toBe(false);
    expect(resTituloH1.problemas.map((p) => p.codigo)).toContain('secao-malformada');

    const mdTituloFase2 = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler sempre.

## Próximos passos
- [ ] Passo fase 1 — dono: Russell — prazo: 2026-12-20

## Próximos passos — fase 2
- [ ] Passo fase 2 vencido — dono: Welder — prazo: 2026-12-01
`;
    const resFase2 = validarPadrao(mdTituloFase2, { hoje: '2026-12-14' });
    const codigosFase2 = resFase2.problemas.map((p) => p.codigo);
    expect(resFase2.ok).toBe(false);
    expect(codigosFase2).toContain('secao-duplicada');
    expect(codigosFase2).toContain('secao-malformada');
    expect(codigosFase2).toContain('passo-vencido');
  });

  it('I19: normaliza placeholders iterativamente até estabilizar ([TBD]., (pendente)., [a definir].) preservando João Jr.', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Caso colchete ponto — dono: [TBD]. — prazo: 2026-12-20
- [ ] Caso parentese ponto — dono: (pendente). — prazo: 2026-12-20
- [ ] Caso a definir ponto — dono: [a definir]. — prazo: 2026-12-20
- [ ] Caso aninhado — dono: ([TBD].). — prazo: 2026-12-20
- [ ] Caso aspas colchete — dono: "[N/A.]" — prazo: 2026-12-20
- [ ] Caso angular ponto — dono: <agente>. — prazo: 2026-12-20
- [ ] Nome abreviado válido — dono: João Jr. — prazo: 2026-12-20
`;

    const res = validarPadrao(md, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);
    expect(res.ok).toBe(false);
    expect(codigos.filter((c) => c === 'passo-sem-dono')).toHaveLength(6);
    expect(res.problemas.some((p) => p.detalhe.includes('João Jr.'))).toBe(false);

    const mdJoaoJr = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Nome abreviado válido — dono: João Jr. — prazo: 2026-12-20
`;
    expect(validarPadrao(mdJoaoJr, { hoje: '2026-12-14' })).toEqual({ ok: true, problemas: [] });
  });

  it('I20: normalização de placeholder inclui envolturas markdown (* _ ~ `) no ciclo até estabilizar; João Jr. passa', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Italico colchete ponto — dono: [*TBD*]. — prazo: 2026-12-20
- [ ] Underline colchete ponto — dono: [_pendente_]. — prazo: 2026-12-20
- [ ] Tachado colchete ponto — dono: [~~a definir~~]. — prazo: 2026-12-20
- [ ] Backtick colchete ponto — dono: [\`a definir\`]. — prazo: 2026-12-20
- [ ] Aninhado negrito colchete underline — dono: **[_pendente_]** — prazo: 2026-12-20
- [ ] Aninhado parentese colchete tachado — dono: ([~~TODO~~].). — prazo: 2026-12-20
- [ ] Template angular com asteriscos e ponto — dono: *<agente>*. — prazo: 2026-12-20
- [ ] Nome abreviado válido — dono: João Jr. — prazo: 2026-12-20
`;

    const res = validarPadrao(md, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);
    expect(res.ok).toBe(false);
    expect(codigos.filter((c) => c === 'passo-sem-dono')).toHaveLength(7);
    expect(res.problemas.some((p) => p.detalhe.includes('João Jr.'))).toBe(false);

    const mdJoaoJr = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Nome abreviado válido — dono: João Jr. — prazo: 2026-12-20
`;
    expect(validarPadrao(mdJoaoJr, { hoje: '2026-12-14' })).toEqual({ ok: true, problemas: [] });
  });

  it('I21/I-D: qualquer linha cerca indentada (/^[ \\t]+(`{3,}|~{3,})/) em qualquer estado reprova com cerca-indentada (validarPadrao e resolverCadencia)', () => {
    const cabecalhoValido = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
`;

    // Exemplo 1: fechamento indentado com 2 blocos (bloco 1 fecha indentado; bloco 2 abre com info string e fecha na col 0 -> blocoCodigoAberto=false, mas reprova com cerca-indentada).
    const mdFechamento2Blocos = `${cabecalhoValido}
\`\`\`
bloco 1
  \`\`\`
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
\`\`\`markdown
bloco 2
\`\`\`
`;
    const parsedFech2 = parsePadrao(mdFechamento2Blocos);
    expect(parsedFech2.cercasIndentadas).toHaveLength(1);
    const resFech2 = validarPadrao(mdFechamento2Blocos, { hoje: '2026-12-14' });
    expect(resFech2.ok).toBe(false);
    expect(resFech2.problemas.map((p) => p.codigo)).toContain('cerca-indentada');
    expect(() => resolverCadencia({}, mdFechamento2Blocos)).toThrow(/cerca-indentada/i);

    // Exemplo 1 — ordem inversa (bloco 1 válido na coluna 0, bloco 2 com fechamento indentado).
    const mdFechamento2BlocosInverso = `${cabecalhoValido}
\`\`\`markdown
bloco 1
\`\`\`
- [ ] Outro passo válido — dono: Welder — prazo: 2026-12-21
\`\`\`
bloco 2
  \`\`\`
`;
    const parsedFech2Inv = parsePadrao(mdFechamento2BlocosInverso);
    expect(parsedFech2Inv.cercasIndentadas).toHaveLength(1);
    const resFech2Inv = validarPadrao(mdFechamento2BlocosInverso, { hoje: '2026-12-14' });
    expect(resFech2Inv.ok).toBe(false);
    expect(resFech2Inv.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['cerca-indentada', 'bloco-codigo-aberto']),
    );
    expect(() => resolverCadencia({}, mdFechamento2BlocosInverso)).toThrow(/cerca-indentada/i);

    // Exemplo 2: abertura indentada mista (abertura indentada + fechamento col 0 + passo + cerca col 0 -> blocoCodigoAberto=false, mas reprova com cerca-indentada).
    const mdAberturaMista = `${cabecalhoValido}
  \`\`\`
bloco 1
\`\`\`
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
\`\`\`
`;
    const parsedAbMista = parsePadrao(mdAberturaMista);
    expect(parsedAbMista.cercasIndentadas).toHaveLength(1);
    const resAbMista = validarPadrao(mdAberturaMista, { hoje: '2026-12-14' });
    expect(resAbMista.ok).toBe(false);
    expect(resAbMista.problemas.map((p) => p.codigo)).toContain('cerca-indentada');
    expect(() => resolverCadencia({}, mdAberturaMista)).toThrow(/cerca-indentada/i);

    // Exemplo 2 — ordem inversa (cerca col 0 primeiro, depois abertura indentada mista com tab e til).
    const mdAberturaMistaInversa = `${cabecalhoValido}
\`\`\`
bloco 1
\`\`\`
\t~~~md
bloco 2
~~~
`;
    const parsedAbMistaInv = parsePadrao(mdAberturaMistaInversa);
    expect(parsedAbMistaInv.cercasIndentadas).toHaveLength(1);
    const resAbMistaInv = validarPadrao(mdAberturaMistaInversa, { hoje: '2026-12-14' });
    expect(resAbMistaInv.ok).toBe(false);
    expect(resAbMistaInv.problemas.map((p) => p.codigo)).toContain('cerca-indentada');
    expect(() => resolverCadencia({}, mdAberturaMistaInversa)).toThrow(/cerca-indentada/i);

    // Cerca indentada dentro de comentário HTML também reprova (qualquer estado).
    const mdIndentadaEmComentario = `${cabecalhoValido}
<!--
  ~~~
-->
`;
    expect(parsePadrao(mdIndentadaEmComentario).cercasIndentadas).toHaveLength(1);
    expect(
      validarPadrao(mdIndentadaEmComentario, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
    ).toContain('cerca-indentada');
    expect(() => resolverCadencia({}, mdIndentadaEmComentario)).toThrow(/cerca-indentada/i);
  });

  it('comentário HTML multilinha e single-line são ignorados como bloco; aberto no EOF reprova (comentario-html-aberto)', () => {
    const mdComComentarios = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

<!--
Reavaliação: 2020-01-01
Cadência de reconciliação (horas): 999

## Releitura obrigatória no início de ciclo
- [ ] Reler comentado

## Próximos passos
- [ ] Passo comentado vencido — dono: TBD — prazo: 2020-01-01
\`\`\`markdown
bloco dentro de comentário sem fechar
-->

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
<!-- - [ ] Passo single-line comentado — dono: TBD — prazo: 2020-01-01 -->
- [ ] Passo real válido — dono: Russell — prazo: 2026-12-20 <!-- nota inline -->
\`\`\`html
<!-- exemplo não fechado dentro de código cercado não abre comentário
\`\`\`
`;
    const parsedCom = parsePadrao(mdComComentarios);
    expect(parsedCom.comentarioHtmlAberto).toBe(false);
    expect(parsedCom.blocoCodigoAberto).toBe(false);
    expect(parsedCom.cercasIndentadas).toEqual([]);
    expect(parsedCom.reavaliacao).toBe('2026-12-28');
    expect(parsedCom.cadenciaHoras).toBe(6);
    expect(parsedCom.contagemReavaliacao).toBe(1);
    expect(parsedCom.contagemCadencia).toBe(1);
    expect(parsedCom.passos).toHaveLength(1);
    expect(parsedCom.passos[0].texto).toBe('Passo real válido');
    expect(validarPadrao(mdComComentarios, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
    expect(resolverCadencia({}, mdComComentarios)).toBe(6);

    // Conteúdo após "-->" na mesma linha volta a ser validado normalmente.
    const mdAposFechamento = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
<!-- comentário
--> - [ ] Passo visível vencido — dono: TBD — prazo: 2020-01-01
`;
    const resApos = validarPadrao(mdAposFechamento, { hoje: '2026-12-14' });
    expect(resApos.ok).toBe(false);
    expect(resApos.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
    );

    // Documento cujos campos só existem dentro de comentário HTML reprova como ausentes.
    const mdSoEmComentario = `# Exemplo

<!--
Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo só comentado — dono: Russell — prazo: 2026-12-20
-->
`;
    const resSoCom = validarPadrao(mdSoEmComentario, { hoje: '2026-12-14' });
    expect(resSoCom.ok).toBe(false);
    expect(resSoCom.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining([
        'reavaliacao-ausente',
        'cadencia-ausente',
        'releitura-ausente',
        'passos-ausentes',
      ]),
    );

    // Comentário HTML aberto no EOF reprova fail-closed em validarPadrao e lança em resolverCadencia.
    const mdComentarioAberto = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

<!--
- [ ] Passo escondido sem fechar comentário — dono: TBD — prazo: 2020-01-01
`;
    expect(parsePadrao(mdComentarioAberto).comentarioHtmlAberto).toBe(true);
    const resAberto = validarPadrao(mdComentarioAberto, { hoje: '2026-12-14' });
    expect(resAberto.ok).toBe(false);
    expect(resAberto.problemas.map((p) => p.codigo)).toContain('comentario-html-aberto');
    expect(() => resolverCadencia({}, mdComentarioAberto)).toThrow(/comentario-html-aberto/i);
  });

  it('I-D cerca fail-closed: cerca aberta no EOF reprova (bloco-codigo-aberto), cerca indentada (>=1 espaço) não oculta passo visível e coluna 0 continua ok', () => {
    // Cerca aberta no EOF com ``` e com ~~~ reprova com bloco-codigo-aberto.
    for (const cerca of ['```markdown', '~~~md']) {
      const mdAberta = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

${cerca}
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(mdAberta);
      expect(parsed.blocoCodigoAberto).toBe(true);
      const res = validarPadrao(mdAberta, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toContain('bloco-codigo-aberto');
      expect(() => resolverCadencia({}, mdAberta)).toThrow(/bloco-codigo-aberto|fechamento/i);
    }

    // Fechamento indentado não fecha cerca aberta na coluna 0 -> fail-closed (bloco-codigo-aberto).
    const mdFechamentoIndentado = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

\`\`\`
exemplo
  \`\`\`
`;
    expect(parsePadrao(mdFechamentoIndentado).blocoCodigoAberto).toBe(true);
    expect(parsePadrao(mdFechamentoIndentado).cercasIndentadas).toHaveLength(1);
    expect(
      validarPadrao(mdFechamentoIndentado, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
    ).toEqual(expect.arrayContaining(['bloco-codigo-aberto', 'cerca-indentada']));

    // Exemplo do voto: abertura de cerca com indentação >= 1 espaço (1, 2 ou 4 espaços) NÃO é cerca; passo visível continua validado e reprova com cerca-indentada.
    for (const indent of [' ', '  ', '    ']) {
      const mdIndentado = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
${indent}\`\`\`
- [ ] Passo visível vencido — dono: TBD — prazo: 2020-01-01
${indent}\`\`\`
`;
      const parsedInd = parsePadrao(mdIndentado);
      expect(parsedInd.blocoCodigoAberto).toBe(false);
      expect(parsedInd.cercasIndentadas).toHaveLength(2);
      expect(parsedInd.passos).toHaveLength(2);
      const resInd = validarPadrao(mdIndentado, { hoje: '2026-12-14' });
      expect(resInd.ok).toBe(false);
      const codigosInd = resInd.problemas.map((p) => p.codigo);
      expect(codigosInd).toContain('cerca-indentada');
      expect(codigosInd).toContain('passo-sem-dono');
      expect(codigosInd).toContain('passo-vencido');
      expect(() => resolverCadencia({}, mdIndentado)).toThrow(/cerca-indentada/i);
    }

    // Fixture coluna 0 continua ok.
    const mdColunaZero = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
\`\`\`markdown
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`
- [ ] Passo real — dono: Russell — prazo: 2026-12-20
`;
    expect(parsePadrao(mdColunaZero).blocoCodigoAberto).toBe(false);
    expect(validarPadrao(mdColunaZero, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('fronteira regex dono/prazo inline via (?<![\\p{L}\\p{N}]) reprova {dono: Welder}, <dono: Welder>, [, ", \', / e > sem falso positivo em palavras', () => {
    const md = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Segundo dono colchete — dono: Russell [dono: Welder] — prazo: 2026-12-20
- [ ] Segundo dono aspas duplas — dono: Russell "dono: Welder" — prazo: 2026-12-20
- [ ] Segundo dono aspas simples — dono: Russell 'dono: Welder' — prazo: 2026-12-20
- [ ] Segundo dono barra — dono: Russell/dono: Welder — prazo: 2026-12-20
- [ ] Segundo dono maior — dono: Russell >dono: Welder — prazo: 2026-12-20
- [ ] Segundo dono chaves — dono: Russell {dono: Welder} — prazo: 2026-12-20
- [ ] Segundo dono angular — dono: Russell <dono: Welder> — prazo: 2026-12-20
- [ ] Segundo prazo colchete — dono: Russell — prazo: 2026-12-20 [prazo: 2026-12-25]
- [ ] Segundo prazo chaves — dono: Russell — prazo: 2026-12-20 {prazo: 2026-12-25}
- [ ] Segundo prazo angular — dono: Russell — prazo: 2026-12-20 <prazo: 2026-12-25>
>dono: Russell — prazo: 2026-12-20
`;

    const parsed = parsePadrao(md);
    expect(parsed.passos[0].contagemDono).toBe(2);
    expect(parsed.passos[1].contagemDono).toBe(2);
    expect(parsed.passos[2].contagemDono).toBe(2);
    expect(parsed.passos[3].contagemDono).toBe(2);
    expect(parsed.passos[4].contagemDono).toBe(2);
    expect(parsed.passos[5].contagemDono).toBe(2);
    expect(parsed.passos[6].contagemDono).toBe(2);
    expect(parsed.passos[7].contagemPrazo).toBe(2);
    expect(parsed.passos[8].contagemPrazo).toBe(2);
    expect(parsed.passos[9].contagemPrazo).toBe(2);
    expect(parsed.passosMalformados).toEqual(['>dono: Russell — prazo: 2026-12-20']);

    const res = validarPadrao(md, { hoje: '2026-12-14' });
    const codigos = res.problemas.map((p) => p.codigo);
    expect(res.ok).toBe(false);
    expect(codigos.filter((c) => c === 'passo-campo-repetido')).toHaveLength(10);
    expect(codigos.filter((c) => c === 'passo-malformado')).toHaveLength(1);

    // Palavras contendo "dono:" ou "prazo:" precedido por letra/dígito não geram falso positivo.
    const mdSemFalsoPositivo = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Tratar abandono: revisar subprazo: 2 dias e 123dono: ok — dono: Russell — prazo: 2026-12-20
`;
    const parsedOk = parsePadrao(mdSemFalsoPositivo);
    expect(parsedOk.passos[0].contagemDono).toBe(1);
    expect(parsedOk.passos[0].contagemPrazo).toBe(1);
    expect(validarPadrao(mdSemFalsoPositivo, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I22: conjunção formatada em markdown reprova dono múltiplo (*e*, _ou_, ~~and~~) sem quebrar nomes com hífen', () => {
    const mdMultiplosFormatados = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Italico e — dono: Russell *e* Welder — prazo: 2026-12-20
- [ ] Underline ou — dono: Russell _ou_ Welder — prazo: 2026-12-20
- [ ] Tachado and — dono: Russell ~~and~~ Welder — prazo: 2026-12-20
- [ ] Duplo underline e — dono: Russell __e__ Welder — prazo: 2026-12-20
- [ ] Negrito italico e — dono: Russell ***e*** Welder — prazo: 2026-12-20
- [ ] Combinado ou — dono: Russell *_ou_* Welder — prazo: 2026-12-20
- [ ] Nomes em negrito com e italico — dono: **Russell** *e* **Welder** — prazo: 2026-12-20
- [ ] Enfase assimetrica — dono: Russell *e Welder* — prazo: 2026-12-20
- [ ] Nome com hifen valido — dono: Ana-Maria — prazo: 2026-12-20
- [ ] Nome composto com hifen — dono: Jean-Luc Picard — prazo: 2026-12-20
- [ ] Agente com hifen — dono: Claude-Code — prazo: 2026-12-20
- [ ] Identificador hifenizado com e — dono: Equipe-e-Ops — prazo: 2026-12-20
`;

    const resMultiplos = validarPadrao(mdMultiplosFormatados, { hoje: '2026-12-14' });
    const codigosMultiplos = resMultiplos.problemas.map((p) => p.codigo);
    expect(resMultiplos.ok).toBe(false);
    expect(codigosMultiplos.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(8);
    expect(codigosMultiplos).not.toContain('passo-sem-dono');
    for (const nomeValido of ['Ana-Maria', 'Jean-Luc Picard', 'Claude-Code', 'Equipe-e-Ops']) {
      expect(resMultiplos.problemas.some((p) => p.detalhe.includes(nomeValido))).toBe(false);
    }

    const mdNomesHifenValidos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Dono Ana-Maria — dono: Ana-Maria — prazo: 2026-12-20
- [ ] Dono Jean-Luc — dono: Jean-Luc Picard — prazo: 2026-12-20
- [ ] Dono Claude-Code — dono: Claude-Code — prazo: 2026-12-20
- [ ] Dono Equipe-e-Ops — dono: Equipe-e-Ops — prazo: 2026-12-20
`;
    expect(validarPadrao(mdNomesHifenValidos, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-F: template angular em qualquer estado intermediário da normalização reprova ([<agente>], "<agente>", (<nome>))', () => {
    const mdTemplates = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Colchete angular — dono: [<agente>] — prazo: 2026-12-20
- [ ] Aspas duplas angular — dono: "<agente>" — prazo: 2026-12-20
- [ ] Parenteses angular — dono: (<nome>) — prazo: 2026-12-20
- [ ] Chaves angular — dono: {<responsavel>} — prazo: 2026-12-20
- [ ] Aspas simples angular — dono: '<agente>' — prazo: 2026-12-20
- [ ] Colchete italico ponto angular — dono: [*<agente>*]. — prazo: 2026-12-20
- [ ] Aninhado tachado angular — dono: ([~~<nome>~~].). — prazo: 2026-12-20
- [ ] Backtick colchete angular — dono: \`[<agente>]\` — prazo: 2026-12-20
- [ ] Negrito angular — dono: **<agente>** — prazo: 2026-12-20
- [ ] Duplo angular — dono: <<agente>> — prazo: 2026-12-20
- [ ] Dono nominal valido — dono: João Jr. — prazo: 2026-12-20
`;

    const resTemplates = validarPadrao(mdTemplates, { hoje: '2026-12-14' });
    const codigosTemplates = resTemplates.problemas.map((p) => p.codigo);
    expect(resTemplates.ok).toBe(false);
    expect(codigosTemplates.filter((c) => c === 'passo-sem-dono')).toHaveLength(10);
    expect(resTemplates.problemas.some((p) => p.detalhe.includes('João Jr.'))).toBe(false);
  });

  it('I23/I-E: comentário HTML fail-closed (bloco só abre com ^ {0,3}<!--; inline/código inline sem --> reprova; código inline protege abertura)', () => {
    const baseValida = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
`;

    // 1) Bloco aberto com 0 a 3 espaços (ex.: 3 espaços) e fechado com --> real é válido.
    const mdBloco3Espacos = `${baseValida}
   <!--
   - [ ] Passo comentado com 3 espaços — dono: TBD — prazo: 2020-01-01
   -->
`;
    const parsed3Esp = parsePadrao(mdBloco3Espacos);
    expect(parsed3Esp.comentarioHtmlAberto).toBe(false);
    expect(parsed3Esp.comentariosHtmlInlineAbertos).toEqual([]);
    expect(validarPadrao(mdBloco3Espacos, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // 2) Exemplo chefe+voto: 4 espaços ou tab antes de <!-- NÃO abre bloco multilinha -> reprova comentario-html-inline-aberto e passo vencido segue visível.
    for (const indentInvalido of ['    ', '\t']) {
      const mdIndentInvalido = `${baseValida}
${indentInvalido}<!-- tenta abrir bloco com indentação inválida
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
-->
`;
      const parsedInd = parsePadrao(mdIndentInvalido);
      expect(parsedInd.comentarioHtmlAberto).toBe(false);
      expect(parsedInd.comentariosHtmlInlineAbertos).toHaveLength(1);
      const resInd = validarPadrao(mdIndentInvalido, { hoje: '2026-12-14' });
      expect(resInd.ok).toBe(false);
      expect(resInd.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining(['comentario-html-inline-aberto', 'passo-sem-dono', 'passo-vencido']),
      );
      expect(() => resolverCadencia({}, mdIndentInvalido)).toThrow(/comentario-html-inline-aberto/i);
    }

    // 3) Exemplo chefe+voto: <!-- no meio da linha sem --> na mesma linha NÃO abre bloco multilinha -> passo vencido segue visível e reprova.
    const mdMeioLinhaComPasso = `${baseValida}
Texto no meio da linha <!-- tenta abrir bloco
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
-->
`;
    const parsedMeio = parsePadrao(mdMeioLinhaComPasso);
    expect(parsedMeio.comentarioHtmlAberto).toBe(false);
    expect(parsedMeio.comentariosHtmlInlineAbertos).toHaveLength(1);
    const resMeio = validarPadrao(mdMeioLinhaComPasso, { hoje: '2026-12-14' });
    expect(resMeio.ok).toBe(false);
    expect(resMeio.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['comentario-html-inline-aberto', 'passo-sem-dono', 'passo-vencido']),
    );
    expect(() => resolverCadencia({}, mdMeioLinhaComPasso)).toThrow(/comentario-html-inline-aberto/i);

    // Mesmo sem passo vencido depois, <!-- no meio da linha sem --> na mesma linha reprova fail-closed.
    const mdMeioLinhaSoTexto = `${baseValida}
Nota qualquer <!-- aberto no meio da linha
-->
`;
    const resMeioTexto = validarPadrao(mdMeioLinhaSoTexto, { hoje: '2026-12-14' });
    expect(resMeioTexto.ok).toBe(false);
    expect(resMeioTexto.problemas.map((p) => p.codigo)).toContain('comentario-html-inline-aberto');
    expect(() => resolverCadencia({}, mdMeioLinhaSoTexto)).toThrow(/comentario-html-inline-aberto/i);

    // 4) Exemplo chefe+voto: `<!--` em código inline sem --> na mesma linha NÃO abre bloco, NÃO esconde passo vencido e reprova fail-closed.
    const mdCodigoInlineAbertoComPasso = `${baseValida}
Prosa explicando que \`<!--\` abre comentário HTML.
- [ ] Passo escondido vencido — dono: TBD — prazo: 2020-01-01
Prosa explicando que \`-->\` fecha comentário HTML.
`;
    const parsedCodAberto = parsePadrao(mdCodigoInlineAbertoComPasso);
    expect(parsedCodAberto.comentarioHtmlAberto).toBe(false);
    expect(parsedCodAberto.comentariosHtmlInlineAbertos).toHaveLength(1);
    const resCodAberto = validarPadrao(mdCodigoInlineAbertoComPasso, { hoje: '2026-12-14' });
    expect(resCodAberto.ok).toBe(false);
    expect(resCodAberto.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['comentario-html-inline-aberto', 'passo-sem-dono', 'passo-vencido']),
    );
    expect(() => resolverCadencia({}, mdCodigoInlineAbertoComPasso)).toThrow(
      /comentario-html-inline-aberto/i,
    );

    // Mesmo só prosa com `<!--` sem `-->` na mesma linha reprova fail-closed.
    const mdCodigoInlineSoProsa = `${baseValida}
Evite deixar \`<!--\` aberto no documento.
`;
    const resCodProsa = validarPadrao(mdCodigoInlineSoProsa, { hoje: '2026-12-14' });
    expect(resCodProsa.ok).toBe(false);
    expect(resCodProsa.problemas.map((p) => p.codigo)).toContain('comentario-html-inline-aberto');
    expect(() => resolverCadencia({}, mdCodigoInlineSoProsa)).toThrow(
      /comentario-html-inline-aberto/i,
    );

    // 5) Delimitador em código inline na mesma linha NÃO abre comentário nem oculta campos entre `<!--` e `-->`.
    const mdCodigoInlineMesmaLinhaOcultando = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo com codigo inline — dono: Russell — prazo: 2026-12-20 \`<!--\` — dono: Welder \`-->\`
`;
    const parsedCodMesma = parsePadrao(mdCodigoInlineMesmaLinhaOcultando);
    expect(parsedCodMesma.comentariosHtmlInlineAbertos).toEqual([]);
    expect(parsedCodMesma.passos[0].contagemDono).toBe(2);
    const resCodMesma = validarPadrao(mdCodigoInlineMesmaLinhaOcultando, { hoje: '2026-12-14' });
    expect(resCodMesma.ok).toBe(false);
    expect(resCodMesma.problemas.map((p) => p.codigo)).toContain('passo-campo-repetido');

    // Prosa válida mencionando `<!-- ... -->` (ou `<!--` e `-->`) na mesma linha continua ok.
    const mdProsaCodigoInlineValida = `${baseValida}
Comentários HTML usam \`<!-- ... -->\` (delimitadores \`<!--\` e \`-->\` na mesma linha).
`;
    expect(validarPadrao(mdProsaCodigoInlineValida, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // 6) I-G: dentro do estado de comentário, qualquer --> fecha (inclusive em crase, alinhado ao bloco HTML tipo 2 do CommonMark).
    const mdBlocoFechaEmCodigoInline = `${baseValida}
<!--
exemplo com \`-->\` em crase fecha bloco
- [ ] Passo visível entre crase e real — dono: TBD — prazo: 2020-01-01
-->
`;
    const parsedFechaBloco = parsePadrao(mdBlocoFechaEmCodigoInline);
    expect(parsedFechaBloco.comentarioHtmlAberto).toBe(false);
    expect(parsedFechaBloco.passos).toHaveLength(2);
    const resFechaBloco = validarPadrao(mdBlocoFechaEmCodigoInline, { hoje: '2026-12-14' });
    expect(resFechaBloco.ok).toBe(false);
    expect(resFechaBloco.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
    );
    expect(resFechaBloco.problemas.map((p) => p.codigo)).not.toContain('comentario-html-aberto');

    // Bloco aberto sem nenhum --> (nem em crase) segue reprovando com comentario-html-aberto.
    const mdBlocoSemFechamentoAlgum = `${baseValida}
<!--
exemplo sem nenhum fechamento até o fim
`;
    expect(parsePadrao(mdBlocoSemFechamentoAlgum).comentarioHtmlAberto).toBe(true);
    expect(
      validarPadrao(mdBlocoSemFechamentoAlgum, { hoje: '2026-12-14' }).problemas.map(
        (p) => p.codigo,
      ),
    ).toContain('comentario-html-aberto');
    expect(() => resolverCadencia({}, mdBlocoSemFechamentoAlgum)).toThrow(
      /comentario-html-aberto/i,
    );
  });

  it('I-G: dentro de comentário HTML qualquer --> fecha (inclusive em crase) e expõe passo visível seguinte; código inline só protege abertura', () => {
    const baseValida = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
`;

    // I59: o delimitador do bloco é o de Markdown, inclusive dentro de crases.
    const oculto = baseValida + '\n<!--\n`--!>`\n## Outra\n-->\n';
    const vencido = '- [ ] Exposto — dono: Russell — prazo: 2020-01-01';
    expect(validarPadrao(oculto + vencido, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo))
      .toContain('passo-vencido');
    expect(validarPadrao(baseValida + '\n<!-- --!>\n' + vencido + '\n-->', { hoje: '2026-12-14' }).ok).toBe(true);

    expect(validarPadrao(baseValida + '\n<!-- sem fecho --!>', { hoje: '2026-12-14' }).problemas.map((p) => p.codigo))
      .toContain('comentario-html-aberto');

    // I60: o fecho pode compartilhar hífens com a abertura.
    for (const comentario of ['<!-->', '<!--->', '<!---->', '<!-- nota -->']) {
      const inline = baseValida.replace('Russell', `Russell ${comentario} — dono: Welder <!-- fim -->`);
      expect(parsePadrao(inline).passos[0].contagemDono).toBe(2);
      const bloco = baseValida + '\n   ' + comentario + '\n' + vencido + '\n-->';
      expect(validarPadrao(bloco, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo))
        .toContain('passo-vencido');
      expect(validarPadrao(baseValida + '\n' + comentario + '\nProsa `' + comentario + '`', { hoje: '2026-12-14' }).ok).toBe(true);
    }

    // Positivo (regressão I-G): bloco HTML com `-->` em crase fecha naquela linha e expõe passo visível até o --> real.
    const mdPassoEntreCraseEReal = `${baseValida}
<!--
nota explicando \`-->\` em crase
- [ ] Passo exposto vencido — dono: TBD — prazo: 2020-01-01
-->
`;
    const parsedBloco = parsePadrao(mdPassoEntreCraseEReal);
    expect(parsedBloco.comentarioHtmlAberto).toBe(false);
    expect(parsedBloco.passos.map((p) => p.texto)).toEqual([
      'Passo válido',
      'Passo exposto vencido',
    ]);
    const resBloco = validarPadrao(mdPassoEntreCraseEReal, { hoje: '2026-12-14' });
    expect(resBloco.ok).toBe(false);
    expect(resBloco.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
    );

    // Comentário inline com `-->` em crase também fecha e expõe campo repetido após o fechamento.
    const mdInlineFechaCrase = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo inline — dono: Russell <!-- nota \`-->\` — dono: Welder — prazo: 2026-12-20
`;
    const parsedInline = parsePadrao(mdInlineFechaCrase);
    expect(parsedInline.comentariosHtmlInlineAbertos).toEqual([]);
    expect(parsedInline.passos[0].contagemDono).toBe(2);
    const resInline = validarPadrao(mdInlineFechaCrase, { hoje: '2026-12-14' });
    expect(resInline.ok).toBe(false);
    expect(resInline.problemas.map((p) => p.codigo)).toContain('passo-campo-repetido');

    // Negativo: código inline continua protegendo a abertura (<!--) sem ocultar conteúdo seguinte.
    const mdAberturaEmCrase = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo com abertura em crase — dono: Russell — prazo: 2026-12-20 \`<!--\` — dono: Welder \`-->\`
`;
    expect(parsePadrao(mdAberturaEmCrase).passos[0].contagemDono).toBe(2);
    expect(
      validarPadrao(mdAberturaEmCrase, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
    ).toContain('passo-campo-repetido');

    // Negativo: comentário HTML de bloco normal (sem `-->` prematuro) continua ignorando passo dentro dele.
    const mdBlocoRealNormal = `${baseValida}
<!--
- [ ] Passo realmente comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(validarPadrao(mdBlocoRealNormal, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I25 + M1: rejeita múltiplas menções (@Russell @Welder) e hífen/en-dash com espaços (Russell - Welder / Russell – Welder) preservando nomes compostos, menção única e hifenizados', () => {
    const mdMultiplos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Revisar menções múltiplas — dono: @Russell @Welder — prazo: 2026-12-20
- [ ] Três menções — dono: @Russell @Welder @Claude — prazo: 2026-12-20
- [ ] Menções em negrito — dono: **@Russell** **@Welder** — prazo: 2026-12-20
- [ ] Menções em itálico — dono: *@Russell* *@Welder* — prazo: 2026-12-20
- [ ] Menções com hífen no handle — dono: @ana-maria @joao-silva — prazo: 2026-12-20
- [ ] Hífen com espaços — dono: Russell - Welder — prazo: 2026-12-20
- [ ] En-dash com espaços — dono: Russell – Welder — prazo: 2026-12-20
- [ ] Hífen formatado com espaços — dono: Russell *-* Welder — prazo: 2026-12-20
`;
    const resMultiplos = validarPadrao(mdMultiplos, { hoje: '2026-12-14' });
    const codigosMultiplos = resMultiplos.problemas.map((p) => p.codigo);
    expect(resMultiplos.ok).toBe(false);
    expect(codigosMultiplos.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(8);
    expect(codigosMultiplos).not.toContain('passo-sem-dono');

    const mdValidos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Menção única — dono: @Russell — prazo: 2026-12-20
- [ ] Menção única com emoji — dono: ✨ @agy-gemini — prazo: 2026-12-20
- [ ] Nome com sobrenome — dono: Alexandre Souza — prazo: 2026-12-20
- [ ] Nome composto — dono: Maria da Silva — prazo: 2026-12-20
- [ ] Nome hifenizado Ana-Maria — dono: Ana-Maria — prazo: 2026-12-20
- [ ] Nome hifenizado Jean-Luc — dono: Jean-Luc — prazo: 2026-12-20
- [ ] Nome composto hifenizado — dono: Jean-Luc Picard — prazo: 2026-12-20
- [ ] Separador en-dash entre campos – dono: Russell – prazo: 2026-12-20
`;
    expect(validarPadrao(mdValidos, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-H: reconhece títulos setext (===/---) e headings HTML (<h1>–<h6>) com "Próximos passos" como seção malformada/duplicada sem deixar passo escapar', () => {
    const cabecalhoBase = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.
`;

    // 1) Segunda seção setext com === e com --- cria seção duplicada+malformada e valida passo escondido.
    for (const sublinhado of ['===============', '---']) {
      const mdSetextDup = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

Próximos passos
${sublinhado}
- [ ] Passo escondido em setext — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(mdSetextDup);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(mdSetextDup, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // 2) Seção única em formato setext reprova como secao-malformada (sem secao-duplicada).
    const mdSetextUnica = `${cabecalhoBase}
Próximos passos
---
- [ ] Passo sob setext único — dono: Russell — prazo: 2026-12-20
`;
    const resSetextUnica = validarPadrao(mdSetextUnica, { hoje: '2026-12-14' });
    expect(resSetextUnica.ok).toBe(false);
    expect(resSetextUnica.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resSetextUnica.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // 3) Headings HTML <h1>–<h6> criando segunda seção reprovam como duplicada+malformada e validam passo escondido.
    for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
      const mdHtmlDup = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

<${tag}>Próximos passos</${tag}>
- [ ] Passo escondido em ${tag} — dono: TBD — prazo: 2020-01-01
`;
      const parsedHtml = parsePadrao(mdHtmlDup);
      expect(parsedHtml.contagemSecaoProximosPassos).toBe(2);
      expect(parsedHtml.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsedHtml.passos).toHaveLength(2);
      const resHtml = validarPadrao(mdHtmlDup, { hoje: '2026-12-14' });
      expect(resHtml.ok).toBe(false);
      expect(resHtml.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // 4) Heading HTML com atributos, caixa alta, tag interna e multilinha.
    const mdHtmlVariantes = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

<H2 id="extra"><strong>Próximos passos</strong></H2>
- [ ] Passo escondido variante 1 — dono: TBD — prazo: 2020-01-01

<h2>
Próximos passos
</h2>
- [ ] Passo escondido variante 2 — dono: TBD — prazo: 2020-01-01
`;
    const parsedVar = parsePadrao(mdHtmlVariantes);
    expect(parsedVar.contagemSecaoProximosPassos).toBe(3);
    expect(parsedVar.secoesProximosPassosInvalidas).toHaveLength(2);
    expect(parsedVar.passos).toHaveLength(3);
    const resVar = validarPadrao(mdHtmlVariantes, { hoje: '2026-12-14' });
    expect(resVar.ok).toBe(false);
    expect(resVar.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['secao-duplicada', 'secao-malformada', 'passo-vencido']),
    );

    // 5) Negativo: prosa comum mencionando "próximos passos", linha horizontal --- após linha em branco,
    //    setext/HTML de outra seção e exemplos em código/comentário não geram falso positivo.
    const mdSemFalsoPositivo = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Notas
Os próximos passos serão acompanhados na revisão.

---

Notas finais
---

<h2>Referências</h2>

\`\`\`markdown
Próximos passos
===
<h2>Próximos passos</h2>
\`\`\`

<!--
Próximos passos
---
<h2>Próximos passos</h2>
-->
`;
    expect(validarPadrao(mdSemFalsoPositivo, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I27 + menor voto: rejeita dono múltiplo separado por travessão (—/--) sem quebrar separadores legítimos nem nomes compostos/hifenizados', () => {
    const mdTravessaoMultiplo = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Menções com travessão — dono: @Russell — @Welder — prazo: 2026-12-20
- [ ] Nomes com travessão — dono: Russell — Welder — prazo: 2026-12-20
- [ ] Nomes com duplo hífen — dono: Russell -- Welder — prazo: 2026-12-20
- [ ] Travessão sem espaços — dono: Russell—Welder — prazo: 2026-12-20
- [ ] Menções em negrito com travessão — dono: **@Russell** — **@Welder** — prazo: 2026-12-20
- [ ] Ordem prazo antes de dono com travessão — prazo: 2026-12-20 — dono: @Russell — @Welder
`;
    const parsedMultiplo = parsePadrao(mdTravessaoMultiplo);
    expect(parsedMultiplo.passos).toHaveLength(6);
    expect(parsedMultiplo.passos[0].dono).toBe('@Russell — @Welder');
    expect(parsedMultiplo.passos[1].dono).toBe('Russell — Welder');
    expect(parsedMultiplo.passos[2].dono).toBe('Russell -- Welder');
    expect(parsedMultiplo.passos[3].dono).toBe('Russell—Welder');
    expect(parsedMultiplo.passos[4].dono).toBe('**@Russell** — **@Welder**');
    expect(parsedMultiplo.passos[5].dono).toBe('@Russell — @Welder');

    const resMultiplo = validarPadrao(mdTravessaoMultiplo, { hoje: '2026-12-14' });
    const codigosMultiplo = resMultiplo.problemas.map((p) => p.codigo);
    expect(resMultiplo.ok).toBe(false);
    expect(codigosMultiplo.filter((c) => c === 'passo-dono-multiplo')).toHaveLength(6);
    expect(codigosMultiplo).not.toContain('passo-sem-dono');
    expect(codigosMultiplo).not.toContain('passo-sem-prazo');

    // Regressão negativa (casos legítimos): separadores —/–/-- entre descrição/dono/prazo, travessão na descrição e nomes compostos/hifenizados seguem válidos.
    const mdLegitimos = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Revisar PR — fase final — dono: @Russell — prazo: 2026-12-20
- [ ] Separador en-dash – dono: Alexandre Souza – prazo: 2026-12-20
- [ ] Separador duplo hífen -- dono: Ana-Maria -- prazo: 2026-12-20
- [ ] Nome composto hifenizado — dono: Jean-Luc Picard — prazo: 2026-12-20
- [ ] Menção única hifenizada — dono: ✨ @agy-gemini — prazo: 2026-12-20
`;
    const parsedLeg = parsePadrao(mdLegitimos);
    expect(parsedLeg.passos[0].texto).toBe('Revisar PR — fase final');
    expect(parsedLeg.passos[0].dono).toBe('@Russell');
    expect(validarPadrao(mdLegitimos, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-H setext multilinha: reconhece título setext (===/---) em múltiplas linhas como seção malformada/duplicada coletando passos sem falsos positivos', () => {
    const cabecalhoBase = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.
`;

    // Positivo: após outra seção, Próximos\npassos\n=== e Próximos\npassos\n--- coletam passo TBD vencido e reprovam.
    for (const sublinhado of ['===', '---']) {
      const mdSetextMultilinha = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Notas
Texto da nota.

Próximos
passos
${sublinhado}
- [ ] Passo escondido setext multilinha — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(mdSetextMultilinha);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toEqual([`Próximos passos (${sublinhado})`]);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(mdSetextMultilinha, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo: setext multilinha com 3 linhas e entidade HTML sem linha em branco após ATX anterior.
    const mdSetext3Linhas = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Notas
Plano de
Pr&oacute;ximos
passos
===
- [ ] Passo escondido 3 linhas — dono: TBD — prazo: 2020-01-01
`;
    const res3 = validarPadrao(mdSetext3Linhas, { hoje: '2026-12-14' });
    expect(res3.ok).toBe(false);
    expect(res3.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining([
        'secao-duplicada',
        'secao-malformada',
        'passo-sem-dono',
        'passo-vencido',
      ]),
    );

    // Positivo: seção única em setext multilinha reprova como secao-malformada (sem secao-duplicada).
    const mdSetextUnicaMulti = `${cabecalhoBase}
Próximos
passos
---
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnica = validarPadrao(mdSetextUnicaMulti, { hoje: '2026-12-14' });
    expect(resUnica.ok).toBe(false);
    expect(resUnica.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnica.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: prosa multilinha com "próximos\npassos" sem sublinhado (ou separada por linha em branco de ---) e setext multilinha de outra seção após linha em branco não geram falso positivo.
    const mdSetextNegativo = `${cabecalhoBase}
## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

Notas
finais
---
- [ ] Item de notas fora de próximos passos

Os próximos
passos serão acompanhados na revisão.

---
`;
    expect(validarPadrao(mdSetextNegativo, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-H HTML variantes (a)-(d): detecta entidades (HTML e ATX), atributo multilinha, heading dentro de outra tag e título em citação sem falsos positivos em prosa/código/comentário', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Notas
Texto auxiliar.
`;

    // (a) Entidades em HTML e em ATX (&nbsp;, &oacute;, numéricas dec/hex).
    const variantesEntidades = [
      '<h2>Próximos&nbsp;passos</h2>',
      '<h2>Pr&oacute;ximos passos</h2>',
      '<h2>Pr&#243;ximos&#x20;passos</h2>',
      '<h2>Pr&#xF3;ximos&#160;passos</h2>',
      '## Pr&oacute;ximos passos',
      '## Próximos&nbsp;passos',
      '## Pr&#243;ximos passos',
    ];
    for (const titulo of variantesEntidades) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido entidade — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // (b) Atributo multilinha na tag de abertura (<h2\n id="a">Próximos passos</h2>).
    const variantesAtributoMultilinha = [
      '<h2\n id="a">Próximos passos</h2>',
      '<h2\n id="a"\n class="sec">\nPróximos&nbsp;passos\n</h2>',
    ];
    for (const blocoTitulo of variantesAtributoMultilinha) {
      const md = `${baseComOutraSecao}
${blocoTitulo}
- [ ] Passo escondido attr multilinha — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // (c) Heading HTML dentro de outra tag na linha (<div><h2>Próximos passos</h2></div>).
    const variantesDentroDeTag = [
      '<div><h2>Próximos passos</h2></div>',
      '<section class="box"><h3>Próximos&nbsp;passos</h3></section>',
      '<div><h2>Notas</h2><h2>Próximos passos</h2></div>',
    ];
    for (const linhaTitulo of variantesDentroDeTag) {
      const md = `${baseComOutraSecao}
${linhaTitulo}
- [ ] Passo escondido em div — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // (d) Citação (> ## Próximos passos com > - [ ] ... embaixo, aninhada, HTML e setext citados).
    const variantesCitacao = [
      '> ## Próximos passos\n> - [ ] Passo escondido citado — dono: TBD — prazo: 2020-01-01',
      '>> ## Pr&oacute;ximos passos\n>> - [ ] Passo escondido aninhado — dono: TBD — prazo: 2020-01-01',
      '> <h2>Próximos passos</h2>\n> - [ ] Passo escondido HTML citado — dono: TBD — prazo: 2020-01-01',
      '> Próximos\n> passos\n> ===\n> - [ ] Passo escondido setext citado — dono: TBD — prazo: 2020-01-01',
    ];
    for (const blocoCitado of variantesCitacao) {
      const md = `${baseComOutraSecao}
${blocoCitado}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo: seção única em citação reprova como secao-malformada (sem secao-duplicada) e coleta o passo.
    const mdCitacaoUnica = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

> ## Próximos passos
> - [ ] Passo citado único — dono: Russell — prazo: 2026-12-20
`;
    const resCitacaoUnica = validarPadrao(mdCitacaoUnica, { hoje: '2026-12-14' });
    expect(resCitacaoUnica.ok).toBe(false);
    expect(resCitacaoUnica.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resCitacaoUnica.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: menções legítimas em prosa, citação de prosa, código inline, bloco cercado, comentário HTML e headings de outras seções não reprovam.
    const mdNegativoVariantes = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Ajustar estilo da tag \`<h2>\` no cabeçalho — dono: Russell — prazo: 2026-12-20
- [ ] Revisar uso de <h2> no layout — dono: Welder — prazo: 2026-12-21

## Notas
Os próximos passos serão acompanhados na revisão.
> Os próximos passos serão revisados no ciclo seguinte.
Não use \`<h2>Próximos&nbsp;passos</h2>\`, \`<div><h2>Próximos passos</h2></div>\` nem \`## Pr&oacute;ximos passos\`.

<div><h2>Referências</h2></div>
<h2
 id="ref">Refer&ecirc;ncias extras</h2>

\`\`\`markdown
<h2>Próximos&nbsp;passos</h2>
<h2
 id="a">Próximos passos</h2>
<div><h2>Próximos passos</h2></div>
> ## Próximos passos
> - [ ] Passo exemplo — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
<h2>Próximos&nbsp;passos</h2>
<div><h2>Próximos passos</h2></div>
> ## Próximos passos
> - [ ] Passo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(validarPadrao(mdNegativoVariantes, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I28: comentário HTML na linha de ---/=== não fabrica sublinhado setext nem encerra coleta; setext real sem comentário continua encerrando', () => {
    const base = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
`;

    // Positivo: ---<!-- nota -->, ===<!-- nota -->, <!-- nota -->--- e <!-- nota -->=== NÃO encerram a seção; passo TBD vencido continua coletado.
    for (const linhaFalsa of [
      '---<!-- nota -->',
      '===<!-- nota -->',
      '<!-- nota -->---',
      '<!-- nota -->===',
    ]) {
      const md = `${base}
Notas
${linhaFalsa}
- [ ] Passo escondido após comentário — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
      );
    }

    // Negativo 1: mesmo constructo seguido de passo válido coleta ambos os passos e retorna ok:true.
    const mdComentarioComPassoValido = `${base}
Notas
---<!-- nota -->
- [ ] Segundo passo válido — dono: Welder — prazo: 2026-12-21
`;
    expect(parsePadrao(mdComentarioComPassoValido).passos).toHaveLength(2);
    expect(validarPadrao(mdComentarioComPassoValido, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // Negativo 2: sublinhado setext puro (sem comentário) após linha em branco encerra legitimamente a seção.
    for (const subReal of ['---', '===']) {
      const mdSetextReal = `${base}
Notas
${subReal}
- [ ] Item fora de próximos passos
`;
      expect(parsePadrao(mdSetextReal).passos).toHaveLength(1);
      expect(validarPadrao(mdSetextReal, { hoje: '2026-12-14' })).toEqual({
        ok: true,
        problemas: [],
      });
    }
  });

  it('I-H-lazy: continuação preguiçosa (e bloco indentado) dentro de item de lista não fecha a seção nem esconde passo seguinte; encerramento fora de item segue válido', () => {
    const cabecalho = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20`;

    // Positivo 1: continuação preguiçosa imediatamente após item com === ou --- (CommonMark: não é setext).
    for (const sub of ['===', '---']) {
      const mdLazy = `${cabecalho}
Nota
${sub}
- [ ] Passo escondido após continuação preguiçosa — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(mdLazy);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(mdLazy, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
      );
    }

    // Positivo 2: múltiplas linhas de continuação preguiçosa + === e setext indentado dentro do item após linha em branco.
    const mdLazyMulti = `${cabecalho}
Linha 1 da nota
Linha 2 da nota
===
- [ ] Passo escondido multi-lazy — dono: TBD — prazo: 2020-01-01
`;
    expect(parsePadrao(mdLazyMulti).passos).toHaveLength(2);
    expect(
      validarPadrao(mdLazyMulti, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
    ).toEqual(expect.arrayContaining(['passo-sem-dono', 'passo-vencido']));

    const mdIndentadoNoItem = `${cabecalho}

  Nota indentada no item
  ---
- [ ] Passo escondido após setext no item — dono: TBD — prazo: 2020-01-01
`;
    expect(parsePadrao(mdIndentadoNoItem).passos).toHaveLength(2);
    expect(
      validarPadrao(mdIndentadoNoItem, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo),
    ).toEqual(expect.arrayContaining(['passo-sem-dono', 'passo-vencido']));

    // Negativo 1: continuação preguiçosa seguida de outro passo válido coleta ambos e retorna ok:true.
    const mdLazyValido = `${cabecalho}
Nota
===
- [ ] Segundo passo válido — dono: Welder — prazo: 2026-12-21
`;
    expect(parsePadrao(mdLazyValido).passos).toHaveLength(2);
    expect(validarPadrao(mdLazyValido, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // Negativo 2: encerramento legítimo por setext fora de item (após linha em branco na coluna 0) ou heading ATX preserva ok:true.
    for (const encerramento of ['\nNota\n---', '\nNota\n===', '## Aceite e evidência']) {
      const mdForaDeItem = `${cabecalho}
${encerramento}
- [ ] Item fora de próximos passos
`;
      expect(parsePadrao(mdForaDeItem).passos).toHaveLength(1);
      expect(validarPadrao(mdForaDeItem, { hoje: '2026-12-14' })).toEqual({
        ok: true,
        problemas: [],
      });
    }
  });

  it('I29: decodifica entidades nomeadas case-insensitive e HTML5 (&NonBreakingSpace;, &NBSP;, &Oacute;) em ATX/HTML/setext sem decodificar entidade desconhecida', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: variantes de caixa e entidades HTML5 de espaço/invisíveis em ATX, HTML e setext.
    const variantesEntidadesI29 = [
      '## Próximos&NonBreakingSpace;passos',
      '## Próximos&NBSP;passos',
      '## Pr&Oacute;ximos passos',
      '## Pr&oacute;ximos&ThinSpace;passos',
      '## Pr&ZeroWidthSpace;óximos&emsp13;passos',
      '<h2>Próximos&NonBreakingSpace;passos</h2>',
      '<h2>Pr&Oacute;ximos&NBSP;passos</h2>',
      'Próximos&NonBreakingSpace;passos\n===',
      'Pr&Oacute;ximos&NBSP;passos\n---',
    ];
    for (const titulo of variantesEntidadesI29) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I29 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: entidade desconhecida não fabrica seção; entidades em prosa, código inline, bloco cercado e comentário seguem legítimas.
    const mdNegativoI29 = `${baseComOutraSecao}
## Próximos&EntidadeDesconhecida;passos
- [ ] Item fora de próximos passos

Os próximos&NonBreakingSpace;passos e Pr&Oacute;ximos passos em prosa seguem válidos.
Não usar \`## Próximos&NonBreakingSpace;passos\` nem \`<h2>Pr&Oacute;ximos&NBSP;passos</h2>\`.

\`\`\`markdown
## Próximos&NonBreakingSpace;passos
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## Próximos&NonBreakingSpace;passos
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoI29).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI29, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I30: tag de abertura HTML fechando ">" em linha própria (<h2\\n>Próximos passos</h2>) reprova e coleta passos sem quebrar citação nem prosa com ">"', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: '<h2\n>Próximos passos</h2>' e variantes (indentado, com atributo, corpo multilinha, citado).
    const variantesI30 = [
      '<h2\n>Próximos passos</h2>\n- [ ] Passo escondido I30 — dono: TBD — prazo: 2020-01-01',
      '<h2\n  >Próximos passos</h2>\n- [ ] Passo escondido I30 indent — dono: TBD — prazo: 2020-01-01',
      '<h2\n id="x"\n>Próximos passos</h2>\n- [ ] Passo escondido I30 attr — dono: TBD — prazo: 2020-01-01',
      '<h2 title="a > b"\n>Próximos passos</h2>\n- [ ] Passo escondido I30 aspas — dono: TBD — prazo: 2020-01-01',
      '<h2\n>\nPróximos passos\n</h2>\n- [ ] Passo escondido I30 corpo — dono: TBD — prazo: 2020-01-01',
      '> <h2\n> >Próximos passos</h2>\n> - [ ] Passo escondido I30 citado — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesI30) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): reprova como secao-malformada sem secao-duplicada e coleta passo.
    const mdUnicaI30 = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

<h2
>Próximos passos</h2>
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaI30 = validarPadrao(mdUnicaI30, { hoje: '2026-12-14' });
    expect(resUnicaI30.ok).toBe(false);
    expect(resUnicaI30.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaI30.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: citação de prosa comum, expressão com '>' e '<h2\n>Outra seção</h2>' seguem válidos; '> ## Próximos passos' segue reprovado.
    const mdNegativoI30 = `${baseComOutraSecao}
<h2
>Referências extras</h2>
- [ ] Item fora de próximos passos

> Os próximos passos serão acompanhados na revisão.
Quando a > b, seguir fluxo normal.
`;
    expect(validarPadrao(mdNegativoI30, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    const mdCitacaoAtxI30 = `${baseComOutraSecao}
> ## Próximos passos
> - [ ] Passo citado preservado — dono: TBD — prazo: 2020-01-01
`;
    const resCitacaoAtxI30 = validarPadrao(mdCitacaoAtxI30, { hoje: '2026-12-14' });
    expect(resCitacaoAtxI30.ok).toBe(false);
    expect(resCitacaoAtxI30.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['secao-duplicada', 'secao-malformada', 'passo-sem-dono', 'passo-vencido']),
    );
  });

  it('I31: examina todos os headings HTML consecutivos na mesma linha após fechamento multilinha (incl. texto intermediário) sem falsos positivos', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: segundo/terceiro heading após fechamento multilinha (colado, com conteúdo intermediário, encadeado ou com abertura multilinha).
    const variantesI31 = [
      '<h2>Notas\n</h2><h2>Próximos passos</h2>',
      '<h2>Notas\n</h2> texto intermediário <h2>Próximos passos</h2>',
      '<h2>Notas\n</h2><h3>Referências\n</h3><h2>Próximos passos</h2>',
      '<h2\n>Notas</h2><h2>Próximos passos</h2>',
      '<h2>Notas\n</h2><h2>Próximos\npassos</h2>',
    ];
    for (const bloco of variantesI31) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I31 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: headings consecutivos de outras seções, código inline após fechamento e prosa após fechamento seguem válidos.
    const mdNegativoI31 = `${baseComOutraSecao}
<h2>Notas
</h2><h2>Referências</h2>
- [ ] Item fora de próximos passos

<h2>Mais notas
</h2> texto mencionando \`<h2>Próximos passos</h2>\` em código inline.

<h2>Resumo
</h2> os próximos passos seguem na seção oficial.
`;
    expect(parsePadrao(mdNegativoI31).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI31, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I32 / I-H-ênfase: normaliza marcadores de ênfase/tachado/crase em títulos (ATX/setext/HTML) sem falso positivo em prosa nem em identificadores com underscore', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: ATX, setext e HTML com *, **, _, __, ~~ e código inline.
    const variantesEnfase = [
      '## **Próximos** passos',
      '## Próximos *passos*',
      '## _Próximos_ passos',
      '## __Próximos__ passos',
      '## ~~Próximos~~ passos',
      '## `Próximos` passos',
      '## **_Próximos_** *passos*',
      '## Pr**ó**ximos passos',
      '_Próximos_ passos\n===',
      '**Próximos**\n*passos*\n---',
      '~~Próximos~~ passos\n===',
      '<h2>**Próximos** passos</h2>',
      '<h2>_Próximos_ passos</h2>',
      '<h2><b>Próximos</b> *passos*</h2>',
    ];
    for (const titulo of variantesEnfase) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I32 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): título enfatizado reprova como secao-malformada sem secao-duplicada.
    const mdUnicaEnfase = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## **Próximos** passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaEnfase = validarPadrao(mdUnicaEnfase, { hoje: '2026-12-14' });
    expect(resUnicaEnfase.ok).toBe(false);
    expect(resUnicaEnfase.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaEnfase.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: prosa com ênfase sobre "Próximos passos" e outros títulos com underscore legítimo permanecem ok.
    const mdNegativoEnfase = `${baseComOutraSecao}
Os **Próximos passos**, *Próximos passos*, _Próximos passos_, ~~Próximos passos~~ e \`Próximos passos\` serão acompanhados na revisão.

## meu_titulo_com_underscore
- [ ] Item fora de próximos passos

## config_proximos_passos
- [ ] Outro item fora de próximos passos

## guia_proximos passos_v2
- [ ] Mais um item fora de próximos passos

## _nome_com_underscore_
Texto auxiliar.
`;
    expect(parsePadrao(mdNegativoEnfase).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoEnfase, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I33: reprova heading ATX dentro de item de lista (-, *, +, ordenado, aninhado) e coleta passos sem falso positivo em itens de prosa', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: ATX dentro de item de lista com -, *, +, 1., 1), aninhado, combinado com citação e ênfase.
    const variantesLista = [
      '- ## Próximos passos\n- [ ] Passo escondido I33 hifen — dono: TBD — prazo: 2020-01-01',
      '* ## Próximos passos\n- [ ] Passo escondido I33 asterisco — dono: TBD — prazo: 2020-01-01',
      '+ ### Próximos passos\n- [ ] Passo escondido I33 mais — dono: TBD — prazo: 2020-01-01',
      '1. ## Próximos passos\n- [ ] Passo escondido I33 num ponto — dono: TBD — prazo: 2020-01-01',
      '1) # Próximos passos\n- [ ] Passo escondido I33 num par — dono: TBD — prazo: 2020-01-01',
      '- - ## Próximos passos\n- [ ] Passo escondido I33 aninhado — dono: TBD — prazo: 2020-01-01',
      '  - ## Próximos passos\n  - [ ] Passo escondido I33 indentado — dono: TBD — prazo: 2020-01-01',
      '> - ## Próximos passos\n> - [ ] Passo escondido I33 citado — dono: TBD — prazo: 2020-01-01',
      '- > ## Próximos passos\n- [ ] Passo escondido I33 cit int — dono: TBD — prazo: 2020-01-01',
      '- ## **Próximos** passos\n- [ ] Passo escondido I33 enfase — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesLista) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): '- ## Próximos passos' como única seção reprova como secao-malformada sem secao-duplicada.
    const mdUnicaLista = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

- ## Próximos passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaLista = validarPadrao(mdUnicaLista, { hoje: '2026-12-14' });
    expect(resUnicaLista.ok).toBe(false);
    expect(resUnicaLista.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaLista.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Positivo (dentro da seção válida): '- ## Notas' dentro de Próximos passos não fecha a seção e reprova como passo-malformado.
    const mdAtxOutroEmLista = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
- ## Notas
- [ ] Passo escondido após item heading — dono: TBD — prazo: 2020-01-01
`;
    const parsedOutroLista = parsePadrao(mdAtxOutroEmLista);
    expect(parsedOutroLista.passos).toHaveLength(2);
    expect(parsedOutroLista.passosMalformados).toContain('- ## Notas');
    const resOutroLista = validarPadrao(mdAtxOutroEmLista, { hoje: '2026-12-14' });
    expect(resOutroLista.ok).toBe(false);
    expect(resOutroLista.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['passo-malformado', 'passo-sem-dono', 'passo-vencido']),
    );

    // Negativo: itens comuns mencionando "Próximos passos" em prosa ou código inline e '- ## Notas' fora da seção seguem legítimos.
    const mdNegativoLista = `${baseComOutraSecao}
- Os próximos passos serão acompanhados na revisão.
* Consultar próximos passos da sprint.
+ Próximos passos: ver guia operacional.
1. Referenciar \`## Próximos passos\` na documentação.
- ## Notas internas de exemplo
`;
    expect(parsePadrao(mdNegativoLista).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoLista, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I34: thematic break e setext indentados dentro de item de lista (  ***\\n  Nota\\n  ===) não fecham a seção nem escondem passo seguinte; encerramento fora de item segue válido', () => {
    const cabecalho = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20`;

    // Positivo: thematic break indentado (***, ---, ___) seguido de setext indentado (com ou sem linha em branco) não encerra a coleta.
    const blocosIndentados = [
      '  ***\n  Nota\n  ===',
      '  ***\n  Nota\n  ---',
      '  ---\n  Nota\n  ===',
      '  ___\n  Nota\n  ===',
      '\n  ***\n\n  Nota\n  ===',
      '  ***\n  Nota\n===',
    ];
    for (const bloco of blocosIndentados) {
      const md = `${cabecalho}
${bloco}
- [ ] Passo escondido I34 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining(['passo-sem-dono', 'passo-vencido']),
      );
    }

    // Negativo 1: mesmo bloco indentado seguido de passo válido coleta ambos e retorna ok:true.
    const mdValidoI34 = `${cabecalho}
  ***
  Nota
  ===
- [ ] Segundo passo válido — dono: Welder — prazo: 2026-12-21
`;
    expect(parsePadrao(mdValidoI34).passos).toHaveLength(2);
    expect(validarPadrao(mdValidoI34, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // Negativo 2: thematic break e setext na coluna 0 (fora do recuo do item) ou ATX de outra seção continuam encerrando legitimamente.
    for (const encerramento of [
      '***\nNota\n===',
      '---\nNota\n---',
      '\nNota\n===',
      '## Aceite e evidência',
    ]) {
      const mdForaDeItem = `${cabecalho}
${encerramento}
- [ ] Item fora de próximos passos
`;
      expect(parsePadrao(mdForaDeItem).passos).toHaveLength(1);
      expect(validarPadrao(mdForaDeItem, { hoje: '2026-12-14' })).toEqual({
        ok: true,
        problemas: [],
      });
    }
  });

  it('I-H-setext-cont: heading HTML inline no meio da linha (Próximos\\npassos <h6></h6>\\n===) não interrompe parágrafo setext; heading HTML no início da linha continua interrompendo', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: heading HTML inline em linha de continuação ou inicial de setext não interrompe o título.
    const variantesSetextCont = [
      'Próximos\npassos <h6></h6>\n===\n- [ ] Passo escondido setext-cont === — dono: TBD — prazo: 2020-01-01',
      'Próximos\npassos <h6></h6>\n---\n- [ ] Passo escondido setext-cont --- — dono: TBD — prazo: 2020-01-01',
      'Próximos\npassos <h2></h2>\n===\n- [ ] Passo escondido setext-cont h2 — dono: TBD — prazo: 2020-01-01',
      'Próximos <h6></h6>\npassos\n===\n- [ ] Passo escondido setext-cont L1 — dono: TBD — prazo: 2020-01-01',
      '> Próximos\n> passos <h6></h6>\n> ===\n> - [ ] Passo escondido setext-cont citado — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesSetextCont) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: heading HTML no início da linha interrompe legitimamente o parágrafo setext, e setext de outra seção com inline <h6></h6> encerra normalmente.
    const mdNegativoSetextCont = `${baseComOutraSecao}
Próximos
<h2>Referências</h2>
===
- [ ] Item fora de próximos passos

Notas
finais <h6></h6>
===
- [ ] Outro item fora de próximos passos
`;
    expect(parsePadrao(mdNegativoSetextCont).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoSetextCont, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('CodeQL: sanitização de tags aninhadas (<scr<script>ipt>) em normalizarTextoHeading não esconde nem fabrica seção', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: tags aninhadas tipo <scr<script>ipt> no título não escondem "Próximos passos".
    const variantesAninhadas = [
      '<h2><scr<script>ipt>Próximos passos</h2>',
      '<h2>Próximos <scr<script>ipt>passos</h2>',
      '## <scr<script>ipt>Próximos passos',
      '<h2>Pr<scr<scr<script>ipt>ipt>óximos passos</h2>',
    ];
    for (const titulo of variantesAninhadas) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido aninhado — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: tags aninhadas em outros títulos ou sem espaço entre palavras não fabricam seção.
    const mdNegativoAninhado = `${baseComOutraSecao}
<h2><scr<script>ipt>Notas</h2>
- [ ] Item fora de próximos passos

<h2>Próximos<scr<script>ipt>passos</h2>
- [ ] Outro item fora de próximos passos

## <scr<script>ipt>Referências
- [ ] Mais um item fora de próximos passos

<h2>Próximos &lt;script&gt; passos</h2>
- [ ] Entidades escapadas fora de próximos passos
`;
    expect(parsePadrao(mdNegativoAninhado).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoAninhado, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I35: remove entidades e caracteres zero-width/direcionais/Cf (zwnj, zwj, lrm, rlm, lre/rle/lro/rlo/pdf, WJ, BOM, shy, numéricas e crus) em ATX/HTML/setext sem falso positivo', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: entidades nomeadas, numéricas (dec/hex) e caracteres crus invisíveis/direcionais em ATX, HTML e setext.
    const variantesI35 = [
      '## Próxi&zwnj;mos passos',
      '## Próxi&zwj;mos passos',
      '## Próxi&lrm;mos passos',
      '## Próxi&rlm;mos passos',
      '## Próxi&ZWNJ;mos passos',
      '## Próxi&shy;mos passos',
      '## Próxi&NoBreak;mos passos',
      '## Próxi&af;mos passos',
      '## Próxi&#8204;mos passos',
      '## Próxi&#x200d;mos passos',
      '## Próxi&#x200e;mos&#x200f; passos',
      '## Próxi&#x202a;mos&#x202c; passos',
      '## Próxi&#x202b;mos&#x202d; passos',
      '## Próxi&#x202e;mos passos',
      '## Próxi&#x2060;mos passos',
      '## Próxi&#xFEFF;mos passos',
      '## Próxi&#173;mos passos',
      '## Próxi\u200Cmos passos',
      '## Próxi\u200Dmos\u200E passos',
      '## Próxi\u202Amos\u202E\u202C passos',
      '## Próxi\u2060mos\uFEFF passos',
      '## Próxi\u00ADmos\u034F passos',
      '<h2>Próxi&zwnj;mos passos</h2>',
      '<h2>Próxi&#x202e;mos passos</h2>',
      'Próxi&zwnj;mos passos\n===',
      'Próxi\u200Cmos passos\n---',
    ];
    for (const titulo of variantesI35) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I35 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): forma com invisível reprova como secao-malformada (fail-closed) sem secao-duplicada.
    const mdUnicaI35 = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próxi&zwnj;mos passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaI35 = validarPadrao(mdUnicaI35, { hoje: '2026-12-14' });
    expect(resUnicaI35.ok).toBe(false);
    expect(resUnicaI35.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaI35.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: entidade desconhecida, outros títulos com zero-width e prosa/código/comentário seguem válidos.
    const mdNegativoI35 = `${baseComOutraSecao}
## Próxi&EntidadeDesconhecida;mos passos
- [ ] Item fora de próximos passos

## No&zwnj;tas gerais
- [ ] Outro item fora de próximos passos

Os Próxi&zwnj;mos passos e Próxi\u200Cmos passos em prosa seguem válidos.
Não usar \`## Próxi&zwnj;mos passos\` nem \`<h2>Próxi&lrm;mos passos</h2>\`.

\`\`\`markdown
## Próxi&zwnj;mos passos
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## Próxi&zwnj;mos passos
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoI35).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI35, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I36: heading HTML em continuação de setext (Nota\\nA<h2>Próximos passos</h2>\\n===) não engole a seção; preserva I-H-setext-cont e setext comum', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: heading HTML inline em continuação de setext (===, ---, abertura/corpo multilinha, split, citado) e preservação de I-H-setext-cont.
    const variantesI36 = [
      'Nota\nA<h2>Próximos passos</h2>\n===\n- [ ] Passo escondido I36 === — dono: TBD — prazo: 2020-01-01',
      'Nota\nA<h2>Próximos passos</h2>\n---\n- [ ] Passo escondido I36 --- — dono: TBD — prazo: 2020-01-01',
      'Nota\nA<h2\n>Próximos passos</h2>\n===\n- [ ] Passo escondido I36 open — dono: TBD — prazo: 2020-01-01',
      'Nota\nA<h2>Próximos\npassos</h2>\n===\n- [ ] Passo escondido I36 body — dono: TBD — prazo: 2020-01-01',
      'Nota\nA<h2>Próximos\n</h2>passos\n===\n- [ ] Passo escondido I36 split — dono: TBD — prazo: 2020-01-01',
      '> Nota\n> A<h2>Próximos passos</h2>\n> ===\n> - [ ] Passo escondido I36 citado — dono: TBD — prazo: 2020-01-01',
      'Próximos\npassos <h6></h6>\n===\n- [ ] Passo escondido I-H-setext-cont preservado — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesI36) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: setext comum de outra seção (com ou sem heading HTML inline de outra seção) continua encerrando legitimamente.
    const mdNegativoI36 = `${baseComOutraSecao}
Nota
A<h2>Referências</h2>
===
- [ ] Item fora de próximos passos

Notas
finais <h6></h6>
===
- [ ] Outro item fora de próximos passos

Próximos
<h2>Outras notas</h2>
===
- [ ] Mais um item fora de próximos passos
`;
    expect(parsePadrao(mdNegativoI36).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI36, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I37 / I-setext-em-lista: reprova setext dentro de lista (-, *, +, ordenado, aninhado, citado, com ênfase e multilinha) e coleta passos sem falso positivo', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: setext dentro de item de lista (bullets, ordenado, aninhado, citação+lista, ênfase, multilinha, marcador vazio).
    const variantesSetextLista = [
      '- **Próximos** passos\n  ---\n- [ ] Passo escondido I37 enfase --- — dono: TBD — prazo: 2020-01-01',
      '- Próximos passos\n  ===\n- [ ] Passo escondido I37 hifen === — dono: TBD — prazo: 2020-01-01',
      '* Próximos passos\n  ---\n- [ ] Passo escondido I37 asterisco — dono: TBD — prazo: 2020-01-01',
      '+ Próximos passos\n  ===\n- [ ] Passo escondido I37 mais — dono: TBD — prazo: 2020-01-01',
      '1. Próximos passos\n   ===\n- [ ] Passo escondido I37 ordenado — dono: TBD — prazo: 2020-01-01',
      '1) **Próximos** passos\n   ---\n- [ ] Passo escondido I37 ord par — dono: TBD — prazo: 2020-01-01',
      '10. Próximos passos\n    ===\n- [ ] Passo escondido I37 ord 10 — dono: TBD — prazo: 2020-01-01',
      '> - Próximos passos\n>   ===\n> - [ ] Passo escondido I37 citado — dono: TBD — prazo: 2020-01-01',
      '> 1. **Próximos** passos\n>    ---\n> - [ ] Passo escondido I37 citado ord — dono: TBD — prazo: 2020-01-01',
      '- > Próximos passos\n  > ===\n  > - [ ] Passo escondido I37 cit int — dono: TBD — prazo: 2020-01-01',
      '- - Próximos passos\n    ===\n- [ ] Passo escondido I37 aninhado — dono: TBD — prazo: 2020-01-01',
      '  - Próximos passos\n    ---\n  - [ ] Passo escondido I37 indentado — dono: TBD — prazo: 2020-01-01',
      '- Próximos\n  passos\n  ===\n- [ ] Passo escondido I37 multilinha — dono: TBD — prazo: 2020-01-01',
      '-\n  Próximos passos\n  ===\n- [ ] Passo escondido I37 marcador vazio — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesSetextLista) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): setext em lista como única seção reprova como secao-malformada sem secao-duplicada.
    const mdUnicaSetextLista = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

- **Próximos** passos
  ---
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaSetextLista = validarPadrao(mdUnicaSetextLista, { hoje: '2026-12-14' });
    expect(resUnicaSetextLista.ok).toBe(false);
    expect(resUnicaSetextLista.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaSetextLista.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Positivo (dentro da seção válida): setext de outra seção em lista não fecha a seção e reprova como passo-malformado.
    const mdOutroSetextEmLista = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
- Notas
  ===
- [ ] Passo escondido após setext em lista — dono: TBD — prazo: 2020-01-01
`;
    const parsedOutroSetextLista = parsePadrao(mdOutroSetextEmLista);
    expect(parsedOutroSetextLista.passos).toHaveLength(2);
    expect(parsedOutroSetextLista.passosMalformados).toContain('- Notas');
    const resOutroSetextLista = validarPadrao(mdOutroSetextEmLista, { hoje: '2026-12-14' });
    expect(resOutroSetextLista.ok).toBe(false);
    expect(resOutroSetextLista.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['passo-malformado', 'passo-sem-dono', 'passo-vencido']),
    );

    // Negativo: setext de outras seções em lista, prosa em lista e thematic break na coluna 0 após item seguem válidos.
    const mdNegativoSetextLista = `${baseComOutraSecao}
- Notas internas
  ===
- [ ] Item fora de próximos passos

1. Referências
   ---
- [ ] Outro item fora de próximos passos

> - Resumo
>   ===
> - [ ] Item citado fora de próximos passos

- Os próximos passos serão revisados.
  Texto de continuação normal.

- Próximos passos
---
- [ ] Item após thematic break na coluna 0
`;
    expect(parsePadrao(mdNegativoSetextLista).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoSetextLista, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I38: preserva contexto de citação dentro de lista e lista dentro de citação (- > <h2>Próximos\\n  > passos</h2>, > - ..., ATX e setext) sem falso positivo', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: citação dentro de item de lista e lista dentro de citação para HTML, ATX e setext (incl. passo citado/indentado).
    const variantesI38 = [
      '- > <h2>Próximos\n  > passos</h2>\n- [ ] Passo escondido I38 — dono: TBD — prazo: 2020-01-01',
      '- > <h2>Próximos\n  > passos</h2>\n  > - [ ] Passo escondido I38 citado — dono: TBD — prazo: 2020-01-01',
      '* > <h2>Próximos\n  > passos</h2>\n  > - [ ] Passo escondido I38 asterisco — dono: TBD — prazo: 2020-01-01',
      '1. > <h2>Próximos\n   > passos</h2>\n   > - [ ] Passo escondido I38 ord — dono: TBD — prazo: 2020-01-01',
      '10. > <h2>Próximos\n    > passos</h2>\n    > - [ ] Passo escondido I38 ord 10 — dono: TBD — prazo: 2020-01-01',
      '- > > <h2>Próximos\n  > > passos</h2>\n  > > - [ ] Passo escondido I38 dupla cit — dono: TBD — prazo: 2020-01-01',
      '> - <h2>Próximos\n>   passos</h2>\n> - [ ] Passo escondido I38 lista em cit — dono: TBD — prazo: 2020-01-01',
      '> - > <h2>Próximos\n>   > passos</h2>\n>   > - [ ] Passo escondido I38 misto — dono: TBD — prazo: 2020-01-01',
      '- > <h2\n  > >Próximos\n  > passos</h2>\n  > - [ ] Passo escondido I38 open > — dono: TBD — prazo: 2020-01-01',
      '- > ## Próximos passos\n  > - [ ] Passo escondido I38 ATX — dono: TBD — prazo: 2020-01-01',
      '- > Próximos\n  > passos\n  > ===\n  > - [ ] Passo escondido I38 setext — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesI38) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: citação em lista com outro heading HTML/setext ou prosa mencionando "próximos passos" seguem válidos.
    const mdNegativoI38 = `${baseComOutraSecao}
- > <h2>Notas
  > gerais</h2>
  > - [ ] Item fora de próximos passos

> - <h2>Referências
>   extras</h2>
> - [ ] Outro item fora de próximos passos

- > Os próximos passos serão revisados na rotina normal.
  > Sem heading.
`;
    expect(parsePadrao(mdNegativoI38).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI38, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I39: parser de tag inline respeita aspas simples e duplas em atributos contendo ">" (## Próximos <em title=">">passos</em>) sem falsos positivos', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: '>' dentro de atributos com aspas duplas/simples em ATX, HTML, setext e lista.
    const variantesI39 = [
      '## Próximos <em title=">">passos</em>',
      "## Próximos <em title='>'>passos</em>",
      '## Próximos <em title = "a > b" data-x=\'c < d > e\'>passos</em>',
      '## Próximos <span data-q="it\'s > ok" data-s=\'say ">"\'>passos</span>',
      '<h2>Próximos <em title=">">passos</em></h2>',
      '<h2><em title="</h2>">Próximos passos</em></h2>',
      'Próximos <em title=">">passos</em>\n===',
      '- ## Próximos <em title=">">passos</em>',
      '## Próximos <br title=">">passos',
    ];
    for (const titulo of variantesI39) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I39 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: outros títulos com atributo contendo '>', palavras coladas sem espaço, entidades escapadas e prosa/código/comentário.
    const mdNegativoI39 = `${baseComOutraSecao}
## Notas <em title=">">gerais</em>
- [ ] Item fora de próximos passos

## Próximos<em title=">">passos</em>
- [ ] Palavras coladas fora de próximos passos

## Próximos &lt;em title="&gt;"&gt; passos
- [ ] Tag escapada fora de próximos passos

Prosa mencionando Próximos <em title=">">passos</em> e \`## Próximos <em title=">">passos</em>\`.

\`\`\`markdown
## Próximos <em title=">">passos</em>
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## Próximos <em title=">">passos</em>
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoI39).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI39, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-link-no-título: reduz links, imagens e referências Markdown ao texto visível na normalização de heading sem fabricar seção em prosa/código/comentário ou URL', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.

[r]: https://example.com
[Próximos]: https://example.com
`;

    // Positivo: link inline, referência completa/colapsada/atalho, imagem, aninhado, com ênfase/crase, em ATX, HTML, setext e lista.
    const variantesLink = [
      '## [Próximos](x) passos',
      '## Próximos [passos](https://example.com)',
      '## [Próximos passos](https://example.com/a(b) "título )")',
      '## [Próximos](<https://example.com/a)b>) passos',
      '## [Próximos][r] passos',
      '## [Próximos][] passos',
      '## [Próximos] passos',
      '## ![Próximos](x.png) passos',
      '## ![Próximos][r] passos',
      '## [![Próximos](x.png)](https://example.com) passos',
      '## [**Próximos**](x) *passos*',
      '## [`Próximos`](x) passos',
      '<h2>[Próximos](x) passos</h2>',
      '[Próximos](x) passos\n===',
      '[Próximos][r] passos\n---',
      '- ## [Próximos](x) passos',
      '- [Próximos](x) passos\n  ---',
    ];
    for (const titulo of variantesLink) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido link — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): título com link reprova como secao-malformada sem secao-duplicada.
    const mdUnicaLink = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## [Próximos](x) passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaLink = validarPadrao(mdUnicaLink, { hoje: '2026-12-14' });
    expect(resUnicaLink.ok).toBe(false);
    expect(resUnicaLink.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaLink.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: link em prosa/código/comentário e "Próximos passos" apenas na URL ou rótulo de referência não fabricam seção.
    const mdNegativoLink = `${baseComOutraSecao}
## [Notas](https://example.com/proximos-passos)
- [ ] Item fora de próximos passos

## [Notas](<Próximos passos>)
- [ ] Outro item fora de próximos passos

## [Notas](/x "Próximos passos")
- [ ] Título entre aspas duplas fora de próximos passos

## [Notas](/x 'Próximos passos')
- [ ] Título entre aspas simples fora de próximos passos

## [Notas](/x (Próximos passos))
- [ ] Título entre parênteses fora de próximos passos

## [Notas][Próximos passos]
- [ ] Referência fora de próximos passos

[Próximos passos]: https://example.com

Veja [Próximos passos](https://example.com) em prosa ou \`## [Próximos](x) passos\` em código inline.

\`\`\`markdown
## [Próximos](x) passos
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## [Próximos](x) passos
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoLink).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoLink, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-NFD: normaliza acentos combinantes/NFD (cru ou via entidade numérica) igual ao NFC em ATX, HTML e setext sem falso positivo', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: NFD cru e por entidade numérica (decimal/hex) em ATX, HTML, setext e lista.
    const variantesNfd = [
      '## Pro\u0301ximos passos',
      '## PRO\u0301XIMOS PASSOS',
      '## Pro&#769;ximos passos',
      '## Pro&#x0301;ximos passos',
      '<h2>Pro\u0301ximos passos</h2>',
      '<h2>Pro&#769;ximos passos</h2>',
      'Pro\u0301ximos passos\n===',
      'Pro&#x0301;ximos passos\n---',
      '- ## Pro\u0301ximos passos',
      '- Pro\u0301ximos passos\n  ===',
    ];
    for (const titulo of variantesNfd) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido NFD — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): NFD cru reprova fail-closed como secao-malformada sem secao-duplicada.
    const mdUnicaNfd = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Pro\u0301ximos passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaNfd = validarPadrao(mdUnicaNfd, { hoje: '2026-12-14' });
    expect(resUnicaNfd.ok).toBe(false);
    expect(resUnicaNfd.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaNfd.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: outros títulos em NFD e prosa/código/comentário com Pro\u0301ximos passos seguem válidos.
    const mdNegativoNfd = `${baseComOutraSecao}
## Notas e reviso\u0303es
- [ ] Item fora de próximos passos

## Refere\u0302ncias
- [ ] Outro item fora de próximos passos

Prosa sobre Pro\u0301ximos passos e \`## Pro\u0301ximos passos\`.

\`\`\`markdown
## Pro\u0301ximos passos
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## Pro\u0301ximos passos
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoNfd).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoNfd, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I-fecho-h-divergente + menor </h2\\n>: fechamento </hN> de qualquer nível, fechamento multilinha </hN\\n> e abertura <hM> encerram heading HTML sem falsos positivos', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: fechamento divergente (</hN> de nível distinto), fechamento multilinha (</h2\n>), combinado, citado/lista, e abertura <hM> sem fecho.
    const variantesFecho = [
      '<h2>A</h3><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho div — dono: TBD — prazo: 2020-01-01',
      '<h1>A</h6><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho h1/h6 — dono: TBD — prazo: 2020-01-01',
      '<h2>A\n</h3><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho div multi — dono: TBD — prazo: 2020-01-01',
      '<h2>A</h2\n><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho multi > — dono: TBD — prazo: 2020-01-01',
      '<h2>A</h2\n  ><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho multi sp — dono: TBD — prazo: 2020-01-01',
      '<h2>A</h3\n><h2>Próximos passos</h2>\n- [ ] Passo escondido fecho div+multi — dono: TBD — prazo: 2020-01-01',
      '<h2>Próximos passos</h2\n>\n- [ ] Passo escondido fecho unico multi — dono: TBD — prazo: 2020-01-01',
      '<h2>Próximos passos</h3>\n- [ ] Passo escondido fecho unico div — dono: TBD — prazo: 2020-01-01',
      '> <h2>A</h2\n> ><h2>Próximos passos</h2>\n> - [ ] Passo escondido fecho citado — dono: TBD — prazo: 2020-01-01',
      '- > <h2>A</h2\n  > ><h2>Próximos passos</h2>\n  > - [ ] Passo escondido fecho lista+cit — dono: TBD — prazo: 2020-01-01',
      '<h2>A<h2>Próximos passos</h2>\n- [ ] Passo escondido sem fecho — dono: TBD — prazo: 2020-01-01',
      '<h2>A</h2\n<h2>Próximos passos</h2>\n- [ ] Passo escondido fecho quebrado — dono: TBD — prazo: 2020-01-01',
      '<h2>A <em title="aberto</h2><h2>Próximos passos</h2>\n- [ ] Passo escondido attr aberto — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesFecho) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: fechamento divergente/multilinha entre outras seções e código inline após fechamento seguem válidos.
    const mdNegativoFecho = `${baseComOutraSecao}
<h2>Notas</h3><h2>Referências</h2>
- [ ] Item fora de próximos passos

<h2>Mais notas</h2
><h2>Outras referências</h2>
- [ ] Outro item fora de próximos passos

<h2>Resumo</h2
> texto com \`<h2>Próximos passos</h2>\` em código inline.

<h2>Encerramento</h3>
- [ ] Item após fechamento divergente fora da seção
`;
    expect(parsePadrao(mdNegativoFecho).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoFecho, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I40: gramática CommonMark de destino/título de link (apóstrofo/aspas na URL, título após espaço em "...", \'...\', (...), destino <...>) sem falsos positivos', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: apóstrofo/aspas na URL sem <>, título legítimo com delimitadores distintos, destino <...>, imagem, HTML, setext, lista e destino inválido com espaço (fail-closed).
    const variantesI40 = [
      "## [Próximos](/d'agua) passos",
      '## [Próximos](/d"agua) passos',
      "## [Próximos](/d'agua\"x) passos",
      '## [Próximos](/d\'agua "it\'s ) ok") passos',
      "## [Próximos](/url 'say \" ) ok') passos",
      '## [Próximos](/url (título \' " )) passos',
      '## [Próximos](</d\'agua (x) "y">) passos',
      "## [Próximos](</d'agua> 'título )') passos",
      "## ![Próximos](/d'agua.png) passos",
      '## [![Próximos](/a\'b.png)](/c"d) passos',
      "<h2>[Próximos](/d'agua) passos</h2>",
      "[Próximos](/d'agua) passos\n===",
      "- ## [Próximos](/d'agua) passos",
      "- [Próximos](/d'agua) passos\n  ---",
      '## [Próximos](/a<b) passos',
      '## [Próximos](/url "título com \\" ) escapada") passos',
      '## [Notas](Próximos passos)',
    ];
    for (const titulo of variantesI40) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I40 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: "Próximos passos" apenas na URL/título CommonMark legítimo, em prosa, código ou comentário não fabrica seção.
    const mdNegativoI40 = `${baseComOutraSecao}
## [Notas](/d'agua "Próximos passos")
- [ ] Item fora de próximos passos

## [Notas](/d"agua 'Próximos passos')
- [ ] Outro item fora de próximos passos

## [Notas](/url (Próximos passos))
- [ ] Item com título entre parênteses

## [Notas](<Próximos passos>)
- [ ] Item com destino angular

## ![Notas](/d'agua.png "Próximos passos")
- [ ] Imagem com título fora de próximos passos

Prosa mencionando [Próximos](/d'agua) passos e \`## [Próximos](/d'agua) passos\`.
`;
    expect(parsePadrao(mdNegativoI40).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI40, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I41: links e imagens adjacentes/aninhados ([Guia][Próximos passos](/x), link+link, imagem+link, ref+inline, cadeia 3+) reduzem ao texto visível sem falso positivo em rótulo de referência', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: atalho+inline, imagem+inline, inline+inline, imagem inline+link, link+imagem, ref+inline, colapsada+inline, cadeia ambígua 3+, aninhado e dividido.
    const variantesI41 = [
      '## [Guia][Próximos passos](/x)',
      '## ![Guia][Próximos passos](/x)',
      '## [Guia](a)[Próximos passos](b)',
      '## ![Guia](a.png)[Próximos passos](b)',
      '## [Guia](a)![Próximos passos](b.png)',
      '## [Guia]![Próximos passos](b.png)',
      '## [Guia][r][Próximos passos](/x)',
      '## [Guia][][Próximos passos](/x)',
      '## [Guia][Próximos passos][]',
      '## [Guia][Próximos passos][r]',
      '## [Guia][r][Próximos passos]',
      '## [![Guia](a.png)][Próximos passos](/x)',
      '## [Guia][![Próximos passos](a.png)]',
      "## [Guia][Próximos](/d'agua) passos",
      '## [Pr](a)[óximos](b) passos',
      '<h2>[Guia][Próximos passos](/x)</h2>',
      '[Guia][Próximos passos](/x)\n===',
      '- ## [Guia][Próximos passos](/x)',
    ];
    for (const titulo of variantesI41) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido I41 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: rótulo de referência real, palavras coladas sem espaço entre links, links adjacentes de outros títulos e prosa/código.
    const mdNegativoI41 = `${baseComOutraSecao}
## [Notas][Próximos passos]
- [ ] Rótulo de referência real fora de próximos passos

[Próximos passos]: https://example.com

## [Próximos](/a)[passos](/b)
- [ ] Palavras coladas sem espaço fora de próximos passos

## [Guia][Referências](/x)
- [ ] Dois links de outra seção

Prosa com [Guia][Próximos passos](/x) e \`## [Guia][Próximos passos](/x)\`.
`;
    expect(parsePadrao(mdNegativoI41).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI41, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I42: gramática de atributo HTML trata "/" dentro de valor sem aspas como parte do valor (<h2 data-path=/docs/>, <em data-x=/a/>) preservando autofechamento legítimo (<br/>, <br />)', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: atributo sem aspas terminando em '/' em <hN> e em tags inline (ATX/HTML/setext/lista), mais <br/>/<br /> legítimos.
    const variantesI42 = [
      '<h2 data-path=/docs/>Próximos passos</h2>',
      '<h2 data-path=/>Próximos passos</h2>',
      '<h2 data-a=1 data-b=/x/y/>Próximos passos</h2>',
      '<h2 data-path=/docs/\n>Próximos passos</h2>',
      '> <h2 data-path=/docs/>Próximos passos</h2>\n> - [ ] Passo escondido I42 citado — dono: TBD — prazo: 2020-01-01',
      '## Próximos <em data-x=/a/>passos</em>',
      '<h2>Próximos <em data-x=/a/>passos</em></h2>',
      'Próximos <em data-x=/a/>passos</em>\n===',
      '- ## Próximos <em data-x=/a/>passos</em>',
      '## Próximos<br/>passos',
      '## Próximos<br />passos',
      '## Próximos <br title="x"/>passos',
    ];
    for (const bloco of variantesI42) {
      const temPasso = bloco.includes('Passo escondido I42');
      const md = `${baseComOutraSecao}
${bloco}${temPasso ? '' : '\n- [ ] Passo escondido I42 — dono: TBD — prazo: 2020-01-01'}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: outros títulos com atributo sem aspas terminado em '/', autofechamento legítimo (<h2/>, <h2 />, <h2 id="a"/>, <h2 data-path=/docs/ />, <br/>, <br />).
    const mdNegativoI42 = `${baseComOutraSecao}
<h2 data-path=/docs/>Notas gerais</h2>
- [ ] Item fora de próximos passos

<h2/>
<h2 />
<h2 id="a"/>
<h2 data-path=/docs/ />

## Notas <em data-x=/a/>gerais</em>
- [ ] Outro item fora de próximos passos

## Notas<br/>gerais<br />extras
- [ ] Item após br legítimo
`;
    expect(parsePadrao(mdNegativoI42).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI42, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I43: valor de atributo entre aspas simples/duplas atravessando linhas com </hN>/<hN>/> não encerra heading HTML prematuramente, preservando atributo aberto fail-closed', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: atributo multilinha com aspas duplas/simples em tag inline e na própria <hN>, com </hN>/<hN>/> literais, citado/lista, e atributo aberto multilinha fail-closed.
    const variantesI43 = [
      '<h2><em title="x\n</h2>">Próximos passos</em></h2>',
      "<h2><em title='x\n</h2>'>Próximos passos</em></h2>",
      '<h2><em title="x\n<h2>y">Próximos passos</em></h2>',
      '<h2><em title="x\n>y">Próximos passos</em></h2>',
      '<h2><em title="x\n</h2>">Próximos\npassos</em></h2>',
      '<h2 title="x\n</h2>">Próximos passos</h2>',
      "<h2 title='x\n></h2>'>Próximos passos</h2>",
      '> <h2><em title="x\n> </h2>">Próximos passos</em></h2>\n> - [ ] Passo escondido I43 citado — dono: TBD — prazo: 2020-01-01',
      '- <h2><em title="x\n  </h2>">Próximos passos</em></h2>',
      '- > <h2><em title="x\n  > </h2>">Próximos passos</em></h2>\n  > - [ ] Passo escondido I43 lista+cit — dono: TBD — prazo: 2020-01-01',
      '<h2>A <em title="aberto\n</h2><h2>Próximos passos</h2>',
    ];
    for (const bloco of variantesI43) {
      const temPasso = bloco.includes('Passo escondido I43');
      const md = `${baseComOutraSecao}
${bloco}${temPasso ? '' : '\n- [ ] Passo escondido I43 — dono: TBD — prazo: 2020-01-01'}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: atributo multilinha contendo </h2> em outra seção (fecha corretamente e não fabrica seção).
    const mdNegativoI43 = `${baseComOutraSecao}
<h2><em title="x
</h2>">Notas gerais</em></h2>
- [ ] Item fora de próximos passos

<h2 title="a
</h2>">Referências</h2>
- [ ] Outro item fora de próximos passos
`;
    expect(parsePadrao(mdNegativoI43).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI43, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I44: continuação setext dentro de citação+lista e lista+citação usa recuo relativo ao container sem quebrar setext de outra seção nem thematic break', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: continuação setext em citação+lista (10., 1., 1), -, aninhada), lista+citação+lista, multilinha e linha em branco citada com espaços.
    const variantesI44 = [
      '> 10. item\n>\n>     Próximos passos\n>     ===\n> - [ ] Passo escondido I44 ord10 === — dono: TBD — prazo: 2020-01-01',
      '> 10. item\n>   \n>     Próximos passos\n>     ---\n>     - [ ] Passo escondido I44 ord10 --- — dono: TBD — prazo: 2020-01-01',
      '> 1. item\n>\n>    Próximos passos\n>    ===\n> - [ ] Passo escondido I44 ord1 — dono: TBD — prazo: 2020-01-01',
      '> 1) item\n>\n>    Próximos passos\n>    ---\n> - [ ] Passo escondido I44 ord1par — dono: TBD — prazo: 2020-01-01',
      '> - item\n>\n>   Próximos passos\n>   ===\n> - [ ] Passo escondido I44 bullet — dono: TBD — prazo: 2020-01-01',
      '> - item\n>   - subitem\n>\n>     Próximos passos\n>     ===\n> - [ ] Passo escondido I44 aninhado — dono: TBD — prazo: 2020-01-01',
      '- > 10. item\n  >\n  >     Próximos passos\n  >     ===\n  > - [ ] Passo escondido I44 lista+cit+lista — dono: TBD — prazo: 2020-01-01',
      '> 10. item\n>\n>     Próximos\n>     passos\n>     ===\n> - [ ] Passo escondido I44 multilinha — dono: TBD — prazo: 2020-01-01',
      '10. item\n\n    Próximos passos\n    ===\n- [ ] Passo escondido I44 lista pura — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesI44) {
      const md = `${baseComOutraSecao}
${bloco}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: setext de outra seção em container, bloco de código indentado (+4 cols dentro do item) e thematic break legítimo.
    const mdNegativoI44 = `${baseComOutraSecao}
> 10. item
>
>     Notas internas
>     ===
> - [ ] Item fora de próximos passos

> 10. item
>
>     Próximos passos
>
>     ---
> - [ ] Item após thematic break citado

> 10. Próximos passos
> ---
> - [ ] Item após thematic break fora do recuo da lista

> 10. item
>
>         Próximos passos
>         ===
> - [ ] Bloco de código indentado (+4 cols) dentro do item
`;
    expect(parsePadrao(mdNegativoI44).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI44, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I45/I40-ATX: heading ATX em continuação de item de lista (recuo relativo até +3 cols, com/sem linha em branco, citado ou aninhado) reprova preservando bloco de código indentado fora de lista', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: ATX em continuação de item (10., 1., 1), -, *, +, aninhado, com/sem linha em branco, tab e citação).
    const variantesI45 = [
      '10. item\n\n    ## Próximos passos',
      '10. item\n\n       ## Próximos passos',
      '10. item\n    ## Próximos passos',
      '10. item\n\n\t## Próximos passos',
      '- item\n    ## Próximos passos',
      '- item\n     ## Próximos passos',
      '- item\n\n    ## Próximos passos',
      '- item\n\t## Próximos passos',
      '1. item\n\n    ## Próximos passos',
      '1) item\n\n      ## Próximos passos',
      '* item\n    ## Próximos passos',
      '+ item\n    ## Próximos passos',
      '- item\n  - subitem\n      ## Próximos passos',
      '10. item\n\n    ## Outra\n\n    ## Próximos passos',
      '> 10. item\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I45 citado ord10 — dono: TBD — prazo: 2020-01-01',
      '> - item\n>     ## Próximos passos\n> - [ ] Passo escondido I45 citado bullet — dono: TBD — prazo: 2020-01-01',
      '- > 10. item\n  >\n  >     ## Próximos passos\n  > - [ ] Passo escondido I45 lista+cit — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesI45) {
      const temPasso = bloco.includes('Passo escondido I45');
      const md = `${baseComOutraSecao}
${bloco}${temPasso ? '' : '\n- [ ] Passo escondido I45 — dono: TBD — prazo: 2020-01-01'}
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: bloco de código indentado fora de lista, após fim da lista, a +4 colunas dentro do item e ATX de outra seção em continuação.
    const mdNegativoI45 = `${baseComOutraSecao}
    ## Próximos passos

10. item

        ## Próximos passos

- item

      ## Próximos passos

10. item

Texto fora da lista.

    ## Próximos passos

10. item

    ## Notas internas
- [ ] Item fora de próximos passos
`;
    expect(parsePadrao(mdNegativoI45).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI45, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I41-tag-inválida: remove apenas tags HTML válidas (nome/atributos ASCII); <Próximos passos> e x<y Próximos passos> permanecem texto visível sem falso positivo em tags legítimas ou autolinks', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: '<...>' inválido (nome/atributo não-ASCII, fecho com texto, pontuação inválida) não zera o título nem fecha seção real.
    const variantesTagInvalida = [
      '## <Próximos passos>',
      '## x<y Próximos passos>',
      '## <a b="c" Próximos passos>',
      '## </Próximos passos>',
      '## <a=b Próximos passos>',
      '## <Próximos <em>passos</em>>',
      '<Próximos passos>\n===',
      '<h2><Próximos passos></h2>',
      '- ## <Próximos passos>',
    ];
    for (const titulo of variantesTagInvalida) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido tag invalida — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (dentro da seção válida): '## <Próximos passos>' não fecha a seção real para esconder passo vencido.
    const mdDentroSecaoReal = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20
## <Próximos passos>
- [ ] Passo escondido após tag inválida — dono: TBD — prazo: 2020-01-01
`;
    const resDentroReal = validarPadrao(mdDentroSecaoReal, { hoje: '2026-12-14' });
    expect(resDentroReal.ok).toBe(false);
    expect(resDentroReal.problemas.map((p) => p.codigo)).toEqual(
      expect.arrayContaining(['secao-duplicada', 'secao-malformada', 'passo-sem-dono', 'passo-vencido']),
    );

    // Negativo: tags inline válidas com atributos, autolinks e '<...>' inválido de outras seções não fabricam seção.
    const mdNegativoTagInvalida = `${baseComOutraSecao}
## <em>Notas</em> <strong>e</strong> <a href="https://example.com"><code>referências</code></a>
- [ ] Item fora de próximos passos

## <https://example.com/proximos-passos>
- [ ] Autolink URL fora de próximos passos

## <mailto:proximos@example.com>
- [ ] Autolink email fora de próximos passos

## <Revisão geral>
- [ ] Outro título com angulares fora de próximos passos
`;
    expect(parsePadrao(mdNegativoTagInvalida).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoTagInvalida, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('Menor voto: normaliza espaços/homóglifos visuais em branco fora de \\s/\\p{Cf} (U+2800, U+3164, U+FFA0, U+115F, U+1160, U+0085, crus ou entidade) sem falsos positivos', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo: espaços visuais fora de \s em ATX, HTML, setext, lista e via entidade numérica.
    const variantesEspacoVisual = [
      '## Próximos\u2800passos',
      '## Próximos\u3164passos',
      '## Próximos\uFFA0passos',
      '## Próximos\u115Fpassos',
      '## Próximos\u1160passos',
      '## Próximos\u0085passos',
      '## Próximos&#x2800;passos',
      '## Próximos&#12644;passos',
      '<h2>Próximos\u2800passos</h2>',
      'Próximos\u3164passos\n===',
      '- ## Próximos\uFFA0passos',
    ];
    for (const titulo of variantesEspacoVisual) {
      const md = `${baseComOutraSecao}
${titulo}
- [ ] Passo escondido espaço visual — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.secoesProximosPassosInvalidas).toHaveLength(1);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Positivo (seção única): título com U+2800 como única seção reprova como secao-malformada sem secao-duplicada.
    const mdUnicaBraille = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos\u2800passos
- [ ] Passo único — dono: Russell — prazo: 2026-12-20
`;
    const resUnicaBraille = validarPadrao(mdUnicaBraille, { hoje: '2026-12-14' });
    expect(resUnicaBraille.ok).toBe(false);
    expect(resUnicaBraille.problemas.map((p) => p.codigo)).toContain('secao-malformada');
    expect(resUnicaBraille.problemas.map((p) => p.codigo)).not.toContain('secao-duplicada');

    // Negativo: espaços visuais em outros títulos e em prosa/código/comentário não fabricam seção.
    const mdNegativoEspacoVisual = `${baseComOutraSecao}
## Notas\u2800gerais
- [ ] Item fora de próximos passos

## Referências\u3164extras
- [ ] Outro item fora de próximos passos

Prosa mencionando Próximos\u2800passos e \`## Próximos\u3164passos\`.

\`\`\`markdown
## Próximos\u2800passos
- [ ] Exemplo em código — dono: TBD — prazo: 2020-01-01
\`\`\`

<!--
## Próximos\u3164passos
- [ ] Exemplo comentado — dono: TBD — prazo: 2020-01-01
-->
`;
    expect(parsePadrao(mdNegativoEspacoVisual).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoEspacoVisual, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I46: entidades HTML em destino/título de link/imagem só decodificam após o parse da gramática crua (ATX, setext e HTML), mantendo decodificação no texto visível sem fabricar seção', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    const variantesPositivasI46 = [
      '## [Próximos](a&#32;b) passos',
      '## [Próximos](a&#x20;b) passos',
      '## [Próximos](a&nbsp;b) passos',
      '## [Próximos](a&#9;b "t&nbsp;1") passos',
      '## [Próximos](<a&#32;b> "t&eacute;st") passos',
      '## ![Próximos](a&#32;b) passos',
      '## [Pr&oacute;ximos](a&#x20;b) passos',
      '[Próximos](a&#32;b) passos\n===',
      '[Pr&oacute;ximos](a&nbsp;b) passos\n---',
      '<h2>[Próximos](a&#32;b) passos</h2>',
      '<h2>[Pr&oacute;ximos](a&#x20;b "t") passos</h2>',
    ];
    for (const bloco of variantesPositivasI46) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I46 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    const mdNegativoI46 = `${baseComOutraSecao}
## [Notas](a&#32;b "Próximos passos")
- [ ] Título com destino contendo entidade decimal

## [Notas](a&#x20;b 'Pr&oacute;ximos passos')
- [ ] Título com entidade no texto do título

## ![Notas](a&nbsp;b (Próximos passos))
- [ ] Imagem com título entre parênteses

[Notas](a&#32;b "Próximos passos")
===
- [ ] Setext com título

<h2>[Notas](a&nbsp;b 'Próximos passos')</h2>
- [ ] HTML com título
`;
    expect(parsePadrao(mdNegativoI46).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI46, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I47: gramática completa de link inline preserva destino angular (<x>, espaços/entidades/escapes) sem virar tag HTML e oculta títulos em "...", \'...\' e (...) em ATX, imagem, setext e HTML', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    const variantesPositivasI47 = [
      '## [Próximos](<x> "a b") passos',
      "## [Próximos](<a b> 'c d') passos",
      '## [Próximos](<a\\>b> (c d)) passos',
      '## [Próximos](<a&#32;b> "a \\"b\\"") passos',
      '## ![Próximos](<x> "a b") passos',
      '[Próximos](<x> "a b") passos\n===',
      "[Próximos](<a b> 'c d') passos\n---",
      '<h2>[Próximos](<x> "a b") passos</h2>',
      '<h2>![Próximos](<a b> (t)) passos</h2>',
    ];
    for (const bloco of variantesPositivasI47) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I47 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    const mdNegativoI47 = `${baseComOutraSecao}
## [Notas](<x> 'Próximos passos')
- [ ] Inverso com aspas simples

## [Notas](<a b> "Próximos passos")
- [ ] Inverso com destino angular com espaço e aspas duplas

## [Notas](<a\\>b> (Próximos passos))
- [ ] Inverso com escape e parênteses

## ![Notas](<x> 'Próximos passos')
- [ ] Inverso em imagem

[Notas](<x> 'Próximos passos')
===
- [ ] Inverso em setext

<h2>[Notas](<x> "Próximos passos")</h2>
- [ ] Inverso em HTML
`;
    expect(parsePadrao(mdNegativoI47).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI47, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I48: cadeias de colchetes adjacentes (2–4 segmentos, imagem no meio, setext) reduzem ao texto visível real conforme existam ou não definições de referência', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Sem definições: segmentos não resolvidos permanecem visíveis.
    const variantesSemDefI48 = [
      '## [Guia][Próximos passos][X](/x)',
      '## [Notas][Próximos passos]',
      '## [A][B][Próximos passos][C](/c)',
      '## [A][B][Próximos passos][C]',
      '## [A]![Próximos passos](/img)[C](/c)',
      '## [A]![Alt][Próximos passos][C](/c)',
      '## [Próximos passos][][X](/x)',
      '[Guia][Próximos passos][X](/x)\n===',
      '[A]![Alt][Próximos passos][C](/c)\n---',
    ];
    for (const bloco of variantesSemDefI48) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I48 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: com definição real de referência, rótulo [Próximos passos] não é visível e não fabrica seção.
    const mdNegativoComDefI48 = `${baseComOutraSecao}
[Próximos passos]: https://example.com
[B]: https://example.com/b

## [Notas][Próximos passos]
- [ ] 2 segmentos com definição real

## [Guia][Próximos passos][X](/x)
- [ ] 3 segmentos com definição real no 2º

## [A][B][C][Próximos passos]
- [ ] 4 segmentos com definições reais

## [A]![Alt][Próximos passos][C](/c)
- [ ] Imagem de referência com definição real

[Guia][Próximos passos][X](/x)
===
- [ ] Setext com definição real
`;
    expect(parsePadrao(mdNegativoComDefI48).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoComDefI48, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I49: pilha citação/lista retém contexto da lista através de continuação preguiçosa (ordenada/não ordenada, ATX e setext, com/sem branco citado) preservando código indentado', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    const variantesPositivasI49 = [
      '> - item\n> lazy\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
      '> - item\n> lazy\n>     ## Próximos passos\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
      '> 1. item\n> lazy\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
      '> 10. item\n> lazy\n>\n>      ## Próximos passos\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
      '> - item\n> lazy\n>\n>     Próximos passos\n>     ===\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
      '> 1. item\n> lazy\n>     Próximos passos\n>     ---\n> - [ ] Passo escondido I49 — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesPositivasI49) {
      const md = `${baseComOutraSecao}\n${bloco}\n`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: +4 relativo dentro da lista após lazy é código indentado; após sair da citação na raiz também é código indentado.
    const mdNegativoI49 = `${baseComOutraSecao}
> - item
> lazy
>
>       ## Próximos passos

> - item
> lazy

    ## Próximos passos
`;
    expect(parsePadrao(mdNegativoI49).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI49, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I50: expansão de tab usa tab stops relativos à coluna real incluindo prefixo(s) de citação (tab após >, > + tab, aninhada, ATX e setext) preservando código indentado', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    const variantesPositivasI50 = [
      '> - item\n>\n> \t  ## Próximos passos\n> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '> - item\n>\n> \t  Próximos passos\n> \t  ===\n> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '> - item\n>\n>\t  ## Próximos passos\n> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '> - item\n>\n>\t  Próximos passos\n>\t  ---\n> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '> \t## Próximos passos\n> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '>> - item\n>>\n>> \t  ## Próximos passos\n>> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '>> - item\n>>\n>> \t  Próximos passos\n>> \t  ===\n>> - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
      '> > - item\n> >\n> >\t  ## Próximos passos\n> > - [ ] Passo escondido I50 — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesPositivasI50) {
      const md = `${baseComOutraSecao}\n${bloco}\n`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: tab + espaços atingindo +4 colunas relativas continua código indentado.
    const mdNegativoI50 = `${baseComOutraSecao}
> \t  ## Próximos passos

> - item
>
> \t    ## Próximos passos
`;
    expect(parsePadrao(mdNegativoI50).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI50, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('M01: heading HTML em contexto de código indentado (+4 relativo em lista/citação/raiz) é código e não fabrica seção, enquanto heading HTML fora de código segue reprovando', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Negativo: código indentado (+4 relativo) em lista, lista ordenada, citação, citação+lista e raiz.
    const mdNegativoM01 = `${baseComOutraSecao}
- a

      <h2>Próximos passos</h2>

10. a

        <h2>Próximos passos</h2>

Texto fora da lista.

    <h2>Próximos passos</h2>

\t<h2>Próximos passos</h2>

>     <h2>Próximos passos</h2>

> - a
>
>       <h2>Próximos passos</h2>
`;
    expect(parsePadrao(mdNegativoM01).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoM01, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });

    // Positivo: heading HTML legítimo fora de código (<= +3 relativo) continua reprovando.
    const variantesPositivasM01 = [
      '- a\n\n    <h2>Próximos passos</h2>',
      '   <h2>Próximos passos</h2>',
      '>    <h2>Próximos passos</h2>\n> - [ ] Passo escondido M01 — dono: TBD — prazo: 2020-01-01',
      '> \t<h2>Próximos passos</h2>\n> - [ ] Passo escondido M01 — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesPositivasM01) {
      const temPasso = bloco.includes('Passo escondido M01');
      const md = `${baseComOutraSecao}\n${bloco}${temPasso ? '' : '\n- [ ] Passo escondido M01 — dono: TBD — prazo: 2020-01-01'}\n`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }
  });

  it('h2-autofechado: no HTML5 "/>" em <h1>–<h6> não autofecha (<h2/>, <h2 />, <h2 class="a"/>, com ou sem fecho), enquanto void legítimo (<br/>) segue autofechado', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    const variantesPositivasAuto = [
      '<h2/>Próximos passos</h2>',
      '<h2/>Próximos passos',
      '<h2 />Próximos passos</h2>',
      '<h2 class="a"/>Próximos passos</h2>',
      '<h1/>Próximos passos</h1>',
      '<h3/>Próximos passos</h3>',
      '<h4/>Próximos passos</h4>',
      '<h5/>Próximos passos</h5>',
      '<h6/>Próximos passos</h6>',
      '<h2/>\nPróximos passos\n</h2>',
    ];
    for (const bloco of variantesPositivasAuto) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido h2-auto — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos).toBe(2);
      expect(parsed.passos).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: <h2/> de outra seção não fabrica seção; void legítimo (<br/>) segue autofechado e não abre heading.
    const mdNegativoAuto = `${baseComOutraSecao}
<h2/>Notas</h2>
- [ ] Item sob outra seção

<br/>Próximos passos

<h2>Notas<br/>finais</h2>
- [ ] Outro item fora de próximos passos
`;
    expect(parsePadrao(mdNegativoAuto).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoAuto, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I51: gramática inline inválida em link/imagem/definição cai para texto literal visível (escape de não-pontuação, lixo após destino/título, título malformado, < > não escapado em destino angular; ATX, imagem e setext), preservando escapes de pontuação e formas legítimas', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (regressão I51): gramática inline inválida NÃO oculta texto visível (incl. título).
    const variantesPositivasI51 = [
      '## [Notas](a\\ b "Próximos passos")',
      '## [Notas](a\\\tb "Próximos passos")',
      '## ![Notas](a\\ b "Próximos passos")',
      '[Notas](a\\ b "Próximos passos")\n===',
      '![Notas](a\\ b "Próximos passos")\n---',
      '## [Notas](/x lixo "Próximos passos")',
      '## [Notas](<a b>lixo "Próximos passos")',
      '## [Notas](<a b> lixo "Próximos passos")',
      '## [Notas](/x "Próximos passos)',
      "## [Notas](/x 'Próximos passos)",
      '## [Notas](/x "Próximos passos\\")',
      '## [Notas](/x (a (b) Próximos passos))',
      '## [Notas](/x (Próximos passos\\))',
      '## [Notas](/x "a" "Próximos passos")',
      '## [Notas](/x "Próximos passos" lixo)',
      "## [Notas](/x 'Próximos passos' x)",
      '## [Notas](/x (Próximos passos) x)',
      '## [Notas](<a<b "Próximos passos">)',
      '## [Notas](<a > b> "Próximos passos")',
      '## [Notas](<a\\\\>b> "Próximos passos")',
      '## [Notas](a(b "Próximos passos")',
      '[Notas](<a\nb> "Próximos passos")\n===',
      '[Próximos passos]: a\\ b\n\n## [Notas][Próximos passos]',
    ];
    for (const bloco of variantesPositivasI51) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I51 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `bloco: ${bloco}`).toBe(2);
      expect(parsed.passos, `bloco: ${bloco}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `bloco: ${bloco}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: escape de pontuação no destino (a\)b), destino angular com espaços, título válido nas 3 formas.
    const mdNegativoI51 = `${baseComOutraSecao}
## [Notas](a\\)b "Próximos passos")
- [ ] Escape de parêntese no destino

## [Notas](a\\(b 'Próximos passos')
- [ ] Escape de abre-parêntese no destino

## [Notas](<a b> "Próximos passos")
- [ ] Destino angular com espaço e título com aspas duplas

## [Notas](<a\\>b> 'Próximos passos')
- [ ] Destino angular com escape e título com aspas simples

## ![Notas](a\\)b (Próximos passos))
- [ ] Imagem com escape de pontuação e título em parênteses

## [Notas](/x "Próximos \\"passos\\"")
- [ ] Título com aspas escapadas

## [Notas](/x (Próximos \\) passos))
- [ ] Título em parênteses com escape

[Notas](a\\)b "Próximos passos")
===
- [ ] Setext com escape de pontuação válido
`;
    expect(parsePadrao(mdNegativoI51).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI51, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I52: link dentro de link (inline, referência completa/colapsada/atalho com definição, inclusive sob imagem) invalida o link externo em ATX e setext, preservando imagem dentro de link e colchetes sem link interno', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (regressão I52): link interno vence e texto/destino/título externos permanecem visíveis.
    const variantesPositivasI52 = [
      '## [[A](/x)](/y "Próximos passos")',
      '## [Prefixo [A](/x) sufixo](/y "Próximos passos")',
      '## [[[A](/x)](/y "t")](/z "Próximos passos")',
      '## [![[A](/x)](/img)](/y "Próximos passos")',
      '[r]: /x\n\n## [[A][r]](/y "Próximos passos")',
      '[r]: /x\n\n## [[r][]](/y "Próximos passos")',
      '[r]: /x\n\n## [[r]](/y "Próximos passos")',
      '[Próximos passos]: /y\n\n## [[A](/x)][Próximos passos]',
      '[[A](/x)](/y "Próximos passos")\n===',
      '[r]: /x\n\n[[r]](/y "Próximos passos")\n---',
      '[r]: /x\n\n[[A][r]](/y "Próximos passos")\n===',
    ];
    for (const bloco of variantesPositivasI52) {
      const md = `${baseComOutraSecao}
${bloco}
- [ ] Passo escondido I52 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `bloco: ${bloco}`).toBe(2);
      expect(parsed.passos, `bloco: ${bloco}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `bloco: ${bloco}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: imagem dentro de link, link comum, colchetes escapados/aninhados sem link interno, código inline.
    const mdNegativoI52 = `${baseComOutraSecao}
[img]: /pic.png
[refa]: /a

## [![alt](/img)](/x "Próximos passos")
- [ ] Imagem inline dentro de link

## [![alt][img]](/x "Próximos passos")
- [ ] Imagem de referência dentro de link

## [Notas](/x "Próximos passos")
- [ ] Link comum com título

## [\\[A\\](/x)](/y "Próximos passos")
- [ ] Colchetes escapados sem link interno

## [[A]](/y "Próximos passos")
- [ ] Colchetes aninhados sem definição (sem link interno)

## [[refa][indefinido]](/y "Próximos passos")
- [ ] Atalho seguido de rótulo indefinido não forma link interno

## [\`[A](/x)\`](/y "Próximos passos")
- [ ] Sintaxe de link dentro de código inline

[![alt](/img)](/x "Próximos passos")
===
- [ ] Setext com imagem dentro de link
`;
    expect(parsePadrao(mdNegativoI52).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI52, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  it('I53: definição de referência nunca interrompe parágrafo em nenhum container (citação, citação aninhada, preguiçosa, lista e raiz), preservando definição após linha em branco ou como primeiro conteúdo do container', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (regressão I53): continuação de parágrafo não fabrica definição, expondo [Próximos passos].
    const variantesPositivasI53 = [
      '> texto\n> [Próximos passos]: /x',
      '> > texto\n> > [Próximos passos]: /x',
      '> texto\n[Próximos passos]: /x',
      '> > texto\n> [Próximos passos]: /x',
      '- texto\n  [Próximos passos]: /x',
      '- texto\n[Próximos passos]: /x',
      '> - texto\n>   [Próximos passos]: /x',
      '> - texto\n> [Próximos passos]: /x',
      '> - texto\n[Próximos passos]: /x',
      'texto\n[Próximos passos]: /x',
      'texto\n2. [Próximos passos]: /x',
      '> ```\n> [Próximos passos]: /x\n> ```',
    ];
    for (const defInvalida of variantesPositivasI53) {
      const md = `${baseComOutraSecao}
${defInvalida}

## [Notas][Próximos passos]
- [ ] Passo escondido I53 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `def: ${defInvalida}`).toBe(2);
      expect(parsed.passos, `def: ${defInvalida}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `def: ${defInvalida}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: definições legítimas após branco no mesmo container, primeiro conteúdo do container e raiz.
    const defsLegitimasI53 = [
      '> texto\n>\n> [Próximos passos]: /x',
      '> [Próximos passos]: /x',
      'texto\n> [Próximos passos]: /x',
      '> texto\n> > [Próximos passos]: /x',
      '- [Próximos passos]: /x',
      '- texto\n\n  [Próximos passos]: /x',
      '[Próximos passos]: /x',
    ];
    for (const defValida of defsLegitimasI53) {
      const md = `${baseComOutraSecao}
${defValida}

## [Notas][Próximos passos]
- [ ] Referência legítima não fabrica seção
`;
      expect(parsePadrao(md).contagemSecaoProximosPassos, `def: ${defValida}`).toBe(1);
      expect(validarPadrao(md, { hoje: '2026-12-14' }), `def: ${defValida}`).toEqual({
        ok: true,
        problemas: [],
      });
    }
  });

  it('I54: destino/título de definição na linha seguinte só vale em continuação simples (nunca em abertura de container/bloco: >, -, 1., #, cerca, régua, HTML), preservando continuação simples e definição em 1 linha', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (regressão I54): linha seguinte que abre container ou bloco não é destino de definição.
    const variantesPositivasI54 = [
      '[Próximos passos]:\n- item',
      '[Próximos passos]:\n- /u',
      '[Próximos passos]:\n* /u',
      '[Próximos passos]:\n+ /u',
      '[Próximos passos]:\n1. /u',
      '[Próximos passos]:\n1) /u',
      '[Próximos passos]:\n> /u',
      '[Próximos passos]:\n# /u',
      '[Próximos passos]:\n```\n/u\n```',
      '[Próximos passos]:\n~~~\n/u\n~~~',
      '> [Próximos passos]:\n> ```\n> /u\n> ```',
      '[Próximos passos]:\n---',
      '[Próximos passos]:\n***',
      '[Próximos passos]:\n===',
      '[Próximos passos]:\n<div>',
      '[Próximos passos]:\n<h2>x</h2>',
      '[Próximos passos]:\n\n/u',
      '> [Próximos passos]:\n> - item',
      '> [Próximos passos]:\n> > /u',
    ];
    for (const defInvalida of variantesPositivasI54) {
      const md = `${baseComOutraSecao}
${defInvalida}

## [Notas][Próximos passos]
- [ ] Passo escondido I54 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `def: ${defInvalida}`).toBeGreaterThanOrEqual(2);
      expect(parsed.passos, `def: ${defInvalida}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `def: ${defInvalida}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: destino na linha seguinte simples, título na linha seguinte simples, definição em uma linha.
    const defsLegitimasI54 = [
      '[Próximos passos]:\n/x',
      '[Próximos passos]:\n  <https://example.com/a b>',
      '[Próximos passos]:\n/x\n"título na linha seguinte"',
      "[Próximos passos]: /x\n'título simples'",
      '[Próximos passos]: /x "definição completa numa linha"',
      '> [Próximos passos]:\n> /x',
    ];
    for (const defValida of defsLegitimasI54) {
      const md = `${baseComOutraSecao}
${defValida}

## [Notas][Próximos passos]
- [ ] Referência legítima não fabrica seção
`;
      expect(parsePadrao(md).contagemSecaoProximosPassos, `def: ${defValida}`).toBe(1);
      expect(validarPadrao(md, { hoje: '2026-12-14' }), `def: ${defValida}`).toEqual({
        ok: true,
        problemas: [],
      });
    }
  });

  it('I55: pilha citação/lista retém contexto da lista através de continuação preguiçosa SEM ">" (ordenada/não ordenada, ATX e setext, múltiplas linhas lazy, com/sem branco citado) sem fabricar seção em prosa/outra seção', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (regressão I55): lista preservada após continuação preguiçosa sem '>' (e parcial '>').
    const variantesPositivasI55 = [
      '> - item\nlazy\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> - item\nlazy\n>     ## Próximos passos\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> - item\nlazy 1\nlazy 2\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> 1. item\nlazy\n>\n>     ## Próximos passos\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> 10. item\nlazy 1\nlazy 2\n>\n>      ## Próximos passos\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> - item\nlazy\n>\n>     Próximos passos\n>     ===\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> - item\nlazy\n>     Próximos passos\n>     ---\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> 1. item\nlazy 1\nlazy 2\n>\n>     Próximos passos\n>     ===\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> > - item\nlazy\n> >\n> >     ## Próximos passos\n> > - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> > - item\n> lazy\n> >\n> >     ## Próximos passos\n> > - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
      '> - Próximos\npassos\n>   ===\n> - [ ] Passo escondido I55 — dono: TBD — prazo: 2020-01-01',
    ];
    for (const bloco of variantesPositivasI55) {
      const md = `${baseComOutraSecao}\n${bloco}\n`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `bloco: ${bloco}`).toBe(2);
      expect(parsed.passos, `bloco: ${bloco}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `bloco: ${bloco}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }

    // Negativo: heading de outra seção no mesmo contexto, prosa lazy comum e código indentado (+4 relativo) não fabricam seção.
    const mdNegativoI55 = `${baseComOutraSecao}
> - item
lazy
outra linha lazy
>
>     ## Outra seção
>
>     Outra setext
>     ===

> - item
lazy
>
>       ## Próximos passos

> - item
lazy

    ## Próximos passos

> - item
>
lazy
>
>     ## Próximos passos
`;
    expect(parsePadrao(mdNegativoI55).contagemSecaoProximosPassos).toBe(1);
    expect(validarPadrao(mdNegativoI55, { hoje: '2026-12-14' })).toEqual({
      ok: true,
      problemas: [],
    });
  });

  describe('Rodadas 16 a 18 — referências e containers nos headings', () => {
    function conferir(bloco, detecta, sufixo = '') {
      const passo = detecta ? '\n- [ ] Passo escondido — dono: Russell — prazo: 2020-01-01' : '';
      const md = `${FIXTURE_PADRAO_VALIDO}\n## Outra\n\n${bloco}${passo}${sufixo}\n`;
      expect(parsePadrao(md).contagemSecaoProximosPassos, bloco).toBe(detecta ? 2 : 1);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      if (detecta) {
        expect(res.ok, bloco).toBe(false);
        expect(res.problemas.map((p) => p.codigo), bloco).toContain('passo-vencido');
      } else {
        expect(res, bloco).toEqual({ ok: true, problemas: [] });
      }
    }

    function conferirTitulo(prefixo, titulo, detecta) {
      conferir(`${prefixo}\n\n## ${titulo}`, detecta);
      conferir(`${prefixo}\n\n${titulo}\n===`, detecta);
    }

    it('I59/I60: aplica o mesmo fecho na coleta de referências e nas seções', () => {
      for (const prefixo of ['', '> ', '- ']) {
        const recuo = prefixo === '- ' ? '  ' : prefixo;
        conferirTitulo(`${prefixo}<!-- --!>\n${recuo}[Próximos passos]: /x\n${recuo}-->`, '[N][Próximos passos]', true);
        for (const comentario of ['<!-->', '<!--->', '<!-- normal -->']) {
          conferirTitulo(`${prefixo}${comentario}\n${recuo}[Próximos passos]: /x`, '[N][Próximos passos]', false);
        }
      }
      conferir('<!-->\n## Próximos passos', true, '\n-->');
    });

    it('I61/I66: a troca de marcador abre outra lista apenas no nível ativo', () => {
      for (const inicio of ['-', '*', '+', '1.', '1)']) {
        for (const outro of ['-', '*', '+', '2.', '2)']) {
          conferirTitulo(`${inicio} texto\n${outro} [Próximos passos]: /x`, '[N][Próximos passos]', false);
          conferirTitulo(`> ${inicio} [r]: /x "a\n> ${outro}\n> b"`, '[Próximos][r] passos', false);
        }
      }
      conferir('- item\n123456789) nova lista\n\n    ## Próximos passos', false);
      conferirTitulo('1. foo\n2. bar\n3) [r]: /x', '[[A][r]](/y "Próximos passos")', true);
      for (const inicio of ['texto', '> texto']) {
        conferirTitulo(inicio + '\n2. [Próximos passos]: /x', '[N][Próximos passos]', true);
      }
      // S-chefe (rodada 19): lista dentro de citação faltante — '2.' abre lista nova (§5.1/§5.2).
      for (const inicio of ['> - texto', '> 1. texto']) {
        conferirTitulo(inicio + '\n2. [Próximos passos]: /x', '[N][Próximos passos]', false);
      }
      conferir('1. item\n123456789. irmão\n\n    ## Próximos passos', false);
    });

    it('I62: sublinhado preguiçoso continua o texto, régua ainda interrompe', () => {
      for (const [prefixo, recuo] of [['> ', '> '], ['+ ', '  '], ['> - ', '>   ']]) {
        for (const linha of ['===', '=', '--', '-']) {
          // S-chefe: '-' sem '>' após lista citada abre lista nova, como no item '+' fora de citação.
          const novaLista = (prefixo === '+ ' || prefixo === '> - ') && linha === '-';
          conferirTitulo(`${prefixo}[r]:\n${linha}`, '[Próximos][r] passos', !novaLista);
          conferirTitulo(`${prefixo}[r]:\n${recuo}${linha}`, '[Próximos][r] passos', false);
          conferirTitulo(`${prefixo}texto\n${linha}\n[Próximos passos]: /x`, '[N][Próximos passos]', !novaLista);
        }
        conferirTitulo(`${prefixo}[r]: /x "a\n===\nb"`, '[Próximos][r] passos', true);
        conferirTitulo(`${prefixo}[a\n===\nb]: /x`, '[Próximos][a === b] passos', true);
        conferirTitulo(`${prefixo}texto\n---\n[Próximos passos]: /x`, '[N][Próximos passos]', false);
      }
    });

    it('I63: parênteses soltos só valem escapados ou em destino angular', () => {
      for (const sep of [' ', '\n']) {
        for (const dest of ['2)', '000)', '123456789)', 'x)', 'a(b', 'a b', '<x<y>']) {
          conferirTitulo('[Próximos passos]:' + sep + dest, '[N][Próximos passos]', true);
        }
        for (const dest of ['2\\)', '<2)>', '<a b>', 'a(b(c))', 'a\\(b', '<>']) {
          conferirTitulo('[Próximos passos]:' + sep + dest, '[N][Próximos passos]', false);
        }
      }
    });

    it('I64: exclui as aberturas especiais do tipo 7 e conserva a precedência do tipo 1', () => {
      for (const nome of ['pre', 'SCRIPT', 'Style', 'textarea']) {
        conferirTitulo(`<${nome}/>\n[Próximos passos]: /x`, '[N][Próximos passos]', true);
        conferirTitulo(`<${nome}/>\n\n[Próximos passos]: /x`, '[N][Próximos passos]', false);
        const fim = '\n---\n[Próximos passos]: /x';
        conferirTitulo(`<${nome}/>${fim}`, '[N][Próximos passos]', false);
        for (const attrs of [' ', ' class="x" ', '\t']) {
          conferirTitulo(`<${nome}${attrs}/>${fim}\n</${nome}>`, '[N][Próximos passos]', true);
        }
        conferirTitulo(`</${nome}>${fim}`, '[N][Próximos passos]', true);
        conferirTitulo(`<${nome}-x/>${fim}`, '[N][Próximos passos]', true);
      }
    });

    it('I67: só o texto fora da definição pode formar setext', () => {
      conferir('[Próximos passos]: /x\n===', false);
      conferir('[r]: /x\n"Próximos passos"\n===', false);
      conferir('[r]: /x\nPróximos passos\n===', true);
      const md = `${FIXTURE_PADRAO_VALIDO}\n[nota]: /x\n===\n\n- [ ] Atrasado — dono: Russell — prazo: 2020-01-01\n`;
      expect(validarPadrao(md, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo)).toContain('passo-vencido');
    });

    it('I68: só marcadores que interrompem parágrafo quebram o setext', () => {
      conferir('Nota\n2. Próximos passos\n===', true);
      conferir('Próximos\n*\npassos\n===', true);
      for (const marcador of ['1.', '+', '1)']) {
        conferir(`Próximos\n${marcador} passos\n===`, false);
      }
    });

    it('I69: o rótulo termina no primeiro colchete sem escape', () => {
      conferirTitulo('[a `b]: /y', '[[N][a `b] `]](/z "Próximos passos")', true);
      conferirTitulo('[a <em title="]: /y', '[[N][a <em title="]">]](/z "Próximos passos")', true);
      conferirTitulo('[Próximos passos <https://x/a]: /y', '[N][Próximos passos <https://x/a]b>', false);
      conferirTitulo('[Próximos passos\\]b]: /y', '[N][Próximos passos\\]b]', false);
    });

    it('I70: só espaço e tab completam a linha da tag ou do título', () => {
      for (const fim of [' ', '\t', '\u00a0', '\u2003']) {
        const ascii = fim === ' ' || fim === '\t';
        conferirTitulo(`<span>${fim}\n---\n[r]: /x`, '[[A][r]](/y "Próximos passos")', !ascii);
        conferirTitulo(`[Próximos passos]: /x "t"${fim}`, '[N][Próximos passos]', !ascii);
      }
    });

    it('I71: DEL invalida a URI, til continua válido', () => {
      conferirTitulo('', '[<ab:\x7f>](/x "Próximos passos")', false);
      conferirTitulo('', '[<ab:~>](/x "Próximos passos")', true);
    });

    it('I65: autolink interno deixa visível o título ou rótulo externo', () => {
      for (const interno of ['<https://x/a[b]>', '<ab:>', '<X+1.z:a>', '<a+b@x-y.org>', '<a@b>']) {
        conferirTitulo('', `[A ${interno}](/x "Próximos passos")`, true);
        conferirTitulo('[Próximos passos]: /x', `[${interno}][Próximos passos]`, true);
        conferirTitulo('', interno, false);
      }
      for (const interno of ['<x:a>', '<a@-b>', '<a b@c>', '`<https://x>`', '\\<ab:x>', '<em title="<ab:x>">']) {
        conferirTitulo('', `[${interno}](/x "Próximos passos")`, false);
      }
    });

    it('I52: respeita a paridade dos escapes antes da imagem e do colchete', () => {
      for (const destino of ['(/x)', '[r]', '[]', '']) {
        for (let n = 0; n <= 4; n += 1) {
          const interno = `${'\\'.repeat(n)}![A]${destino}`;
          conferirTitulo('[r]: /x\n[A]: /x', `[${interno}](/y "Próximos passos")`, n % 2 === 1);
        }
      }
      conferirTitulo('', '[\\?[A](/x)](/y "Próximos passos")', true);
      conferirTitulo('', '[!\\[A\\](/x)](/y "Próximos passos")', false);
    });

    it('I55: conserva a lista citada apenas nas continuações preguiçosas', () => {
      for (const [linha, lazy] of [
        // S-chefe (rodada 19): com '>' restaurado o item não casa e o container casado é a
        // citação, então marcador de lista nunca é continuação preguiçosa aqui (§5.1/§5.2).
        ['texto', true], ['[x] texto', true], ['2.texto', true],
        ['2. texto', false], ['0) texto', false], ['123456789) texto', false],
        ['*', false], ['+', false], ['-', false], ['1.', false], ['2)', false],
        ['1. texto', false], ['01) texto', false], ['* texto', false], ['- texto', false],
      ]) {
        for (const titulo of ['## Próximos passos', 'Próximos passos\n>     ===']) {
          conferir(`> - item\n${linha}\n>\n>     ${titulo}`, lazy);
        }
      }
      // S-chefe: '2)' e '*' caem em lista dentro de citação faltante e abrem lista nova.
      conferir('> > 1. item\n> 2) texto\n*\n> >\n> >     ## Próximos passos', false);
      conferir('> > 1. item\n> > texto\n> texto\n> >\n> >     ## Próximos passos', true);
    });

    it('I57: coleta a definição de item irmão e preserva o parágrafo do mesmo item', () => {
      for (const prefixo of [
        '1. texto\n2. ', '0) texto\n32) ', '- texto\n- ', '> 1. texto\n> 2. ',
        '- 1. texto\n  2. ', '> - > 1. texto\n>   > 3. ', '1. texto\n2.\n   ',
        // S-chefe (rodada 19): sem '>' o item da citação não casa; com '>' restaurado o container
        // casado é a citação, logo '2.' abre lista nova e não é continuação preguiçosa (§5.1/§5.2).
        '> - texto\n2. ', '> - texto\n1. ', '> * texto\n3) ',
      ]) {
        conferirTitulo(prefixo + '[r]: /x', '[Próximos][r] passos', true);
        conferirTitulo(prefixo + '[Próximos passos]: /x', '[N][Próximos passos]', false);
      }
      for (const prefixo of ['1. texto\n   ', '> 1. texto\n>    2. ', '> texto\n2. ', 'texto\n2. ']) {
        conferirTitulo(prefixo + '[Próximos passos]: /x', '[N][Próximos passos]', true);
      }
    });

    it('I72: linha só com espaço Unicode não é branco e não encerra heading HTML multilinha', () => {
      for (const esp of [' ', '\f', ' ', '  \t']) {
        conferir(`<h2>Próximos\n${esp}\npassos</h2>`, true);
        conferir(`<h2\n${esp}\n>Próximos passos</h2>`, true);
        conferir(`<h2>Próximos passos\n${esp}\n</h2>`, true);
      }
      // Negativo: linha realmente em branco (só espaço/tab ASCII) encerra o bloco HTML.
      for (const esp of ['', ' ', '\t', '  \t ']) {
        conferir(`<h2>Próximos\n${esp}\npassos</h2>`, false);
        conferir(`<h2\n${esp}\n>Próximos passos</h2>`, false);
      }
    });

    it('I73: código, tag e autolink não atravessam a fronteira do rótulo de referência', () => {
      // Falso positivo: delimitador aberto no rótulo não casa com outro após o ']'.
      conferir('[a `b]: /y\n\n## [N][a `b] [Notas](/z "Próximos passos") `', false);
      conferir("[a <em title=']: /y\n\n## [N][a <em title='] [Notas](/z \"Próximos passos\") '>", false);
      conferir('[a <b]: /y\n\n## [N][a <b] [Notas](/z "Próximos passos") <http://x>', false);
      // Bypass: o code span depois do rótulo contém o título e precisa ser visto como seção.
      conferir('[a `b]: /y\n\n## [N][a `b] ` [Notas](/z "Próximos passos") `', true);
    });

    it('I74: definição de referência não abre parágrafo para a linha seguinte', () => {
      conferir('[r]: /x\n2. ## Próximos passos', true);
      conferir('> [r]: /x\n> 2. ## Próximos passos', true);
      conferir('- [r]: /x\n\n  [s]: /y\n  2. ## Próximos passos', true);
      conferir('[r]: /x\n    <h2>Próximos passos</h2>', false);
      conferir('[r]:\n/x\n    ## Próximos passos', false);
      // Controle: definição dentro de parágrafo não vale, e '2.' segue como continuação.
      conferir('texto\n[r]: /x\n2. ## Próximos passos', false);
      conferir('texto\n[r]: /x\n    ## Próximos passos', false);
    });

    it('I75: link com link/autolink interno não consome destino nem referência após o ]', () => {
      const cauda = ' [Notas](/z "Próximos passos") `';
      // Bypass: o externo é inválido (§6.3), o "(...)" vira texto e a crase abre code span.
      conferir('## [[A](/a)](/x "`")' + cauda, true);
      conferir('## [<https://a>](/x "`")' + cauda, true);
      conferir('## [![[A](/a)](/i)](/x "`")' + cauda, true);
      conferir('[a `b]: /y\n\n## [[A](/a)][a `b]' + cauda, true);
      // Referência colapsada definida consome só o próprio [] (não o destino seguinte).
      conferir('[N]: /y\n\n## [N][](/z "`")' + cauda, true);
      conferir('[N]: /y\n\n## [[A](/a)][N][](/z "`")' + cauda, true);
      // Controles: imagem dentro de link é permitida; [] sem definição deixa `[](...)` ser link.
      conferir('## [![i](/i)](/x "`")' + cauda, false);
      conferir('## [N][](/z "`")' + cauda, false);
      // Falso positivo: com o externo inválido, [r] não é referência dele e "[r](...)" é link.
      for (const interno of ['[X](/x)', '<https://x>', '![[X](/x)](/i)']) {
        conferir(`[r]: /y\n\n## [${interno}][r](/z "Próximos passos")`, false);
        conferir(`## [${interno}][r](/z "Próximos passos")`, false);
      }
      conferir('[r]: /y\n\n## [Notas][r](/z "Próximos passos")', true);
    });

    it('I76: linhas de definição multilinha pertencem à definição', () => {
      // Bypass: continuação preguiçosa da definição não fecha o item da lista.
      conferir('- [r]:\n/x\n\n    ## Próximos passos', true);
      conferir('- [r]:\n/x "a\nb"\n\n    ## Próximos passos', true);
      conferir('- [r]: /x\n"a\nb"\n\n    ## Próximos passos', true);
      conferir('* [r]:\n/x\n\n    <h2>Próximos passos</h2>', true);
      // Falso positivo: título multilinha (aspas duplas/simples/parênteses) contém o "heading".
      for (const [abre, fecha] of [['"', '"'], ["'", "'"], ['(', ')']]) {
        conferir(`[r]: /x ${abre}a\n2. ## Próximos passos\n${fecha}`, false);
        conferir(`[r]:\n/x\n${abre}a\n2. ## Próximos passos\nb${fecha}`, false);
        conferir(`> [r]: /x ${abre}a\n> 2. ## Próximos passos\n> b${fecha}`, false);
        conferir(`- [r]: /x ${abre}a\n  2. ## Próximos passos\n  b${fecha}`, false);
      }
      // Controles I64/I67/I74: definição em parágrafo não vale; linha única segue fechando.
      conferir('texto\n[r]: /x "a\n2. ## Próximos passos\nb"\n\n    ## Próximos passos', false);
      conferir('[r]: /x\n2. ## Próximos passos', true);
    });

    it('I77: recuo parcial em listas aninhadas de citação acumula as larguras', () => {
      for (const [inicio, recuos, integral] of [
        ['> - - texto', ['', ' ', '  ', '   '], '>   '],
        // Recuo >= 4 fica fora: ali a prosa do §5.1 e o cmark divergem (família do suspeito
        // fora de escopo `> texto` + `2.`); abaixo de 4 os dois oráculos concordam.
        ['> - - - texto', ['', '  ', '   '], '>     '],
        ['> 1. - texto', ['', '   '], '>    '],
      ]) {
        for (const recuo of recuos) {
          // Bypass: com '>' restaurado o '2.' não alcança o item mais interno e abre lista nova.
          conferirTitulo(`${inicio}\n${recuo}2. [r]: /x`, '[Próximos][r] passos', true);
          // Falso positivo inverso: a definição vale e o heading é legítimo.
          conferirTitulo(`${inicio}\n${recuo}2. [Próximos passos]: /x`, '[N][Próximos passos]', false);
        }
        // Controle: '>' com recuo integral até o item interno — '2.' é continuação do parágrafo.
        conferirTitulo(`${inicio}\n${integral}2. [Próximos passos]: /x`, '[N][Próximos passos]', false);
      }
      // Recuo que alcança o item mais interno: '2.' é continuação preguiçosa do parágrafo.
      conferirTitulo('> - - texto\n    2. [r]: /x', '[Próximos][r] passos', false);
      conferirTitulo('> - - texto\n    2. [Próximos passos]: /x', '[N][Próximos passos]', true);
      conferirTitulo('> - - - texto\n      2. [Próximos passos]: /x', '[N][Próximos passos]', true);
    });

    it('I78: espaço Unicode não é whitespace estrutural (setext, rótulo, comentário, tag hN)', () => {
      for (const esp of ['\u00a0', '\f', '\u2003']) {
        // Setext: `#`+esp não é ATX, e esp inicial não é recuo — vira parágrafo de setext.
        conferir(`#${esp}Próximos passos\n===`, true);
        conferir(`${esp}# Próximos passos\n===`, true);
        conferir(`texto\n#${esp}Próximos passos\n---`, true);
        // Rótulo: esp distingue rótulos; `[N][Próximos passos]` fica sem definição.
        conferir(`[Próximos${esp}passos]: /x\n\n## [N][Próximos passos]`, true);
        conferir(`[Próximos passos]: /x\n\n## [N][Próximos${esp}passos]`, true);
        conferir(`[Próximos${esp}passos]: /x\n\n## [N][Próximos${esp}passos]`, false);
        // Comentário: o esp que sobra na linha é conteúdo, não linha em branco.
        conferir(`<h2>Próximos\n<!-- nota -->${esp}\npassos</h2>`, true);
        conferir(`<h2>Próximos\n${esp}<!-- nota -->\npassos</h2>`, true);
      }
      // Tag hN: `<h2\u00a0>`/`<h2\f>` não são tag (§6.6) — a linha é parágrafo com texto literal.
      conferir('<h2\u00a0>Próximos passos</h2\u00a0>', false);
      conferir('<h2\f>Próximos passos</h2\f>', false);
      conferir('<h2>Próximos passos</h2\u00a0>', true);
      // Controles ASCII preservados.
      conferir('# Notas\n===', false);
      conferir('[Próximos \t passos]: /x\n\n## [N][Próximos passos]', false);
      conferir('<h2>Próximos <h2 x> passos</h2>', false);
    });

    const reler = '- [ ] Reler antes de despachar.';
    const validarItem = (item) =>
      validarPadrao(FIXTURE_PADRAO_VALIDO.replace(reler, item), { hoje: '2026-12-14' });

    it.each(['<!-- a -->', '<!-- a --> ', '<!-- a -->\t', '  <!-- a -->', '<!-- a --> <!-- b -->',
      '<!-- a\nb -->', '', '   ', '\t'])('I79: branco do fonte em %j', (linha) => {
      const comentario = linha.includes('<!--');
      conferir(`<h2>Próximos\n${linha}\npassos</h2>`, comentario,
        comentario ? '' : '\n- [ ] Oculto — dono: Russell — prazo: 2020-01-01');
      // I84: o comentário tipo 2 interrompe o parágrafo do setext.
      conferir(`Próximos\n${linha}\npassos\n===`, false,
        comentario ? '\n- [ ] Oculto — dono: Russell — prazo: 2020-01-01' : '');
    });

    const vencido = '- [ ] Passo vencido — dono: Russell — prazo: 2020-01-01';
    const validarSecoes = (md, total) => {
      expect(parsePadrao(md).contagemSecaoProximosPassos).toBe(total);
      return validarPadrao(md, { hoje: '2026-12-14' }).problemas.map((p) => p.codigo);
    };

    it.each(['', '<!-- nota -->', '  <!-- nota -->', '<!-- a\nb -->'])(
      'I84a: %j interrompe setext sem esconder passo nem duplicar seção', (linha) => {
        for (const titulo of ['Resumo', 'Próximos passos']) {
          const md = FIXTURE_PADRAO_VALIDO + `\n${titulo}\n${linha}\n===\n\n${vencido}\n`;
          expect(validarSecoes(md, 1)).toEqual(['passo-vencido']);
        }
      });

    it.each(['', '<!-- nota -->'])('I84b: %j encerra a citação antes do setext', (linha) => {
      const md = FIXTURE_PADRAO_VALIDO.replace('## Próximos passos',
        `> nota\n${linha}\nPróximos passos\n===\n${vencido}\n\n## Próximos passos`);
      expect(validarSecoes(md, 2)).toEqual(['secao-duplicada', 'secao-malformada', 'passo-vencido']);
    });

    it.each(['', '<!-- nota -->'])('I84d: %j na raiz interrompe HTML em container', (linha) => {
      conferir(`> <h2>Próximos\n${linha}\n> passos</h2>`, false);
      conferir(`- <h2>Próximos\n${linha}\n  passos</h2>`, false);
    });

    it('I84/I79: comentário com recuo do item preserva o heading HTML', () => {
      conferir('- <h2>Próximos\n  <!-- nota -->\n  passos</h2>', true);
    });

    it.each(['  ## Outra seção', '\n  ## Outra seção\n', '  <h2>Outra</h2>'])(
      'I85: heading %j no item não encerra a releitura', (heading) => {
        for (const inicio of ['texto', '[r]: /x']) {
          expect(validarItem(`- ${inicio}\n${heading}\n${reler}`).ok).toBe(true);
        }
      });

    it.each(['', '<!-- a --> x', '   <!--a-->x', '   <!-- c -->'])(
      'I86/I87: %j interrompe o parágrafo com até três colunas', (linha) => {
        for (const titulo of ['Resumo', 'Próximos passos']) {
          const md = FIXTURE_PADRAO_VALIDO + `\n${titulo}\n${linha}\n===\n\n${vencido}`;
          expect(validarSecoes(md, 1)).toEqual(['passo-vencido']);
        }
        expect(validarItem(`- texto\n${linha}\nNotas\n===\n${reler}`).ok).toBe(false);
        conferir(`> <h2>Próximos\n${linha}\n> passos</h2>`, false);
      });

    it.each(['', '<!-- a\nb -->', '<!-- a\nb --> x', '   <!-- a\nb\n    c -->x'])(
      'I86: o fechamento multilinha em %j não inicia outro setext', (bloco) => {
        const base = FIXTURE_PADRAO_VALIDO;
        expect(validarSecoes(base + `\nResumo\n${bloco}\n===\n\n${vencido}`, 1)).toEqual(['passo-vencido']);
        expect(validarSecoes(base + `\nPróximos passos\n${bloco}\n===\n`, 1)).toEqual([]);
        expect(validarItem(`- texto\n${bloco}\n===\n${reler}`).ok).toBe(true);
        conferir(`- <h2>Próximos\n${bloco}\n  passos</h2>`, false);
        conferir(`> <h2>Próximos\n${bloco}\n> passos</h2>`, false);
      });

    it.each(['<!-- a -->', '<!-- a\nb -->'])('I86: valida passo após %j', (bloco) => {
      expect(validarSecoes(FIXTURE_PADRAO_VALIDO + `\n${bloco} ${vencido}`, 1)).toEqual(['passo-vencido']);
    });

    it('I86/I79: o tipo 6 mantém a sobra visível do fechamento no mesmo item', () => {
      conferir('- <h2>Próximos\n  <!-- a\n  b --> passos</h2>', true);
    });

    it.each(['    x', '    <!-- c -->', '\t<!-- c -->', '     <!-- c -->'])(
      'I87: %j continua o parágrafo setext', (linha) => {
        const md = FIXTURE_PADRAO_VALIDO + `\n## Outra\n\nPróximos passos\n${linha}\n===\n\n${vencido}`;
        expect(validarSecoes(md, 2)).toEqual(['secao-duplicada', 'secao-malformada', 'passo-vencido']);
        expect(validarSecoes(FIXTURE_PADRAO_VALIDO + `\nNotas\n${linha}\n===\n\n- livre`, 1)).toEqual([]);
      });

    it.each(['    ', '\t', '- texto\n\n      '])('I88: código com prefixo %j', (prefixo) => {
      for (const titulo of ['Releitura obrigatória no início de ciclo', 'Próximos passos']) {
        for (const exemplo of [`## ${titulo}`, `<h2>${titulo}</h2>`, `${titulo}\n    ===`]) {
          expect(validarSecoes(FIXTURE_PADRAO_VALIDO + `\n## Outra\n\n${prefixo}${exemplo}`, 1)).toEqual([]);
        }
      }
    });

    it('I88: código no item preserva a validação do próprio passo', () => {
      const codigo = '\n\n      ## Releitura obrigatória no início de ciclo';
      expect(validarSecoes(FIXTURE_PADRAO_VALIDO + codigo, 1)).toEqual([]);
      for (const fim of ['', codigo, '\n\n      ## Próximos passos']) {
        expect(validarSecoes(FIXTURE_PADRAO_VALIDO + '\n- texto' + fim, 1)).toEqual(['passo-malformado']);
      }
    });

    it.each([1, 2, 3])('I88: %i espaços ainda permitem duplicada', (n) => {
      const md = FIXTURE_PADRAO_VALIDO + `\n## Outra\n\n${' '.repeat(n)}## Releitura obrigatória no início de ciclo`;
      expect(validarSecoes(md, 1)).toEqual(['secao-duplicada']);
    });

    it.each(['', '<!-- nota -->', '<!-- nota --> x', 'texto'])(
      'I89: %j encerra HTML do item na releitura', (linha) => {
        for (const inicio of ['texto', '[r]: /x']) {
          const base = `- ${inicio}\n  <h2>Outra`;
          const r = validarItem(`${base}\n${linha}\n## Outra seção\n</h2>\n${reler}`);
          expect(r.problemas.map((p) => p.codigo)).toEqual(['releitura-ausente']);
          expect(validarItem(`${base}\n  <!-- nota -->\n  ## Outra seção\n  </h2>\n${reler}`).ok).toBe(true);
        }
      });

    it.each(['', '\n', '<!-- nota -->\n', 'texto solto\n'])(
      'I90: HTML exige recuo do item antes do passo com %j', (meio) => {
        const base = FIXTURE_PADRAO_VALIDO + '  <h2>Outra\n';
        expect(validarSecoes(base + meio + vencido + '\n</h2>', 1)).toEqual(['passo-vencido']);
        expect(validarSecoes(base + '  continua\n  </h2>', 1)).toEqual([]);
      });

    it('I79: preserva a citação através do comentário e respeita branco relativo real', () => {
      conferir('> <h2>Próximos\n> <!-- nota -->\n> passos</h2>', true);
      conferir('> <h2>Próximos\n>   \n> passos</h2>', false);
    });

    it.each([
      '[r]: /x "a <!-- nota\nb"',
      '[r]: /x "a\n    ```\nb"',
      '[r]: /x "<h2>Próximos passos</h2>"',
      '[r]: /x "<h2>Próximos passos</h2>\nb"',
      '[<h2>Próximos passos</h2>]: /x',
      '[r]: /x "a\n    ## Releitura obrigatória no início de ciclo\nb"',
      '[r]: /x "a\nReavaliação: 2020-01-01\nCadência de reconciliação (horas): 8\nb"',
      '[r]: /x "a\n    <h2>Próximos passos</h2>\nb"',
    ])('I80: definição invisível %j', (def) => conferir(def, false));

    it('I80: título não fornece releitura e referência permanece disponível', () => {
      expect(validarItem(`[r]: /x "a\n    ${reler}\nb"`).problemas.map((p) => p.codigo))
        .toContain('releitura-ausente');
      conferir('[r]: /x "a\nb"\n\n## [N][r] [Notas](/x "Próximos passos")', false);
    });

    it.each(['\u00a0', '\f', '\u2003', ' ', '\t'])('I81: separador %j nos checklists', (esp) => {
      const ascii = esp === ' ' || esp === '\t';
      for (const item of [`-${esp}[ ] Reler guia`, `- [ ]${esp}Reler guia`, `${esp}- [ ] Reler guia`]) {
        expect(validarItem(item).ok).toBe(ascii);
        const md = FIXTURE_PADRAO_VALIDO.replace('- [ ] Executar', item.replace('Reler guia', 'Executar'));
        expect(validarPadrao(md, { hoje: '2026-12-14' }).ok).toBe(ascii);
      }
    });

    it.each(['-', '+', '*', '1.', '1)', '23.', '23)'])('I82: marcador %s antes de link', (m) => {
      conferir(`${m}[Próximos passos](/x)\n===`, true);
      conferir(`${m} [Próximos passos](/x)\n${' '.repeat(m.length + 1)}===`, true);
    });

    it.each(['\u00a0', '\f', '\u2003', ' ', '\t'])('I83: rótulo setext com %j', (esp) => {
      for (const quebra of [esp + '\n', '\n' + esp, esp + '\n' + esp]) {
        const titulo = `[N][Próximos${quebra}passos]\n===`;
        conferir(`[Próximos passos]: /x\n\n${titulo}`, esp !== ' ' && esp !== '\t');
        conferir(`[Próximos${quebra.replaceAll('\n', ' ')}passos]: /x\n\n${titulo}`, false);
      }
    });

    it('I58: blocos HTML 1–5 sobrevivem ao branco até o fecho ou EOF', () => {
      const def = '[Próximos passos]: /x';
      const titulo = '[N][Próximos passos]';
      for (const [abre, fecha] of [
        ['<PRE class="x">', '</pre>'], ['<script>', '</SCRIPT>'], ['<style>', '</style>'],
        ['<textarea>', '</textarea>'], ['<!--', '-->'], ['<?xml', '?>'],
        ['<!DOCTYPE', '>'], ['<![CDATA[', ']]>'],
      ]) {
        conferirTitulo(`${abre}\n\n${def}\n${fecha}`, titulo, true);
        conferirTitulo(`${abre}\n\n${fecha}\n${def}`, titulo, false);
        conferirTitulo(`${abre}${fecha}\n${def}`, titulo, false);
        // Referência anterior ao bloco para testar EOF inclusive em comentário aberto.
        conferir(`## ${titulo}`, true, `\n\n${abre}\n\n${def}`);
        conferirTitulo(`texto\n${abre}\n\n${def}\n${fecha}`, titulo, true);
      }
      conferirTitulo(`> <pre>\n>\n> ${def}\n> </pre>`, titulo, true);
      for (const tag of ['<div>', '<custom-tag>']) {
        conferirTitulo(`${tag}\n\n${def}`, titulo, false);
        conferirTitulo(`${tag}\n${def}`, titulo, true);
      }
    });

    it('I52/I54: só uma interrupção real corta destino, título ou rótulo', () => {
      const titulo = '[[A][r]](/y "Próximos passos")';
      for (const destino of ['*', '+', '1.', '2.']) {
        conferirTitulo(`[r]:\n${destino}`, titulo, true);
        conferirTitulo(`> [r]:\n> ${destino}`, titulo, true);
      }
      conferirTitulo('1. [r]:\n2.', titulo, false);
      conferirTitulo('1. [r]:\n   2.', titulo, true);
      conferirTitulo('[r]:\nx)', titulo, false);
      for (const linha of ['2. r', '0) r', '*', '1)']) {
        conferirTitulo(`[r]: /x "a\n${linha}\nb"`, titulo, true);
        conferirTitulo(`[Próx\n${linha}]: /x`, `[[A][Próx ${linha}]](/y "Próximos passos")`, true);
      }
      for (const linha of ['1. item', '01) item', '* item', '> item', '# item', '---']) {
        conferirTitulo(`[r]: /x "a\n${linha}\nb"`, titulo, false);
        conferirTitulo(`[r]:\n${linha}`, titulo, false);
      }
    });
  });

  it('I56: rótulo de definição de referência multilinha é reconhecido (quebra simples, indentação, espaços múltiplos) casando com uso em 1 linha, rejeitando linha em branco e colchete desbalanceado', () => {
    const baseComOutraSecao = `# Padrão

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo
- [ ] Reler antes de despachar.

## Próximos passos
- [ ] Passo válido — dono: Russell — prazo: 2026-12-20

## Outra
Texto auxiliar.
`;

    // Positivo (referências legítimas multilinha preservadas sem fabricar seção).
    const defsMultilinhaValidasI56 = [
      '[Próximos\npassos]: /x',
      '[Próximos\n  passos]: /x',
      '[Próximos\n    passos]: /x',
      '[Próximos   \n\t   passos]: /x',
      '[\nPróximos\npassos\n]: /x',
      '[Próximos\npassos]:\n/x',
      '> [Próximos\n> passos]: /x',
      '- [Próximos\n  passos]: /x',
    ];
    for (const defValida of defsMultilinhaValidasI56) {
      const md = `${baseComOutraSecao}
${defValida}

## [Notas][Próximos passos]
- [ ] Referência multilinha legítima não fabrica seção
`;
      expect(parsePadrao(md).contagemSecaoProximosPassos, `def: ${defValida}`).toBe(1);
      expect(validarPadrao(md, { hoje: '2026-12-14' }), `def: ${defValida}`).toEqual({
        ok: true,
        problemas: [],
      });
    }

    // Negativo: rótulo cruzando linha em branco, colchete desbalanceado ou abertura de bloco NÃO define referência.
    const defsMultilinhaInvalidasI56 = [
      '[Próximos\n\npassos]: /x',
      '[Próximos [\npassos]: /x',
      '[[Próximos\npassos]]: /x',
      '[Próximos]\npassos]: /x',
      '[Próximos\n- passos]: /x',
      '[Próximos\n> passos]: /x',
      '[Próximos\n# passos]: /x',
      '[Próximos\npassos]\n: /x',
    ];
    for (const defInvalida of defsMultilinhaInvalidasI56) {
      const md = `${baseComOutraSecao}
${defInvalida}

## [Notas][Próximos passos]
- [ ] Passo escondido I56 — dono: TBD — prazo: 2020-01-01
`;
      const parsed = parsePadrao(md);
      expect(parsed.contagemSecaoProximosPassos, `def: ${defInvalida}`).toBe(2);
      expect(parsed.passos, `def: ${defInvalida}`).toHaveLength(2);
      const res = validarPadrao(md, { hoje: '2026-12-14' });
      expect(res.ok, `def: ${defInvalida}`).toBe(false);
      expect(res.problemas.map((p) => p.codigo)).toEqual(
        expect.arrayContaining([
          'secao-duplicada',
          'secao-malformada',
          'passo-sem-dono',
          'passo-vencido',
        ]),
      );
    }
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

    // Erro pós-gravação não pode ser rotulado como "falha ao gravar" quando já gravou.
    const textoPosGravacao = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: true }), {
      gravacoes: { filas: true, estado: true },
      tipoErro: 'erro-pos-gravacao',
      erro: 'Erro pós-gravação ao liberar lock (estado.json.lock): EPERM',
    });
    expect(textoPosGravacao).toContain('Status de gravação: gravado com erro pós-gravação');
    expect(textoPosGravacao).toContain('Erro pós-gravação:');
    expect(textoPosGravacao).not.toContain('falha ao gravar');
    expect(textoPosGravacao).not.toContain('Erro de gravação:');

    // Identifica simulação no markdown e usa categoria estruturada tipoErro (sem regex sobre mensagem/caminho).
    const textoSimulacao = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }), {
      simulacao: true,
    });
    expect(textoSimulacao).toContain('- Simulação: sim');

    const textoRecusa = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }), {
      simulacao: false,
      gravacoes: { filas: false, estado: false },
      tipoErro: 'recusa-pre-gravacao',
      erro: 'Destino de --aplicar (filas.json) diverge das filas do snapshot; recusa sobrescrever sem novo snapshot.',
    });
    expect(textoRecusa).toContain('- Simulação: não');
    expect(textoRecusa).toContain('Status de gravação: recusada pré-gravação');
    expect(textoRecusa).toContain('Recusa pré-gravação:');
    expect(textoRecusa).not.toContain('Erro de gravação:');

    // Categoria estruturada tipoErro não é confundida por palavras-chave no caminho ("recusa", "pos-gravacao").
    const textoCaminhoRecusa = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }), {
      gravacoes: { filas: false, estado: false },
      tipoErro: 'erro-gravacao',
      erro: 'Falha ao gravar filas (/tmp/recusa/filas.json): EACCES',
    });
    expect(textoCaminhoRecusa).toContain('Status de gravação: falha');
    expect(textoCaminhoRecusa).toContain('Erro de gravação:');
    expect(textoCaminhoRecusa).not.toContain('Recusa pré-gravação:');

    const textoCaminhoPos = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: true }), {
      gravacoes: { filas: true, estado: false },
      tipoErro: 'erro-gravacao',
      erro: 'Falha ao gravar estado (/tmp/pos-gravacao/estado.json): ENOSPC',
    });
    expect(textoCaminhoPos).toContain(
      'Status de gravação: sucesso parcial (filas gravadas; falha ao gravar estado)',
    );
    expect(textoCaminhoPos).toContain('Erro de gravação:');
    expect(textoCaminhoPos).not.toContain('Erro pós-gravação:');

    const textoLeituraDestino = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }), {
      gravacoes: { filas: false, estado: false },
      tipoErro: 'erro-leitura-destino',
      erro: 'Falha ao ler destino de --aplicar (filas.json): EACCES',
    });
    expect(textoLeituraDestino).toContain(
      'Status de gravação: recusada pré-gravação (erro de leitura)',
    );
    expect(textoLeituraDestino).toContain('Erro de leitura pré-gravação:');
    expect(textoLeituraDestino).not.toContain('Erro de gravação:');

    const textoLiberacaoLock = formatarRelatorio(reconciliarECorrigir(snap, { aplicar: false }), {
      gravacoes: { filas: false, estado: false },
      tipoErro: 'erro-liberacao-lock',
      erro: 'Erro ao liberar lock (estado.json.lock): EPERM',
    });
    expect(textoLiberacaoLock).toContain('Status de gravação: erro ao liberar lock');
    expect(textoLiberacaoLock).toContain('Erro ao liberar lock:');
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
      writeFile: (caminho, conteudo, opcoes) => {
        if (!caminho.endsWith('.lock')) {
          tentativasEscrita.push(caminho);
        }
        if (path.basename(caminho).startsWith('.filas-out.json.tmp.')) {
          throw new Error('EACCES: permissão negada nas filas');
        }
        memFalhaFilas.io.writeFile(caminho, conteudo, opcoes);
      },
    };
    const codeFalhaFilas = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-out.json', '--estado', 'estado.json'],
      ioFalhaFilas,
    );

    expect(codeFalhaFilas).toBe(1);
    expect(memFalhaFilas.erros.join('\n')).toMatch(/EACCES|permissão negada/i);
    expect(tentativasEscrita).toHaveLength(1);
    expect(path.basename(tentativasEscrita[0])).toMatch(/^\.filas-out\.json\.tmp\./);
    expect(memFalhaFilas.arquivos.has('filas-out.json')).toBe(false);
    expect(memFalhaFilas.arquivos.has('estado.json')).toBe(false);
    expect(memFalhaFilas.arquivos.hasEntradaDireta('filas-out.json.lock')).toBe(false);
    expect(memFalhaFilas.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);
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
      writeFile: (caminho, conteudo, opcoes) => {
        if (path.basename(caminho).startsWith('.estado.json.tmp.')) {
          throw new Error('ENOSPC: sem espaço ao gravar estado');
        }
        memFalhaEstado.io.writeFile(caminho, conteudo, opcoes);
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
    expect(memFalhaEstado.arquivos.hasEntradaDireta('filas-out.json.lock')).toBe(false);
    expect(memFalhaEstado.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);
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
    // I16: recusa por destino divergente pós-reconciliação emite markdown + JSON com divergências, propostas, pendências, gravacoes falsas e erro nomeado.
    expect(memItemNovo.saidas).toHaveLength(3);
    const [mdDiv, , jsonDiv] = memItemNovo.saidas;
    expect(mdDiv).toContain('# Relatório de reconciliação MAMI');
    expect(mdDiv).toContain('## Divergências detectadas');
    expect(mdDiv).toContain('## Correções propostas (não aplicadas)');
    expect(mdDiv).toContain('[PROPOSTA] `fila-issue-fechada-ativa`');
    expect(mdDiv).toContain('## Pendências bloqueantes');
    expect(mdDiv).toContain('Gravações: filas=não, estado=não');
    expect(mdDiv).toContain('Status de gravação: recusada pré-gravação');
    expect(mdDiv).toContain('Recusa pré-gravação:');
    expect(mdDiv).not.toContain('Erro de gravação:');
    expect(mdDiv).toMatch(/diverge/i);
    const payloadDiv = JSON.parse(jsonDiv);
    expect(payloadDiv.divergencias.map((d) => d.codigo)).toEqual(['fila-issue-fechada-ativa']);
    expect(payloadDiv.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
        aplicada: false,
      },
    ]);
    expect(payloadDiv.pendencias.map((p) => p.codigo)).toEqual([
      'fila-issue-fechada-ativa',
      'persistencia-destino-divergente',
    ]);
    expect(mdDiv).toContain('- Pendências bloqueantes: 2');
    expect(mdDiv.match(/^- \[PENDENTE\]/gm)).toHaveLength(2);
    expect(payloadDiv.correcoesAplicadas).toBe(false);
    expect(payloadDiv.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadDiv.erro).toMatch(/diverge/i);

    // I16: destino existente com JSON inválido também emite relatório pós-reconciliação com erro nomeado e zero persistência.
    const memJsonInvalido = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': '{invalido',
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memJsonInvalido.io,
      ),
    ).toBe(1);
    expect(memJsonInvalido.arquivos.get('filas.json')).toBe('{invalido');
    expect(memJsonInvalido.arquivos.has('estado.json')).toBe(false);
    expect(memJsonInvalido.saidas).toHaveLength(3);
    const payloadJsonInv = JSON.parse(memJsonInvalido.saidas[2]);
    expect(payloadJsonInv.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadJsonInv.erro).toMatch(/JSON inválido/i);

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
      const espiao = criarIoEspiaoZeroEscrita(mem.io);

      const code = executarCli(cenario.args, espiao.io);
      expect(code, cenario.nome).toBe(1);
      expect(espiao.obterEscreveu(), cenario.nome).toBe(false);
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
    const memEstrito = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(
          criarSnapshotBase({
            cadenciaHoras: 2,
            agora: '2026-12-14T10:00:00Z',
            ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
          }),
        ),
      },
      { agora: '2026-12-14T10:00:00Z' },
    );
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
    const memReavaliacaoVencida = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(
          criarSnapshotBase({
            agora: '2026-12-29T12:00:00Z',
            ultimaReconciliacaoEm: '2026-12-29T10:00:00Z',
          }),
        ),
      },
      { agora: '2026-12-29T12:00:00Z' },
    );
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
    const memPrimeiraDiv = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': doc2h,
        'snap-primeira-div.json': JSON.stringify(snapPrimeiraDiv),
      },
      { agora: '2026-12-14T09:00:00Z' },
    );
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

    const mem = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': doc2h,
        'snap1.json': JSON.stringify(snapPrimeira),
      },
      { agora: '2026-12-14T09:00:00Z' },
    );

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

    const codeDiv = executarCli(['reconciliar', 'snap-div.json', '--estado', 'estado.json'], {
      ...mem.io,
      agora: '2026-12-14T10:00:00Z',
    });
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
      { ...mem.io, agora: '2026-12-14T12:00:00Z' },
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
      { ...mem.io, agora: '2026-12-14T12:30:00Z' },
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

    const code2 = executarCli(['reconciliar', 'snap2.json', '--estado', 'estado.json'], {
      ...mem.io,
      agora: '2026-12-14T13:30:00Z',
    });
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

  it('B10-R3 (unitário io fiel): writeFile segue symlink pendente; CLI detecta symlink pendente, cadeia, loop e hardlink com zero escrita', () => {
    // Prova de fidelidade do mock: writeFile direto sobre symlink pendente grava no destino.
    const memFiel = criarIoMemoria({}, { symlinks: { 'estado-pendente.json': 'filas.json' } });
    memFiel.io.writeFile('estado-pendente.json', '{"ok":true}');
    expect(memFiel.arquivos.get('filas.json')).toBe('{"ok":true}');

    const snapStr = JSON.stringify(criarSnapshotBase());

    // Symlink pendente estado -> filas (filas ainda inexistente) e cadeia de symlinks pendentes.
    for (const caso of [
      {
        nome: 'symlink pendente estado->filas',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        symlinks: { 'estado.json': 'filas.json' },
      },
      {
        nome: 'cadeia de symlinks pendentes estado->inter->filas',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        symlinks: { 'estado.json': 'inter.json', 'inter.json': 'filas.json' },
      },
      {
        nome: 'hardlink entre --aplicar e --estado',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        arquivosExtra: { 'filas.json': JSON.stringify(criarSnapshotBase().filas) },
        hardlinks: { 'estado.json': 'filas.json' },
      },
      {
        nome: 'hardlink entre --aplicar e snapshot',
        args: ['reconciliar', 'snap.json', '--aplicar', 'hardlink-snap.json'],
        hardlinks: { 'hardlink-snap.json': 'snap.json' },
      },
      {
        nome: 'loop de symlink em --estado',
        args: ['reconciliar', 'snap.json', '--estado', 'loop-a.json'],
        symlinks: { 'loop-a.json': 'loop-b.json', 'loop-b.json': 'loop-a.json' },
      },
      {
        nome: 'colisão de --estado com lock de --aplicar',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'filas.json.lock'],
      },
    ]) {
      const mem = criarIoMemoria(
        {
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': snapStr,
          ...(caso.arquivosExtra ?? {}),
        },
        { symlinks: caso.symlinks, hardlinks: caso.hardlinks },
      );
      const espiao = criarIoEspiaoZeroEscrita(mem.io);
      const code = executarCli(caso.args, espiao.io);
      expect(code, caso.nome).toBe(1);
      expect(espiao.obterEscreveu(), caso.nome).toBe(false);
      expect(mem.saidas, caso.nome).toEqual([]);
      expect(mem.erros.join('\n'), caso.nome).toMatch(/Colisão de caminhos|Symlink/i);
    }
  });

  it('B11: --estado existente só é aceito no esquema estrito {ultimaReconciliacaoEm: <ISO completo>}; outro JSON recusa exit 1 preservando conteúdo', () => {
    const snapSemUltima = criarSnapshotBase();
    delete snapSemUltima.ultimaReconciliacaoEm;
    const snapComUltima = criarSnapshotBase();

    const invalidos = [
      JSON.stringify({ issues: [{ ref: 694, estado: 'despachada' }], merges: [] }),
      JSON.stringify({}),
      JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T09:00:00Z', extra: 1 }),
      JSON.stringify({ ultimaReconciliacaoEm: null }),
      JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14' }),
      JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T09:00:00' }),
      '[]',
      '{json-quebrado',
    ];

    // Recusa inclusive quando snapshot já traz ultimaReconciliacaoEm (arquivo sempre lido e validado).
    for (const snap of [snapSemUltima, snapComUltima]) {
      for (const conteudoInvalido of invalidos) {
        const mem = criarIoMemoria({
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': JSON.stringify(snap),
          'estado.json': conteudoInvalido,
        });
        const code = executarCli(
          ['reconciliar', 'snap.json', '--estado', 'estado.json'],
          mem.io,
        );
        expect(code).toBe(1);
        expect(mem.saidas).toEqual([]);
        expect(mem.erros.join('\n')).toMatch(/Arquivo de estado inválido/i);
        expect(mem.arquivos.get('estado.json')).toBe(conteudoInvalido);
        expect(mem.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);
      }
    }

    // Inexistente -> cria com esquema válido.
    const memNovo = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapSemUltima),
    });
    expect(executarCli(['reconciliar', 'snap.json', '--estado', 'estado-novo.json'], memNovo.io)).toBe(
      0,
    );
    expect(JSON.parse(memNovo.arquivos.get('estado-novo.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
    });
  });

  it('B12/I-A: relógio operacional valida padrão e carimba estado; barra snapshot futuro/velho, não regride --estado e aplica --simulacao', () => {
    // Snapshot 14/12 com relógio operacional 29/12 e reavaliação 28/12 -> reprova (reavaliacao-vencida), zero escrita.
    const memRelogioVencido = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(
          criarSnapshotBase({
            agora: '2026-12-14T12:00:00Z',
            ultimaReconciliacaoEm: '2026-12-14T10:00:00Z',
          }),
        ),
      },
      { agora: '2026-12-29T12:00:00Z' },
    );
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memRelogioVencido.io,
      ),
    ).toBe(1);
    expect(memRelogioVencido.erros.join('\n')).toMatch(/reavaliacao-vencida/i);
    expect(memRelogioVencido.saidas).toEqual([]);
    expect(memRelogioVencido.arquivos.has('filas.json')).toBe(false);
    expect(memRelogioVencido.arquivos.has('estado.json')).toBe(false);

    // Carimba --estado pelo relógio operacional (12:30Z), nunca por snapshot.agora (12:00Z).
    const memCarimbo = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(
          criarSnapshotBase({
            agora: '2026-12-14T12:00:00Z',
            ultimaReconciliacaoEm: '2026-12-14T10:00:00Z',
          }),
        ),
      },
      { agora: '2026-12-14T12:30:00Z' },
    );
    expect(
      executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memCarimbo.io),
    ).toBe(0);
    expect(JSON.parse(memCarimbo.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:30:00.000Z',
    });

    // Snapshot >5min no futuro do relógio operacional -> recusa exit 1 sem escrever; exatamente +5min aceita.
    const memFuturoRecusado = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(criarSnapshotBase({ agora: '2026-12-14T12:05:01Z' })),
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    expect(
      executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memFuturoRecusado.io),
    ).toBe(1);
    expect(memFuturoRecusado.erros.join('\n')).toMatch(/5 minutos no futuro/i);
    expect(memFuturoRecusado.arquivos.has('estado.json')).toBe(false);

    const memFuturoLimite = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(criarSnapshotBase({ agora: '2026-12-14T12:05:00Z' })),
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    expect(
      executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memFuturoLimite.io),
    ).toBe(0);
    expect(JSON.parse(memFuturoLimite.arquivos.get('estado.json'))).toEqual({
      ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
    });

    // Snapshot mais velho que a cadência efetiva (2h) -> recusa sem --simulacao; permitido com --simulacao; --simulacao proíbe --aplicar/--estado.
    const snapHistorico = criarSnapshotBase({
      cadenciaHoras: 2,
      agora: '2026-12-14T09:59:59Z',
      ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    });
    const memVelho = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(snapHistorico),
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    expect(executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memVelho.io)).toBe(1);
    expect(memVelho.erros.join('\n')).toMatch(/mais velho que a cadência efetiva/i);
    expect(memVelho.arquivos.has('estado.json')).toBe(false);

    expect(executarCli(['reconciliar', 'snap.json', '--simulacao'], memVelho.io)).toBe(0);
    expect(JSON.parse(memVelho.saidas[2]).geradoEm).toBe('2026-12-14T09:59:59.000Z');

    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--simulacao', '--aplicar', 'filas.json'],
        memVelho.io,
      ),
    ).toBe(1);
    expect(memVelho.arquivos.has('filas.json')).toBe(false);
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--simulacao', '--estado', 'estado.json'],
        memVelho.io,
      ),
    ).toBe(1);
    expect(memVelho.arquivos.has('estado.json')).toBe(false);

    // --estado nunca regride: instante operacional igual ou anterior ao existente -> recusa/mantém e exit 1.
    const estadoAtual = JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z' });
    for (const relogioRegressao of ['2026-12-14T12:00:00Z', '2026-12-14T11:30:00Z']) {
      const memReg = criarIoMemoria(
        {
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': JSON.stringify(
            criarSnapshotBase({
              agora: relogioRegressao,
              ultimaReconciliacaoEm: '2026-12-14T10:00:00Z',
            }),
          ),
          'estado.json': estadoAtual,
        },
        { agora: relogioRegressao },
      );
      expect(
        executarCli(['reconciliar', 'snap.json', '--estado', 'estado.json'], memReg.io),
      ).toBe(1);
      expect(memReg.arquivos.get('estado.json')).toBe(estadoAtual);
      expect(memReg.erros.join('\n')).toMatch(/regress/i);
      const payloadReg = JSON.parse(memReg.saidas[2]);
      expect(payloadReg.gravacoes).toEqual({ filas: false, estado: false });
      expect(payloadReg.erro).toMatch(/regress/i);
    }
  });

  it('I12 + rótulo pós-gravação: lock exclusivo bloqueia concorrência, libera em finally, rename preserva destino em falha e erro pós-gravação não diz falha ao gravar', () => {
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
    const filasOriginais = JSON.stringify(snap.filas);

    // Lock pré-existente em --aplicar -> recusa exit 1 sem escrever e preserva lock externo.
    const memLock = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': filasOriginais,
      'filas.json.lock': '{"pid":9999}\n',
    });
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        memLock.io,
      ),
    ).toBe(1);
    expect(memLock.erros.join('\n')).toMatch(/Lock exclusivo já existente/i);
    expect(memLock.arquivos.get('filas.json')).toBe(filasOriginais);
    expect(memLock.arquivos.get('filas.json.lock')).toBe('{"pid":9999}\n');
    expect(memLock.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);

    // Falha no rename não trunca o destino existente e limpa temporário + lock.
    const memFalhaRename = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': filasOriginais,
    });
    const ioFalhaRename = {
      ...memFalhaRename.io,
      rename: (origem, destino) => {
        if (destino === path.resolve('filas.json')) {
          throw new Error('EIO: falha no rename');
        }
        memFalhaRename.io.rename(origem, destino);
      },
    };
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        ioFalhaRename,
      ),
    ).toBe(1);
    expect(memFalhaRename.arquivos.get('filas.json')).toBe(filasOriginais);
    expect(memFalhaRename.arquivos.has('estado.json')).toBe(false);
    expect(
      memFalhaRename.arquivos
        .listarEntradas()
        .filter((p) => p.endsWith('.lock') || path.basename(p).includes('.tmp.')),
    ).toEqual([]);

    // Erro pós-gravação (ex.: falha ao liberar lock após gravar) não rotula como "falha ao gravar".
    const memErroPos = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': filasOriginais,
    });
    const ioErroPos = {
      ...memErroPos.io,
      unlink: (caminho) => {
        if (caminho.endsWith('estado.json.lock')) {
          throw new Error('EPERM: falha simulada ao liberar lock');
        }
        memErroPos.io.unlink(caminho);
      },
    };
    expect(
      executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        ioErroPos,
      ),
    ).toBe(1);
    const [mdErroPos, , jsonErroPos] = memErroPos.saidas;
    const payloadErroPos = JSON.parse(jsonErroPos);
    expect(payloadErroPos.gravacoes).toEqual({ filas: true, estado: true });
    expect(payloadErroPos.erro).toMatch(/Erro pós-gravação/i);
    expect(mdErroPos).toContain('Erro pós-gravação:');
    expect(mdErroPos).not.toContain('falha ao gravar');
  });

  it('I-B: ehExecutadoDireto compara via realpath dos dois lados com fallback para path.resolve', () => {
    const alvoReal = path.resolve('/srv/mami/padrao-operacional.mjs');
    const linkExec = path.resolve('/usr/local/bin/mami-padrao');
    const urlModulo = pathToFileURL(alvoReal).href;

    expect(
      ehExecutadoDireto(linkExec, urlModulo, (p) =>
        path.resolve(p) === linkExec ? alvoReal : path.resolve(p),
      ),
    ).toBe(true);

    // Fallback para path.resolve quando realpath lança erro.
    expect(
      ehExecutadoDireto(alvoReal, urlModulo, () => {
        throw new Error('ENOENT');
      }),
    ).toBe(true);
    expect(
      ehExecutadoDireto(linkExec, urlModulo, () => {
        throw new Error('ENOENT');
      }),
    ).toBe(false);
    expect(ehExecutadoDireto('', urlModulo)).toBe(false);
  });

  it('B13/I-C: CLI fora de --simulacao exige snapshot.agora presente e válido antes de lock/escrita; --simulacao e API pura mantêm compatibilidade', () => {
    const snapSemAgora = criarSnapshotBase();
    delete snapSemAgora.agora;

    const casosInvalidos = [
      { nome: 'agora ausente', snap: snapSemAgora },
      { nome: 'agora null', snap: criarSnapshotBase({ agora: null }) },
      { nome: 'agora vazio', snap: criarSnapshotBase({ agora: '' }) },
      { nome: 'agora data-only', snap: criarSnapshotBase({ agora: '2026-12-14' }) },
      { nome: 'agora sem offset', snap: criarSnapshotBase({ agora: '2026-12-14T12:00:00' }) },
      { nome: 'agora lixo', snap: criarSnapshotBase({ agora: 'nao-e-data' }) },
    ];

    for (const caso of casosInvalidos) {
      for (const modo of [
        { rotulo: 'dry-run', args: ['reconciliar', 'snap.json'] },
        {
          rotulo: 'com --aplicar e --estado',
          args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
        },
      ]) {
        const mem = criarIoMemoria({
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': JSON.stringify(caso.snap),
        });
        const espiao = criarIoEspiaoZeroEscrita(mem.io);

        const code = executarCli(modo.args, espiao.io);
        expect(code, `${caso.nome} (${modo.rotulo})`).toBe(1);
        expect(espiao.obterEscreveu(), `${caso.nome} (${modo.rotulo})`).toBe(false);
        expect(mem.saidas, `${caso.nome} (${modo.rotulo})`).toEqual([]);
        expect(mem.erros.join('\n'), `${caso.nome} (${modo.rotulo})`).toMatch(/agora/i);
        expect(mem.arquivos.has('filas.json')).toBe(false);
        expect(mem.arquivos.has('estado.json')).toBe(false);
        expect(mem.arquivos.hasEntradaDireta('filas.json.lock')).toBe(false);
        expect(mem.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);
      }
    }

    // Com --simulacao, snapshot sem agora usa relógio operacional e sai 0.
    const memSim = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(snapSemAgora),
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    expect(executarCli(['reconciliar', 'snap.json', '--simulacao'], memSim.io)).toBe(0);
    expect(JSON.parse(memSim.saidas[2]).geradoEm).toBe('2026-12-14T12:00:00.000Z');

    // API pura mantém compatibilidade documentada quando snapshot.agora é omitido.
    const relatorioPuro = reconciliar(snapSemAgora);
    expect(relatorioPuro.geradoEm).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('temporário EEXIST nunca faz unlink de arquivo alheio (tenta novo nome ou aborta preservando existente)', () => {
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
    const filasOriginais = JSON.stringify(snap.filas);

    // 1) Colisão EEXIST na primeira tentativa de temporário: não unlinka o nome colidente e conclui com novo nome.
    const memRetry = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': filasOriginais,
    });
    let primeiraTempColidente = null;
    const unlinksRetry = [];
    const ioRetry = {
      ...memRetry.io,
      writeFile: (caminho, conteudo, opcoes) => {
        if (path.basename(caminho).includes('.tmp.') && !primeiraTempColidente) {
          primeiraTempColidente = caminho;
          const erro = new Error(`EEXIST: temporário alheio: ${caminho}`);
          erro.code = 'EEXIST';
          throw erro;
        }
        memRetry.io.writeFile(caminho, conteudo, opcoes);
      },
      unlink: (caminho) => {
        unlinksRetry.push(caminho);
        memRetry.io.unlink(caminho);
      },
    };
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar', 'filas.json'], ioRetry)).toBe(0);
    expect(primeiraTempColidente).not.toBeNull();
    expect(unlinksRetry).not.toContain(primeiraTempColidente);
    expect(JSON.parse(memRetry.arquivos.get('filas.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });

    // 2) EEXIST persistente em todas as tentativas: aborta sem nunca chamar unlink em temporário alheio.
    const memAborta = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': filasOriginais,
    });
    const unlinksAborta = [];
    const ioAborta = {
      ...memAborta.io,
      writeFile: (caminho, conteudo, opcoes) => {
        if (path.basename(caminho).includes('.tmp.')) {
          const erro = new Error(`EEXIST: temporário alheio: ${caminho}`);
          erro.code = 'EEXIST';
          throw erro;
        }
        memAborta.io.writeFile(caminho, conteudo, opcoes);
      },
      unlink: (caminho) => {
        unlinksAborta.push(caminho);
        memAborta.io.unlink(caminho);
      },
    };
    expect(executarCli(['reconciliar', 'snap.json', '--aplicar', 'filas.json'], ioAborta)).toBe(1);
    expect(unlinksAborta.filter((p) => path.basename(p).includes('.tmp.'))).toEqual([]);
    expect(memAborta.arquivos.get('filas.json')).toBe(filasOriginais);
    const payloadAborta = JSON.parse(memAborta.saidas[2]);
    expect(payloadAborta.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadAborta.erro).toMatch(/EEXIST/i);
  });

  it('I18: --aplicar aplica correções seguras parciais mesmo com pendência bloqueante restante; estado não avança e exit 1', () => {
    const snapParcial = criarSnapshotBase({
      filas: {
        issues: [
          { ref: 694, estado: 'despachada' },
          { ref: 695, estado: 'aguardando' }, // fechada -> correção segura aplicada
        ],
        merges: [
          { ref: 700, estado: 'aguardando', headSha: SHA_C }, // head divergente -> pendência bloqueante mantida
        ],
      },
      issues: [
        { number: 694, state: 'open' },
        { number: 695, state: 'closed' },
      ],
      prs: [{ number: 700, state: 'open', headSha: SHA_D }],
    });
    const estadoInicial = JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z' });
    const mem = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapParcial),
      'filas.json': JSON.stringify(snapParcial.filas),
      'estado.json': estadoInicial,
    });

    const code = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      mem.io,
    );

    expect(code).toBe(1);
    // Correção segura aplicada em filas.json (695 removida), mas head divergente (#700) preservado.
    expect(JSON.parse(mem.arquivos.get('filas.json'))).toEqual({
      issues: [{ ref: 694, estado: 'despachada' }],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_C }],
    });
    // Estado NÃO avança.
    expect(mem.arquivos.get('estado.json')).toBe(estadoInicial);

    const [md, , jsonStr] = mem.saidas;
    expect(md).toContain('- Simulação: não');
    expect(md).toContain('Gravações: filas=sim, estado=não');
    expect(md).toContain('## Correções aplicadas');
    expect(md).toContain('[APLICADA] `fila-issue-fechada-ativa`');
    expect(md).toContain('## Pendências bloqueantes');
    expect(md).toContain('[PENDENTE] `fila-merge-head-divergente`');

    const payload = JSON.parse(jsonStr);
    expect(payload.simulacao).toBe(false);
    expect(payload.gravacoes).toEqual({ filas: true, estado: false });
    expect(payload.correcoesAplicadas).toBe(true);
    expect(payload.corrigidas).toEqual([
      {
        codigo: 'fila-issue-fechada-ativa',
        fila: 'issues',
        ref: 695,
        acao: 'removido-item-fechado',
        aplicada: true,
      },
    ]);
    expect(payload.pendencias.map((p) => p.codigo)).toEqual(['fila-merge-head-divergente']);
    expect(payload.okDepois).toBe(false);
    expect(payload.okProjetado).toBe(false);
    expect(payload.erro).toBeUndefined();
  });

  it('menores CLI: simulacao boolean JSON+md, --simulacao agora:null = omitido, nlink>1 recusado, lock parcial limpo e erro liberação lock agregado em throw', () => {
    // 1) --simulacao com agora: null equivale a omitido e relatório identifica simulacao: true em JSON + markdown.
    const snapAgoraNull = criarSnapshotBase({ agora: null });
    const memSimNull = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(snapAgoraNull),
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    expect(executarCli(['reconciliar', 'snap.json', '--simulacao'], memSimNull.io)).toBe(0);
    const [mdSimNull, , jsonSimNull] = memSimNull.saidas;
    expect(mdSimNull).toContain('- Simulação: sim');
    const payloadSimNull = JSON.parse(jsonSimNull);
    expect(payloadSimNull.simulacao).toBe(true);
    expect(payloadSimNull.geradoEm).toBe('2026-12-14T12:00:00.000Z');

    // Execução normal identifica simulacao: false em JSON + markdown.
    const memNormal = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(criarSnapshotBase()),
    });
    expect(executarCli(['reconciliar', 'snap.json'], memNormal.io)).toBe(0);
    expect(memNormal.saidas[0]).toContain('- Simulação: não');
    expect(JSON.parse(memNormal.saidas[2]).simulacao).toBe(false);

    // 2) Destino --aplicar ou --estado com múltiplos hardlinks (nlink > 1) é recusado pré-lock com zero escrita.
    const snapStr = JSON.stringify(criarSnapshotBase());
    const estadoValido = JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z' });
    for (const caso of [
      {
        nome: '--aplicar com hardlink externo',
        args: ['reconciliar', 'snap.json', '--aplicar', 'filas.json'],
        hardlinks: { 'filas-alias.json': 'filas.json' },
      },
      {
        nome: '--estado com hardlink externo',
        args: ['reconciliar', 'snap.json', '--estado', 'estado.json'],
        hardlinks: { 'estado-alias.json': 'estado.json' },
      },
    ]) {
      const memHard = criarIoMemoria(
        {
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': snapStr,
          'filas.json': JSON.stringify(criarSnapshotBase().filas),
          'estado.json': estadoValido,
        },
        { hardlinks: caso.hardlinks },
      );
      const espiaoHard = criarIoEspiaoZeroEscrita(memHard.io);
      const codeHard = executarCli(caso.args, espiaoHard.io);
      expect(codeHard, caso.nome).toBe(1);
      expect(espiaoHard.obterEscreveu(), caso.nome).toBe(false);
      expect(memHard.saidas, caso.nome).toEqual([]);
      expect(memHard.erros.join('\n'), caso.nome).toMatch(/hardlink|nlink/i);
    }

    // 3) Lock separado (abrir vs escrever): falha pós-criação em writeFd fecha fd e limpa lock no finally;
    //    falha pré-criação em openExclusive nunca entra em locksAdquiridos nem chama unlink.
    const memLockParcial = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': snapStr,
    });
    let closeChamado = false;
    const unlinksPosCriacao = [];
    const codeLockParcial = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json'],
      {
        ...memLockParcial.io,
        writeFd: () => {
          throw new Error('ENOSPC: falha ao escrever conteúdo do lock');
        },
        closeFd: (fd) => {
          closeChamado = true;
          memLockParcial.io.closeFd(fd);
        },
        unlink: (caminho) => {
          unlinksPosCriacao.push(caminho);
          memLockParcial.io.unlink(caminho);
        },
      },
    );
    expect(codeLockParcial).toBe(1);
    expect(closeChamado).toBe(true);
    expect(unlinksPosCriacao).toEqual([path.resolve('filas.json.lock')]);
    expect(memLockParcial.erros.join('\n')).toMatch(/ENOSPC/i);
    expect(memLockParcial.arquivos.hasEntradaDireta('filas.json.lock')).toBe(false);

    // 3b) Falha pré-criação (EACCES em openExclusive no 2º lock): 1º lock adquirido é limpo, 2º nunca sofre unlink.
    const memLockPreFalha = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': snapStr,
    });
    const unlinksPreFalha = [];
    const codeLockPreFalha = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      {
        ...memLockPreFalha.io,
        openExclusive: (caminho) => {
          if (caminho.endsWith('filas.json.lock')) {
            const erro = new Error('EACCES: permissão negada ao abrir lock');
            erro.code = 'EACCES';
            throw erro;
          }
          return memLockPreFalha.io.openExclusive(caminho);
        },
        unlink: (caminho) => {
          unlinksPreFalha.push(caminho);
          memLockPreFalha.io.unlink(caminho);
        },
      },
    );
    expect(codeLockPreFalha).toBe(1);
    expect(memLockPreFalha.erros.join('\n')).toMatch(/EACCES/i);
    expect(unlinksPreFalha).toEqual([path.resolve('estado.json.lock')]);
    expect(unlinksPreFalha).not.toContain(path.resolve('filas.json.lock'));
    expect(memLockPreFalha.arquivos.hasEntradaDireta('estado.json.lock')).toBe(false);
    expect(memLockPreFalha.arquivos.hasEntradaDireta('filas.json.lock')).toBe(false);

    // 4) Erro de liberação de lock é agregado também quando o bloco interno lança throw (ex.: --estado inválido).
    const memThrowLock = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': snapStr,
      'estado.json': '{"chaveInvalida": 1}',
    });
    const codeThrowLock = executarCli(
      ['reconciliar', 'snap.json', '--estado', 'estado.json'],
      {
        ...memThrowLock.io,
        unlink: (caminho) => {
          if (caminho.endsWith('estado.json.lock')) {
            throw new Error('EPERM: falha ao liberar lock durante throw');
          }
          memThrowLock.io.unlink(caminho);
        },
      },
    );
    expect(codeThrowLock).toBe(1);
    expect(memThrowLock.saidas).toEqual([]);
    const stderrAgregado = memThrowLock.erros.join('\n');
    expect(stderrAgregado).toMatch(/Arquivo de estado inválido/i);
    expect(stderrAgregado).toMatch(/Erro ao liberar lock/i);
    expect(stderrAgregado).toMatch(/EPERM/i);
  });

  it('menores CLI rodada 7: tipoErro estruturado ignora palavras no caminho e falha de leitura do destino é rotulada como erro de leitura pré-gravação', () => {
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

    // 1) Falha ao ler destino de --aplicar (ex.: EACCES) -> tipoErro: 'erro-leitura-destino', rótulo de leitura pré-gravação, zero persistência.
    const memLeituraFalha = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
      'filas.json': JSON.stringify(snap.filas),
    });
    const codeLeituraFalha = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      {
        ...memLeituraFalha.io,
        readFile: (caminho) => {
          if (path.resolve(caminho) === path.resolve('filas.json')) {
            const erro = new Error('EACCES: permissão negada ao ler destino');
            erro.code = 'EACCES';
            throw erro;
          }
          return memLeituraFalha.io.readFile(caminho);
        },
      },
    );
    expect(codeLeituraFalha).toBe(1);
    expect(memLeituraFalha.arquivos.has('estado.json')).toBe(false);
    const [mdLeitura, , jsonLeitura] = memLeituraFalha.saidas;
    expect(mdLeitura).toContain('Status de gravação: recusada pré-gravação (erro de leitura)');
    expect(mdLeitura).toContain('Erro de leitura pré-gravação:');
    expect(mdLeitura).not.toContain('Erro de gravação:');
    const payloadLeitura = JSON.parse(jsonLeitura);
    expect(payloadLeitura.tipoErro).toBe('erro-leitura-destino');
    expect(payloadLeitura.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadLeitura.erro).toMatch(/Falha ao ler destino de --aplicar/i);

    // 2) Caminho contendo "recusa" falhando ao gravar filas -> tipoErro: 'erro-gravacao' (nunca confundido com Recusa pré-gravação).
    const memPathRecusa = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const codePathRecusa = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'recusa/filas.json'],
      {
        ...memPathRecusa.io,
        writeFile: (caminho, conteudo, opcoes) => {
          if (path.basename(caminho).startsWith('.filas.json.tmp.')) {
            throw new Error('EACCES: erro de escrita');
          }
          memPathRecusa.io.writeFile(caminho, conteudo, opcoes);
        },
      },
    );
    expect(codePathRecusa).toBe(1);
    const [mdPathRecusa, , jsonPathRecusa] = memPathRecusa.saidas;
    expect(mdPathRecusa).toContain('Status de gravação: falha');
    expect(mdPathRecusa).toContain('Erro de gravação:');
    expect(mdPathRecusa).not.toContain('Recusa pré-gravação:');
    expect(JSON.parse(jsonPathRecusa).tipoErro).toBe('erro-gravacao');

    // 3) Caminho contendo "pos-gravacao" falhando ao gravar estado após filas gravadas -> tipoErro: 'erro-gravacao' (não 'erro-pos-gravacao').
    const memPathPos = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snap),
    });
    const codePathPos = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'pos-gravacao/estado.json'],
      {
        ...memPathPos.io,
        writeFile: (caminho, conteudo, opcoes) => {
          if (path.basename(caminho).startsWith('.estado.json.tmp.')) {
            throw new Error('ENOSPC: disco cheio');
          }
          memPathPos.io.writeFile(caminho, conteudo, opcoes);
        },
      },
    );
    expect(codePathPos).toBe(1);
    const [mdPathPos, , jsonPathPos] = memPathPos.saidas;
    expect(mdPathPos).toContain(
      'Status de gravação: sucesso parcial (filas gravadas; falha ao gravar estado)',
    );
    expect(mdPathPos).toContain('Erro de gravação:');
    expect(mdPathPos).not.toContain('Erro pós-gravação:');
    const payloadPathPos = JSON.parse(jsonPathPos);
    expect(payloadPathPos.tipoErro).toBe('erro-gravacao');
    expect(payloadPathPos.gravacoes).toEqual({ filas: true, estado: false });
  });

  it('I24: destino --aplicar divergente, JSON inválido ou ilegível retorna okDepois:false e markdown não declara OK final sim mesmo com snapshot limpo', () => {
    const snapLimpo = criarSnapshotBase();

    // 1) Snapshot limpo + destino --aplicar divergente.
    const destinoDivergenteStr = JSON.stringify({
      issues: [
        { ref: 694, estado: 'despachada' },
        { ref: 999, estado: 'aguardando' },
      ],
      merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
    });
    const memDiv = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
      'filas.json': destinoDivergenteStr,
    });
    const codeDiv = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      memDiv.io,
    );
    expect(codeDiv).toBe(1);
    expect(memDiv.arquivos.get('filas.json')).toBe(destinoDivergenteStr);
    expect(memDiv.arquivos.has('estado.json')).toBe(false);
    const [mdDiv, , jsonDiv] = memDiv.saidas;
    expect(mdDiv).toContain('OK inicial: sim');
    expect(mdDiv).toContain('OK final (estado real): não');
    expect(mdDiv).not.toMatch(/OK final[^:\n]*:\s*sim/i);
    expect(mdDiv).toContain('Estado real do destino (--aplicar): não verificado/divergente');
    expect(mdDiv).toContain('- Pendências bloqueantes: 1');
    expect(mdDiv.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdDiv).not.toContain('Nenhuma pendência bloqueante.');
    expect(mdDiv).toContain('Status de gravação: recusada pré-gravação');
    expect(mdDiv).toContain('Recusa pré-gravação:');
    const payloadDiv = JSON.parse(jsonDiv);
    expect(payloadDiv.okAntes).toBe(true);
    expect(payloadDiv.okDepois).toBe(false);
    expect(payloadDiv.okProjetado).toBe(true);
    expect(payloadDiv.destinoDivergente).toBe(true);
    expect(payloadDiv.pendencias).toHaveLength(1);
    expect(payloadDiv.pendencias[0].codigo).toBe('persistencia-destino-divergente');
    expect(payloadDiv.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadDiv.tipoErro).toBe('recusa-pre-gravacao');
    expect(payloadDiv.erro).toMatch(/diverge/i);

    // 2) Snapshot limpo + destino --aplicar com JSON inválido.
    const memJsonInv = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
      'filas.json': '{invalido',
    });
    const codeJsonInv = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      memJsonInv.io,
    );
    expect(codeJsonInv).toBe(1);
    expect(memJsonInv.arquivos.get('filas.json')).toBe('{invalido');
    expect(memJsonInv.arquivos.has('estado.json')).toBe(false);
    const [mdJsonInv, , jsonJsonInv] = memJsonInv.saidas;
    expect(mdJsonInv).toContain('OK inicial: sim');
    expect(mdJsonInv).toContain('OK final (estado real): não');
    expect(mdJsonInv).not.toMatch(/OK final[^:\n]*:\s*sim/i);
    expect(mdJsonInv).toContain('Estado real do destino (--aplicar): não verificado/divergente');
    expect(mdJsonInv).toContain('- Pendências bloqueantes: 1');
    expect(mdJsonInv.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdJsonInv).not.toContain('Nenhuma pendência bloqueante.');
    expect(mdJsonInv).toContain('Status de gravação: recusada pré-gravação');
    expect(mdJsonInv).toContain('Recusa pré-gravação:');
    const payloadJsonInv = JSON.parse(jsonJsonInv);
    expect(payloadJsonInv.okAntes).toBe(true);
    expect(payloadJsonInv.okDepois).toBe(false);
    expect(payloadJsonInv.okProjetado).toBe(true);
    expect(payloadJsonInv.destinoDivergente).toBe(true);
    expect(payloadJsonInv.pendencias).toHaveLength(1);
    expect(payloadJsonInv.pendencias[0].codigo).toBe('persistencia-destino-divergente');
    expect(payloadJsonInv.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadJsonInv.tipoErro).toBe('recusa-pre-gravacao');
    expect(payloadJsonInv.erro).toMatch(/JSON inválido/i);

    // 3) Snapshot limpo + destino --aplicar ilegível (EACCES).
    const memIlegivel = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
      'filas.json': JSON.stringify(snapLimpo.filas),
    });
    const codeIlegivel = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      {
        ...memIlegivel.io,
        readFile: (caminho) => {
          if (path.resolve(caminho) === path.resolve('filas.json')) {
            const erro = new Error('EACCES: permissão negada ao ler filas.json');
            erro.code = 'EACCES';
            throw erro;
          }
          return memIlegivel.io.readFile(caminho);
        },
      },
    );
    expect(codeIlegivel).toBe(1);
    expect(memIlegivel.arquivos.has('estado.json')).toBe(false);
    const [mdIlegivel, , jsonIlegivel] = memIlegivel.saidas;
    expect(mdIlegivel).toContain('OK inicial: sim');
    expect(mdIlegivel).toContain('OK final (estado real): não');
    expect(mdIlegivel).not.toMatch(/OK final[^:\n]*:\s*sim/i);
    expect(mdIlegivel).toContain('Estado real do destino (--aplicar): não verificado/divergente');
    expect(mdIlegivel).toContain('- Pendências bloqueantes: 1');
    expect(mdIlegivel.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdIlegivel).not.toContain('Nenhuma pendência bloqueante.');
    expect(mdIlegivel).toContain('Status de gravação: recusada pré-gravação (erro de leitura)');
    expect(mdIlegivel).toContain('Erro de leitura pré-gravação:');
    const payloadIlegivel = JSON.parse(jsonIlegivel);
    expect(payloadIlegivel.okAntes).toBe(true);
    expect(payloadIlegivel.okDepois).toBe(false);
    expect(payloadIlegivel.okProjetado).toBe(true);
    expect(payloadIlegivel.destinoDivergente).toBe(true);
    expect(payloadIlegivel.pendencias).toHaveLength(1);
    expect(payloadIlegivel.pendencias[0].codigo).toBe('persistencia-destino-divergente');
    expect(payloadIlegivel.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadIlegivel.tipoErro).toBe('erro-leitura-destino');
    expect(payloadIlegivel.erro).toMatch(/Falha ao ler destino de --aplicar/i);
  });

  it('I26: snapshot limpo + destino --aplicar inexistente (ENOENT) cuja criação falha (temporário ou rename) retorna okDepois:false e ausência de persistência explícita em markdown e JSON', () => {
    const snapLimpo = criarSnapshotBase();

    // 1) Falha ao gravar arquivo temporário para destino inexistente.
    const memFalhaTemp = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
    });
    const codeFalhaTemp = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-novo.json', '--estado', 'estado.json'],
      {
        ...memFalhaTemp.io,
        writeFile: (caminho, conteudo, opcoes) => {
          if (path.basename(caminho).startsWith('.filas-novo.json.tmp.')) {
            throw new Error('EACCES: permissão negada ao criar temporário');
          }
          memFalhaTemp.io.writeFile(caminho, conteudo, opcoes);
        },
      },
    );
    expect(codeFalhaTemp).toBe(1);
    expect(memFalhaTemp.arquivos.has('filas-novo.json')).toBe(false);
    expect(memFalhaTemp.arquivos.has('estado.json')).toBe(false);
    const [mdTemp, , jsonTemp] = memFalhaTemp.saidas;
    expect(mdTemp).toContain('OK inicial: sim');
    expect(mdTemp).toContain('OK final (estado real): não');
    expect(mdTemp).not.toMatch(/OK final[^:\n]*:\s*sim/i);
    expect(mdTemp).toContain(
      'Estado real do destino (--aplicar): inexistente (criação falhou; ausência de persistência)',
    );
    expect(mdTemp).toContain('- Pendências bloqueantes: 1');
    expect(mdTemp.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdTemp).not.toContain('Nenhuma pendência bloqueante.');
    expect(mdTemp).toContain('Status de gravação: falha');
    expect(mdTemp).toContain('Erro de gravação:');
    const payloadTemp = JSON.parse(jsonTemp);
    expect(payloadTemp.okAntes).toBe(true);
    expect(payloadTemp.okDepois).toBe(false);
    expect(payloadTemp.okProjetado).toBe(true);
    expect(payloadTemp.destinoNaoPersistido).toBe(true);
    expect(payloadTemp.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadTemp.tipoErro).toBe('erro-gravacao');
    expect(payloadTemp.pendencias).toHaveLength(1);
    expect(payloadTemp.pendencias[0].codigo).toBe('persistencia-destino-nao-criado');
    expect(payloadTemp.erro).toMatch(/EACCES|temporário/i);

    // 2) Falha no rename para destino inexistente (limpa temporário e lock).
    const memFalhaRename = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
    });
    const codeFalhaRename = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-novo.json', '--estado', 'estado.json'],
      {
        ...memFalhaRename.io,
        rename: (origem, destino) => {
          if (destino === path.resolve('filas-novo.json')) {
            throw new Error('EIO: falha simulada no rename');
          }
          memFalhaRename.io.rename(origem, destino);
        },
      },
    );
    expect(codeFalhaRename).toBe(1);
    expect(memFalhaRename.arquivos.has('filas-novo.json')).toBe(false);
    expect(memFalhaRename.arquivos.has('estado.json')).toBe(false);
    expect(
      memFalhaRename.arquivos
        .listarEntradas()
        .filter((p) => p.endsWith('.lock') || path.basename(p).includes('.tmp.')),
    ).toEqual([]);
    const [mdRename, , jsonRename] = memFalhaRename.saidas;
    expect(mdRename).toContain('OK inicial: sim');
    expect(mdRename).toContain('OK final (estado real): não');
    expect(mdRename).not.toMatch(/OK final[^:\n]*:\s*sim/i);
    expect(mdRename).toContain(
      'Estado real do destino (--aplicar): inexistente (criação falhou; ausência de persistência)',
    );
    expect(mdRename).toContain('- Pendências bloqueantes: 1');
    expect(mdRename.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdRename).not.toContain('Nenhuma pendência bloqueante.');
    const payloadRename = JSON.parse(jsonRename);
    expect(payloadRename.okAntes).toBe(true);
    expect(payloadRename.okDepois).toBe(false);
    expect(payloadRename.okProjetado).toBe(true);
    expect(payloadRename.destinoNaoPersistido).toBe(true);
    expect(payloadRename.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadRename.tipoErro).toBe('erro-gravacao');
    expect(payloadRename.pendencias).toHaveLength(1);
    expect(payloadRename.pendencias[0].codigo).toBe('persistencia-destino-nao-criado');
    expect(payloadRename.erro).toMatch(/EIO|rename/i);

    // 3) Regressão positiva: destino inexistente criado com sucesso retorna okDepois:true, exit 0 e sem destinoNaoPersistido.
    const memCriacaoOk = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
    });
    const codeCriacaoOk = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas-novo.json', '--estado', 'estado.json'],
      memCriacaoOk.io,
    );
    expect(codeCriacaoOk).toBe(0);
    expect(memCriacaoOk.arquivos.has('filas-novo.json')).toBe(true);
    expect(memCriacaoOk.arquivos.has('estado.json')).toBe(true);
    const [mdCriacaoOk, , jsonCriacaoOk] = memCriacaoOk.saidas;
    expect(mdCriacaoOk).toContain('OK final (após correções aplicadas): sim');
    expect(mdCriacaoOk).toContain('- Pendências bloqueantes: 0');
    expect(mdCriacaoOk).toContain('- Nenhuma pendência bloqueante.');
    const payloadCriacaoOk = JSON.parse(jsonCriacaoOk);
    expect(payloadCriacaoOk.okDepois).toBe(true);
    expect(payloadCriacaoOk.destinoNaoPersistido).toBeUndefined();
    expect(payloadCriacaoOk.pendencias).toEqual([]);
    expect(payloadCriacaoOk.gravacoes).toEqual({ filas: true, estado: true });

    // 4) Distinção: destino já existente e consistente cuja regravação falha preserva arquivo existente sem marcar destinoNaoPersistido.
    const filasExistentes = JSON.stringify(snapLimpo.filas);
    const memExistenteFalha = criarIoMemoria({
      'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
      'snap.json': JSON.stringify(snapLimpo),
      'filas.json': filasExistentes,
    });
    const codeExistenteFalha = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json'],
      {
        ...memExistenteFalha.io,
        rename: () => {
          throw new Error('EIO: falha ao substituir destino existente');
        },
      },
    );
    expect(codeExistenteFalha).toBe(1);
    expect(memExistenteFalha.arquivos.get('filas.json')).toBe(filasExistentes);
    const [mdExistente, , jsonExistente] = memExistenteFalha.saidas;
    expect(mdExistente).not.toContain('inexistente (criação falhou; ausência de persistência)');
    const payloadExistente = JSON.parse(jsonExistente);
    expect(payloadExistente.destinoNaoPersistido).toBeUndefined();
    expect(payloadExistente.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadExistente.tipoErro).toBe('erro-gravacao');
  });

  it('Menor voto: recusa pré-gravação por regressão de --estado com destino --aplicar inexistente marca destinoNaoPersistido sem criar destino e preserva --estado', () => {
    const snapLimpo = criarSnapshotBase({
      agora: '2026-12-14T12:00:00Z',
      ultimaReconciliacaoEm: '2026-12-14T09:00:00Z',
    });

    // Positivo: --estado igual e futuro em relação ao relógio operacional (relogioMs <= estadoExistenteMs) com --aplicar inexistente.
    for (const estadoExistenteIso of ['2026-12-14T12:00:00.000Z', '2026-12-14T13:00:00.000Z']) {
      const estadoOriginal = JSON.stringify({ ultimaReconciliacaoEm: estadoExistenteIso });
      const mem = criarIoMemoria(
        {
          'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
          'snap.json': JSON.stringify(snapLimpo),
          'estado.json': estadoOriginal,
        },
        { agora: '2026-12-14T12:00:00Z' },
      );

      const code = executarCli(
        ['reconciliar', 'snap.json', '--aplicar', 'filas-novo.json', '--estado', 'estado.json'],
        mem.io,
      );

      expect(code).toBe(1);
      expect(mem.arquivos.has('filas-novo.json')).toBe(false);
      expect(mem.arquivos.get('estado.json')).toBe(estadoOriginal);
      expect(
        mem.arquivos
          .listarEntradas()
          .filter((p) => p.endsWith('.lock') || path.basename(p).includes('.tmp.')),
      ).toEqual([]);
      expect(mem.erros.join('\n')).toMatch(/regress/i);

      const [md, , json] = mem.saidas;
      expect(md).toContain('OK inicial: sim');
      expect(md).toContain('OK final (estado real): não');
      expect(md).not.toMatch(/OK final[^:\n]*:\s*sim/i);
      expect(md).toContain(
        'Estado real do destino (--aplicar): inexistente (criação falhou; ausência de persistência)',
      );
      expect(md).toContain('- Pendências bloqueantes: 1');
      expect(md.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
      expect(md).not.toContain('Nenhuma pendência bloqueante.');
      expect(md).toContain('Status de gravação: recusada pré-gravação');
      expect(md).toContain('Recusa pré-gravação:');
      expect(md).toContain('Gravações: filas=não, estado=não');

      const payload = JSON.parse(json);
      expect(payload.okAntes).toBe(true);
      expect(payload.okDepois).toBe(false);
      expect(payload.okProjetado).toBe(true);
      expect(payload.destinoNaoPersistido).toBe(true);
      expect(payload.gravacoes).toEqual({ filas: false, estado: false });
      expect(payload.tipoErro).toBe('recusa-pre-gravacao');
      expect(payload.pendencias).toHaveLength(1);
      expect(payload.pendencias[0].codigo).toBe('persistencia-destino-nao-criado');
      expect(payload.pendencias[0].detalhe).toMatch(/recusada pré-gravação/i);
      expect(payload.erro).toMatch(/regress/i);
    }

    // Contraparte negativa: quando --aplicar já existe e --estado regrediria, não marca destinoNaoPersistido e preserva ambos intactos.
    const filasExistentes = JSON.stringify(snapLimpo.filas);
    const estadoFuturo = JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T13:00:00.000Z' });
    const memExistente = criarIoMemoria(
      {
        'docs/fluxo/padrao-operacional.md': FIXTURE_PADRAO_VALIDO,
        'snap.json': JSON.stringify(snapLimpo),
        'filas.json': filasExistentes,
        'estado.json': estadoFuturo,
      },
      { agora: '2026-12-14T12:00:00Z' },
    );
    const codeExistente = executarCli(
      ['reconciliar', 'snap.json', '--aplicar', 'filas.json', '--estado', 'estado.json'],
      memExistente.io,
    );
    expect(codeExistente).toBe(1);
    expect(memExistente.arquivos.get('filas.json')).toBe(filasExistentes);
    expect(memExistente.arquivos.get('estado.json')).toBe(estadoFuturo);
    const [mdEx, , jsonEx] = memExistente.saidas;
    expect(mdEx).not.toContain('inexistente (criação falhou; ausência de persistência)');
    expect(mdEx).toContain('Status de gravação: recusada pré-gravação');
    const payloadEx = JSON.parse(jsonEx);
    expect(payloadEx.destinoNaoPersistido).toBeUndefined();
    expect(payloadEx.gravacoes).toEqual({ filas: false, estado: false });
    expect(payloadEx.tipoErro).toBe('recusa-pre-gravacao');
    expect(payloadEx.pendencias).toEqual([]);
  });

  it('Menor chefe + M2 voto: pendência sintética de persistência mantém contagem consistente em formatarRelatorio (cabeçalho vs seção) e no JSON', () => {
    const snapLimpo = criarSnapshotBase();
    const baseLimpa = reconciliarECorrigir(snapLimpo, { aplicar: false });

    const mdDivergenteDireto = formatarRelatorio(baseLimpa, { destinoDivergente: true });
    expect(mdDivergenteDireto).toContain('- OK final (estado real): não');
    expect(mdDivergenteDireto).toContain('- Pendências bloqueantes: 1');
    expect(mdDivergenteDireto.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdDivergenteDireto).toContain('`persistencia-destino-divergente`');

    const mdNaoPersistidoDireto = formatarRelatorio(baseLimpa, { destinoNaoPersistido: true });
    expect(mdNaoPersistidoDireto).toContain('- OK final (estado real): não');
    expect(mdNaoPersistidoDireto).toContain('- Pendências bloqueantes: 1');
    expect(mdNaoPersistidoDireto.match(/^- \[PENDENTE\]/gm)).toHaveLength(1);
    expect(mdNaoPersistidoDireto).toContain('`persistencia-destino-nao-criado`');

    // Negativo: sem divergência nem falha de criação, contagem permanece 0 e sem [PENDENTE].
    const mdLimpoDireto = formatarRelatorio(baseLimpa);
    expect(mdLimpoDireto).toContain('- OK final (estado real): sim');
    expect(mdLimpoDireto).toContain('- Pendências bloqueantes: 0');
    expect(mdLimpoDireto).toContain('- Nenhuma pendência bloqueante.');
    expect(mdLimpoDireto.match(/^- \[PENDENTE\]/gm)).toBeNull();
  });
});

describe('I14: integração filesystem real (tmpdir)', () => {
  const comTmpDir = (fn) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mami-padrao-'));
    try {
      return fn(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('B10-R3 real fs: detecta symlink pendente estado->filas, cadeia pendente, loop e hardlink com zero escrita', () => {
    comTmpDir((dir) => {
      const padraoPath = path.join(dir, 'padrao.md');
      const snapPath = path.join(dir, 'snap.json');
      const filasPath = path.join(dir, 'filas.json');
      const estadoPath = path.join(dir, 'estado.json');
      const linkCadeia = path.join(dir, 'estado-cadeia.json');
      const loopA = path.join(dir, 'loop-a.json');
      const loopB = path.join(dir, 'loop-b.json');

      writeFileSync(padraoPath, FIXTURE_PADRAO_VALIDO, 'utf8');
      writeFileSync(snapPath, JSON.stringify(criarSnapshotBase()), 'utf8');
      // Symlink pendente: filas.json ainda não existe.
      symlinkSync(filasPath, estadoPath);
      symlinkSync(estadoPath, linkCadeia);
      symlinkSync(loopB, loopA);
      symlinkSync(loopA, loopB);

      const saidas1 = [];
      const erros1 = [];
      const codePendente = executarCli(
        [
          'reconciliar',
          snapPath,
          '--padrao',
          padraoPath,
          '--aplicar',
          filasPath,
          '--estado',
          estadoPath,
        ],
        {
          stdout: (t) => saidas1.push(t),
          stderr: (t) => erros1.push(t),
          agora: '2026-12-14T12:00:00Z',
        },
      );
      expect(codePendente).toBe(1);
      expect(saidas1).toEqual([]);
      expect(erros1.join('\n')).toMatch(/Colisão de caminhos/i);
      expect(existsSync(filasPath)).toBe(false);

      const errosCadeia = [];
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasPath,
            '--estado',
            linkCadeia,
          ],
          { stdout: () => {}, stderr: (t) => errosCadeia.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosCadeia.join('\n')).toMatch(/Colisão de caminhos/i);
      expect(existsSync(filasPath)).toBe(false);

      const errosLoop = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', loopA],
          { stdout: () => {}, stderr: (t) => errosLoop.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosLoop.join('\n')).toMatch(/Symlink|loop/i);

      // Hardlink real entre filas-real.json e estado-hardlink.json.
      const filasRealPath = path.join(dir, 'filas-real.json');
      const estadoHardlinkPath = path.join(dir, 'estado-hardlink.json');
      const conteudoFilas = JSON.stringify(criarSnapshotBase().filas);
      writeFileSync(filasRealPath, conteudoFilas, 'utf8');
      linkSync(filasRealPath, estadoHardlinkPath);

      const errosHardlink = [];
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasRealPath,
            '--estado',
            estadoHardlinkPath,
          ],
          { stdout: () => {}, stderr: (t) => errosHardlink.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosHardlink.join('\n')).toMatch(/Colisão de caminhos/i);
      expect(readFileSync(filasRealPath, 'utf8')).toBe(conteudoFilas);
    });
  });

  it('B11 + B12 real fs: valida esquema estrito de --estado, reprova reavaliação pelo relógio operacional, impede regressão e aplica --simulacao', () => {
    comTmpDir((dir) => {
      const padraoPath = path.join(dir, 'padrao.md');
      const snapPath = path.join(dir, 'snap.json');
      const estadoOutroJson = path.join(dir, 'outro.json');
      const estadoPath = path.join(dir, 'estado.json');
      const filasPath = path.join(dir, 'filas.json');

      writeFileSync(padraoPath, FIXTURE_PADRAO_VALIDO, 'utf8');
      writeFileSync(
        snapPath,
        JSON.stringify(
          criarSnapshotBase({
            agora: '2026-12-14T12:00:00Z',
            ultimaReconciliacaoEm: '2026-12-14T10:00:00Z',
          }),
        ),
        'utf8',
      );
      const filasJson = JSON.stringify({ issues: [{ ref: 694, estado: 'despachada' }], merges: [] });
      writeFileSync(estadoOutroJson, filasJson, 'utf8');

      // B11: --estado apontando para JSON de filas recusa exit 1 preservando conteúdo.
      const errosB11 = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', estadoOutroJson],
          { stdout: () => {}, stderr: (t) => errosB11.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosB11.join('\n')).toMatch(/Arquivo de estado inválido/i);
      expect(readFileSync(estadoOutroJson, 'utf8')).toBe(filasJson);

      // B12: snapshot 14/12 com relógio operacional 29/12 e reavaliação 28/12 -> reprova sem gravar nada.
      const errosVencido = [];
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasPath,
            '--estado',
            estadoPath,
          ],
          { stdout: () => {}, stderr: (t) => errosVencido.push(t), agora: '2026-12-29T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosVencido.join('\n')).toMatch(/reavaliacao-vencida/i);
      expect(existsSync(filasPath)).toBe(false);
      expect(existsSync(estadoPath)).toBe(false);

      // B12: criação de estado carimbado pelo relógio operacional (12:15Z) e bloqueio de regressão (12:15Z e 12:10Z).
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', estadoPath],
          { stdout: () => {}, stderr: () => {}, agora: '2026-12-14T12:15:00Z' },
        ),
      ).toBe(0);
      expect(JSON.parse(readFileSync(estadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:15:00.000Z',
      });

      const errosReg = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', estadoPath],
          { stdout: () => {}, stderr: (t) => errosReg.push(t), agora: '2026-12-14T12:10:00Z' },
        ),
      ).toBe(1);
      expect(errosReg.join('\n')).toMatch(/regress/i);
      expect(JSON.parse(readFileSync(estadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:15:00.000Z',
      });

      // B12: --simulacao aceita snapshot histórico (>6h) em dry-run, mas recusa --estado.
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--simulacao'],
          { stdout: () => {}, stderr: () => {}, agora: '2026-12-15T12:00:00Z' },
        ),
      ).toBe(0);
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--simulacao', '--estado', estadoPath],
          { stdout: () => {}, stderr: () => {}, agora: '2026-12-15T12:00:00Z' },
        ),
      ).toBe(1);
    });
  });

  it('I12 + I-B real fs: lock exclusivo, gravação atômica sem sobras, preservação em falha de rename e symlink de execução', () => {
    comTmpDir((dir) => {
      const padraoPath = path.join(dir, 'padrao.md');
      const snapPath = path.join(dir, 'snap.json');
      const filasPath = path.join(dir, 'filas.json');
      const estadoPath = path.join(dir, 'estado.json');
      const lockFilasPath = `${filasPath}.lock`;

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
      const filasOriginais = `${JSON.stringify(snap.filas, null, 2)}\n`;

      writeFileSync(padraoPath, FIXTURE_PADRAO_VALIDO, 'utf8');
      writeFileSync(snapPath, JSON.stringify(snap), 'utf8');
      writeFileSync(filasPath, filasOriginais, 'utf8');

      // Lock pré-existente -> recusa exit 1 sem escrever e preserva lock.
      writeFileSync(lockFilasPath, '{"pid":12345}\n', 'utf8');
      const errosLock = [];
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasPath,
            '--estado',
            estadoPath,
          ],
          { stdout: () => {}, stderr: (t) => errosLock.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosLock.join('\n')).toMatch(/Lock exclusivo já existente/i);
      expect(readFileSync(filasPath, 'utf8')).toBe(filasOriginais);
      expect(existsSync(lockFilasPath)).toBe(true);
      expect(existsSync(estadoPath)).toBe(false);
      rmSync(lockFilasPath);

      // Falha no meio (rename falha) -> destino real não truncado, sem .tmp nem .lock sobrando.
      const errosRename = [];
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasPath,
            '--estado',
            estadoPath,
          ],
          {
            stdout: () => {},
            stderr: (t) => errosRename.push(t),
            agora: '2026-12-14T12:00:00Z',
            rename: () => {
              throw new Error('EIO: erro simulado no rename');
            },
          },
        ),
      ).toBe(1);
      expect(errosRename.join('\n')).toMatch(/EIO: erro simulado no rename/i);
      expect(readFileSync(filasPath, 'utf8')).toBe(filasOriginais);
      expect(existsSync(estadoPath)).toBe(false);
      expect(
        readdirSync(dir).filter((nome) => nome.endsWith('.lock') || nome.includes('.tmp.')),
      ).toEqual([]);

      // Execução normal atômica -> grava filas e estado sem deixar .tmp nem .lock.
      expect(
        executarCli(
          [
            'reconciliar',
            snapPath,
            '--padrao',
            padraoPath,
            '--aplicar',
            filasPath,
            '--estado',
            estadoPath,
          ],
          { stdout: () => {}, stderr: () => {}, agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(0);
      expect(JSON.parse(readFileSync(filasPath, 'utf8'))).toEqual({
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
      });
      expect(JSON.parse(readFileSync(estadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
      });
      expect(
        readdirSync(dir).filter((nome) => nome.endsWith('.lock') || nome.includes('.tmp.')),
      ).toEqual([]);

      // I-B: symlink real apontando para scripts/mami/padrao-operacional.mjs.
      const dirAtual = path.dirname(fileURLToPath(import.meta.url));
      const scriptReal = path.resolve(dirAtual, 'padrao-operacional.mjs');
      const linkScript = path.join(dir, 'mami-cli-link.mjs');
      symlinkSync(scriptReal, linkScript);
      expect(ehExecutadoDireto(linkScript, pathToFileURL(scriptReal).href)).toBe(true);
    });
  });

  it('I15/M1/M3 real fs: --aplicar e --estado via symlink atualizam alvo real preservando o link; aliases compartilham <canonico>.lock e recusam concorrência', () => {
    comTmpDir((dir) => {
      const alvosDir = path.join(dir, 'alvos');
      mkdirSync(alvosDir, { recursive: true });
      const dirLink = path.join(dir, 'alvos-link');
      symlinkSync(alvosDir, dirLink);

      const padraoPath = path.join(dir, 'padrao.md');
      const snapPath = path.join(dir, 'snap.json');
      const alvoFilasPath = path.join(alvosDir, 'filas.json');
      const alvoEstadoPath = path.join(alvosDir, 'estado.json');
      const linkFilasA = path.join(dir, 'link-filas-a.json');
      const linkFilasB = path.join(dir, 'link-filas-b.json');
      const linkFilasViaDir = path.join(dirLink, 'filas.json');
      const linkEstadoA = path.join(dir, 'link-estado-a.json');
      const linkEstadoB = path.join(dir, 'link-estado-b.json');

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
      const filasOriginais = `${JSON.stringify(snap.filas, null, 2)}\n`;

      writeFileSync(padraoPath, FIXTURE_PADRAO_VALIDO, 'utf8');
      writeFileSync(snapPath, JSON.stringify(snap), 'utf8');
      writeFileSync(alvoFilasPath, filasOriginais, 'utf8');

      symlinkSync(alvoFilasPath, linkFilasA);
      symlinkSync(alvoFilasPath, linkFilasB);
      // Symlink pendente para --estado (alvo ainda não existe).
      symlinkSync(alvoEstadoPath, linkEstadoA);
      symlinkSync(alvoEstadoPath, linkEstadoB);

      const alvoFilasCanonico = realpathSync(alvoFilasPath);
      const alvoEstadoCanonico = path.join(realpathSync(alvosDir), 'estado.json');

      // 1) Lock pré-existente no destino canônico recusa todos os aliases (symlinks e diretório symlinkado).
      const lockCanonicoFilas = `${alvoFilasCanonico}.lock`;
      writeFileSync(lockCanonicoFilas, '{"pid":99999}\n', 'utf8');
      for (const alias of [linkFilasA, linkFilasB, linkFilasViaDir]) {
        const errosAlias = [];
        expect(
          executarCli(
            ['reconciliar', snapPath, '--padrao', padraoPath, '--aplicar', alias],
            { stdout: () => {}, stderr: (t) => errosAlias.push(t), agora: '2026-12-14T12:00:00Z' },
          ),
        ).toBe(1);
        expect(errosAlias.join('\n')).toMatch(/Lock exclusivo já existente/i);
        expect(readFileSync(alvoFilasPath, 'utf8')).toBe(filasOriginais);
      }
      rmSync(lockCanonicoFilas);

      // 2) Concorrência real via aliases: execução 1 adquire lock via linkFilasA e execução 2 via linkFilasB é recusada;
      //    ao terminar, alvoFilasPath e alvoEstadoPath são atualizados e os symlinks são preservados.
      let concorrenteRodou = false;
      let codeConcorrente = null;
      const errosConcorrente = [];
      const code1 = executarCli(
        [
          'reconciliar',
          snapPath,
          '--padrao',
          padraoPath,
          '--aplicar',
          linkFilasA,
          '--estado',
          linkEstadoA,
        ],
        {
          stdout: () => {},
          stderr: () => {},
          agora: '2026-12-14T12:00:00Z',
          readFile: (caminho) => {
            const conteudo = readFileSync(caminho, 'utf8');
            if (!concorrenteRodou && path.resolve(caminho) === alvoFilasCanonico) {
              concorrenteRodou = true;
              codeConcorrente = executarCli(
                [
                  'reconciliar',
                  snapPath,
                  '--padrao',
                  padraoPath,
                  '--aplicar',
                  linkFilasB,
                  '--estado',
                  linkEstadoB,
                ],
                {
                  stdout: () => {},
                  stderr: (t) => errosConcorrente.push(t),
                  agora: '2026-12-14T12:00:00Z',
                },
              );
            }
            return conteudo;
          },
        },
      );

      expect(concorrenteRodou).toBe(true);
      expect(codeConcorrente).toBe(1);
      expect(errosConcorrente.join('\n')).toMatch(/Lock exclusivo já existente/i);
      expect(code1).toBe(0);

      // Symlinks preservados (não substituídos por arquivo regular) e alvos reais atualizados.
      expect(lstatSync(linkFilasA).isSymbolicLink()).toBe(true);
      expect(readlinkSync(linkFilasA)).toBe(alvoFilasPath);
      expect(lstatSync(linkEstadoA).isSymbolicLink()).toBe(true);
      expect(readlinkSync(linkEstadoA)).toBe(alvoEstadoPath);
      expect(JSON.parse(readFileSync(alvoFilasPath, 'utf8'))).toEqual({
        issues: [{ ref: 694, estado: 'despachada' }],
        merges: [{ ref: 700, estado: 'aguardando', headSha: SHA_A }],
      });
      expect(JSON.parse(readFileSync(alvoEstadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
      });

      // 3) Segunda execução atualizando --estado já existente via linkEstadoB preserva link e bloqueia concorrência via linkEstadoA.
      const snapLimpo = criarSnapshotBase({ agora: '2026-12-14T12:30:00Z' });
      writeFileSync(snapPath, JSON.stringify(snapLimpo), 'utf8');

      const lockCanonicoEstado = `${alvoEstadoCanonico}.lock`;
      writeFileSync(lockCanonicoEstado, '{"pid":88888}\n', 'utf8');
      const errosLockEstado = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', linkEstadoB],
          { stdout: () => {}, stderr: (t) => errosLockEstado.push(t), agora: '2026-12-14T12:30:00Z' },
        ),
      ).toBe(1);
      expect(errosLockEstado.join('\n')).toMatch(/Lock exclusivo já existente/i);
      expect(JSON.parse(readFileSync(alvoEstadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:00:00.000Z',
      });
      rmSync(lockCanonicoEstado);

      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', linkEstadoB],
          { stdout: () => {}, stderr: () => {}, agora: '2026-12-14T12:30:00Z' },
        ),
      ).toBe(0);
      expect(lstatSync(linkEstadoB).isSymbolicLink()).toBe(true);
      expect(readlinkSync(linkEstadoB)).toBe(alvoEstadoPath);
      expect(JSON.parse(readFileSync(alvoEstadoPath, 'utf8'))).toEqual({
        ultimaReconciliacaoEm: '2026-12-14T12:30:00.000Z',
      });

      // Sem sobras de lock nem temporário em nenhum diretório.
      expect(
        readdirSync(dir).filter((nome) => nome.endsWith('.lock') || nome.includes('.tmp.')),
      ).toEqual([]);
      expect(
        readdirSync(alvosDir).filter((nome) => nome.endsWith('.lock') || nome.includes('.tmp.')),
      ).toEqual([]);
    });
  });

  it('real fs nlink>1: recusa destino --aplicar e --estado com múltiplos hardlinks pré-lock sem escrever', () => {
    comTmpDir((dir) => {
      const padraoPath = path.join(dir, 'padrao.md');
      const snapPath = path.join(dir, 'snap.json');
      const filasPath = path.join(dir, 'filas.json');
      const filasAlias = path.join(dir, 'filas-alias.json');
      const estadoPath = path.join(dir, 'estado.json');
      const estadoAlias = path.join(dir, 'estado-alias.json');

      const snap = criarSnapshotBase();
      const filasConteudo = JSON.stringify(snap.filas);
      const estadoConteudo = JSON.stringify({ ultimaReconciliacaoEm: '2026-12-14T09:00:00.000Z' });

      writeFileSync(padraoPath, FIXTURE_PADRAO_VALIDO, 'utf8');
      writeFileSync(snapPath, JSON.stringify(snap), 'utf8');
      writeFileSync(filasPath, filasConteudo, 'utf8');
      linkSync(filasPath, filasAlias);
      writeFileSync(estadoPath, estadoConteudo, 'utf8');
      linkSync(estadoPath, estadoAlias);

      const errosFilas = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--aplicar', filasPath],
          { stdout: () => {}, stderr: (t) => errosFilas.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosFilas.join('\n')).toMatch(/hardlink|nlink/i);
      expect(readFileSync(filasPath, 'utf8')).toBe(filasConteudo);

      const errosEstado = [];
      expect(
        executarCli(
          ['reconciliar', snapPath, '--padrao', padraoPath, '--estado', estadoPath],
          { stdout: () => {}, stderr: (t) => errosEstado.push(t), agora: '2026-12-14T12:00:00Z' },
        ),
      ).toBe(1);
      expect(errosEstado.join('\n')).toMatch(/hardlink|nlink/i);
      expect(readFileSync(estadoPath, 'utf8')).toBe(estadoConteudo);
      expect(
        readdirSync(dir).filter((nome) => nome.endsWith('.lock') || nome.includes('.tmp.')),
      ).toEqual([]);
    });
  });
});
