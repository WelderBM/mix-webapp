# Frentes isoladas: worktree por agente, com registro (#671)

Frentes paralelas dependiam de disciplina de fatia; isto transforma em
estrutura verificável, sem duplicar o que já existe:

- `scripts/wt-new.mjs` cria o worktree e já barra a mesma branch em
  dois worktrees; `scripts/wt-clean.mjs` remove worktree mergeado com
  5 guardas (principal, limpo, mergeado em `dev`, sem PR aberto, fora
  de `scripts/wt-keep.txt`).
- A reserva na issue (AGENTS.md §7) continua o registro humano.
- O delta (#671) é `scripts/mami/frentes.mjs`: registro legível por
  máquina de **quem** está em **qual worktree/branch**, com **quais
  arquivos-alvo**, conferido antes de começar e antes do push.

O registro padrão fica no `git-common-dir`
(`<git-common-dir>/mami-frentes.json`): o mesmo arquivo para todos os
worktrees do repo, fora da árvore commitada — registrar uma frente não
gera commit nem conflito. `--file` (ou `MAMI_FRENTES_FILE`) troca o
destino. Não é workflow, não usa secrets e não autoriza merge: o gate
continua CI verde + revisão cruzada com 0 bloqueantes para `dev`;
produção/`master` só do Welder.

## Fluxo de uma frente

```bash
# 1. worktree próprio (existente)
node scripts/wt-new.mjs feat/minha-fatia --new --from dev

# 2. registrar ANTES de escrever: agente, branch, worktree, alvos
node scripts/mami/frentes.mjs register \
  --agent claude --issue 671 \
  --branch feat/minha-fatia \
  --worktree /caminho/mix-webapp-wt3 \
  --target scripts/mami/frentes.mjs \
  --target docs/mami/frentes.md
# colisão com frente ativa (mesma branch, mesmo worktree ou alvo
# sobreposto, incl. diretório ancestral) → recusado na hora, exit 2

# 3. antes do push, dentro do worktree: prova de não-colisão.
# Os alterados são derivados do git (dev...HEAD sem renames + working
# tree, as duas pontas de rename contam); --changed só soma à lista,
# nunca substitui — lista parcial não esconde alteração fora do escopo.
node scripts/mami/frentes.mjs check --branch feat/minha-fatia
# tocar alvo de outra frente ativa, sair do escopo declarado, não
# estar registrado ou branch atual diferente da declarada
# → {"ok":false,...} / erro, exit 2

# 4. ao mergear ou abandonar: arquivar (nunca apagar a entrada)
node scripts/mami/frentes.mjs close --branch feat/minha-fatia \
  --status merged --merged-sha <sha-completo-do-merge>
node scripts/mami/frentes.mjs close --branch feat/outra \
  --status abandoned --reason "pausada; trabalho fica na branch"
```

O `register` confere contra o git real: o worktree precisa ser a raiz
de um checkout, na branch declarada e limpo — declaração que diverge
do checkout é recusada. `merged` exige `--merged-sha` (40 hex) que
prove o merge desta frente (ancestral de `dev` e contendo os
commits da branch, por ancestralidade ou patch-id equivalente);
feche antes de apagar a branch local (o `register` grava a base
`baseSha` para distinguir merge de branch vazia); `abandoned` exige `--reason`
dizendo onde ficou o trabalho. Arquivar libera branch, worktree e
alvos para uma frente nova; o histórico fica no registro.

## Limpeza

Quem remove worktree continua sendo `scripts/wt-clean.mjs` (dry-run
por padrão, `--yes` para remover). A regra do registro é fail-closed:
só frente **mergeada**, com working tree limpo, branch confirmada
mergeada em `dev`, sem PR aberto e fora da keep-list é elegível.
Frente abandonada ou não mergeada **nunca** é limpa automaticamente —
trabalho não mergeado se preserva na branch/worktree até decisão
humana. Fato não verificado conta como impedimento. Antes de
`wt-clean --yes`, a decisão do registro é consultável e sai com
exit 2 se não for elegível:

```bash
node scripts/mami/frentes.mjs cleanup-check --branch feat/minha-fatia \
  --clean --merged-into-dev --no-open-pr --not-keep-listed
```

## Evidência em fração

```bash
node scripts/mami/frentes.mjs verify
# {"active":2,"isolated":2,"fraction":"2/2","collisions":[],"merged":5,"abandoned":1}
```

`fraction` é frentes ativas registradas sem colisão / frentes ativas
registradas, para o painel/ledger do piloto (#614) — frente que não
se registrou não entra no denominador, então a fração mede o
registro, não dispensa a reserva na issue. Colisão presente (ex.: registro
legado editado à mão) sai listada em `collisions` e o comando retorna
exit 2. Registro corrompido ou entrada inválida também falha fechado,
sem ignorar nada em silêncio; se sobrar `mami-frentes.json.lock` de um
registro interrompido, confira que nenhum processo está gravando e
apague o `.lock` à mão.
