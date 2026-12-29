# Filas de despacho de issues e merges (#690)

O GitHub continua sendo a fonte única de existência e prioridade do trabalho.
A rotina consulta `node scripts/prioridade.mjs` e enfileira os números escolhidos
na ordem indicada. Os arquivos registram a ordem de execução e o histórico do
loop. Não mantêm um segundo backlog nem substituem a reserva na issue.

## Onde ficam

- `<git-common-dir>/mami-filas/issues.json` guarda números de issues.
- `<git-common-dir>/mami-filas/merges.json` guarda números de PRs e o
  `headSha` de 40 caracteres hexadecimais de cada entrada.

`node scripts/mami/filas.mjs paths` imprime os dois caminhos absolutos.
Os worktrees do mesmo clone compartilham os arquivos fora da árvore commitada.
Clones independentes precisam apontar para o mesmo diretório compartilhado
com suporte a lock exclusivo e rename atômico para operar uma fila comum.
Em qualquer comando, `--dir` prevalece sobre `MAMI_FILAS_DIR`, que prevalece
sobre o padrão do Git. Sem Git nem destino explícito, o comando falha.

Todo comando, inclusive `paths`, `list`, `proxima` e `auditar`, adquire
`.filas.lock` exclusivo, cria cada arquivo ausente com `{"version":1,"itens":[]}`
e valida as duas filas. A inicialização preserva arquivos existentes.
JSON corrompido, versão desconhecida ou item inválido em qualquer fila
interrompem a operação. O lock cobre também a atualização até a troca
do arquivo temporário por rename.
Se o processo cair e deixar o lock, confirme que nenhum processo o usa
antes de removê-lo manualmente.

## Loop do orquestrador

```text
prioridade.mjs → enqueue issues ─┐
PR pronto → enqueue merges ─────┴→ despachar → executar frente
                                                   ↓
                                                concluir
                                                   ├→ próxima automática → executar frente → …
                                                   └→ sem aguardando → conferir resumo
                                                                         ↓
                                                    sem bloqueadas ou em curso → fila zerada
```

1. Para issues, respeite a prioridade e as reservas do GitHub. Para merges,
   enfileire o PR pronto com o SHA completo do head revisado. A ordem do
   array é FIFO. O motor grava o SHA em minúsculas e remove espaços nas
   extremidades de agente, branch e motivo. Uma referência ativa não pode entrar duas vezes na mesma
   fila. Após conclusão pode voltar, preservando a entrada anterior.
2. Despache com `despachar --regulacao regulacao.json` (#704): o arquivo
   traz `{ padraoTexto, leituras, conversoes?, estadoAnterior?, tarefa: { prioridade,
   custoEstimadoPct? }, contrato: { despacho, reservas? } }` e a fila só
   marca a frente como despachada se o ciclo do despachante (#698)
   validar o padrão e liberar cota/frescor **e** o contrato de despacho (#691) liberar
   DoR/dono exclusivo/TTL. Sem regulação ou sem contrato, barra
   (fail-closed); nenhum caminho da fila contorna ciclo nem contrato.
   `padraoTexto` é o conteúdo de `docs/fluxo/padrao-operacional.json` como string.
   `despacho.issue` precisa ser a ref da fila e `despacho.dono`, o agente;
   `despacho.despachadoEm` ausente é carimbado no despacho. A saída traz
   `ciclo.decisao`, `ciclo.estado` (persista e devolva como
   `estadoAnterior` na próxima regulação), `contrato` e a linha `log` de
   despacho do contrato; o item guarda `contrato { id, dono, porte, aceiteIds, despachadoEm,
   expiraEm }`, e concluir exige o mesmo porte/aceite — não troca TTL nem
   encolhe o aceite depois do despacho. Execute a frente indicada em `proxima`. Issues admitem
   frentes paralelas. Merges têm uma única vaga. A consulta `proxima` só
   mostra a primeira aguardando.
3. Ao terminar, chame `concluir --contrato contrato.json` com a referência
   despachada: o arquivo traz `{ despacho, confirmacao, checkpoints?,
   retorno: { evidencias } }` e a conclusão só fecha se o contrato
   aceitar o retorno (evidência para todo o aceite, dentro do TTL, após a
   confirmação), gravando a mesma evidência no item (`evidencias`) e na
   linha `retorno` do `log` devolvido (`logProxima` traz, separado, o log do
   despacho da próxima quando ela sai na mesma gravação). Para merges, informe o mesmo SHA,
   em maiúsculas ou minúsculas. Uma divergência recusa toda a operação.
   A CLI aceita `--head-sha` apenas em `merges enqueue` e `merges concluir`.
   A próxima só é despachada na mesma gravação com
   `--regulacao-proxima regulacao.json` liberada pelo ciclo e pelo
   contrato dela; sem regulação ou com negativa, a conclusão fica
   registrada, a próxima permanece aguardando e `proximaSegurada` traz o
   motivo — concluir nunca despacha contornando a regulação. Execute a
   `proxima` devolvida diretamente, sem repetir `despachar`. Repita a
   cada conclusão. Se a rotina cair após a gravação, consulte `list` e
   reconcilie as despachadas com a execução real antes de retomar.
   `--segurar-proxima` (`segurarProxima: true` na função) segura a próxima
   mesmo com regulação disponível; ela permanece em `resumo.aguardando`,
   com `proxima=null` e `filaVazia=false`, até um `despachar` explícito.
4. `concluir` retorna `filaVazia=true` somente quando todas as entradas
   estão concluídas. Com `proxima=null` e `filaVazia=false`, confira
   `resumo.aguardando`, `bloqueadas` e `resumo.despachada` para identificar pendências.
   Bloquear exige motivo, libera a vaga e preserva `despachadoEm` se já
   houve despacho. Desbloquear remove essa data e o motivo. O item volta
   a aguardar na posição original e só volta a contar na auditoria após
   novo despacho. Se o loop já parou, retome com `despachar`.
5. Audite periodicamente com a lista completa de despachos observados
   pelo orquestrador, inclusive os feitos fora das filas.

O motor só registra transições. O orquestrador inicia os agentes e realiza
as ações externas. O script não usa secrets ou workflows e não faz nem
autoriza merge. Para entrar em `dev`, continuam obrigatórios CI verde e
revisão cruzada com zero bloqueantes no head exato. Produção e `master`
continuam exclusivas do Welder.

## Exemplo isolado

```bash
export MAMI_FILAS_DIR="$(mktemp -d)"
node scripts/mami/filas.mjs paths
node scripts/mami/filas.mjs issues enqueue --ref 690 --agent equipe --branch feat/filas-canonicas-690
node scripts/mami/filas.mjs issues enqueue --ref 692
node scripts/mami/filas.mjs issues bloquear --ref 692 --reason "aguarda revisão"
node scripts/mami/filas.mjs issues list
node scripts/mami/filas.mjs issues desbloquear --ref 692
node scripts/mami/filas.mjs issues proxima
# regulacao-690.json / regulacao-692.json: { leituras, conversoes, tarefa,
# contrato: { despacho } } com despacho.issue = ref e despacho.dono = agente
node scripts/mami/filas.mjs issues despachar --agent equipe --regulacao regulacao-690.json
# contrato-690.json: { despacho, confirmacao, retorno: { evidencias } }
node scripts/mami/filas.mjs issues concluir --ref 690 --contrato contrato-690.json \
  --regulacao-proxima regulacao-692.json  # já despacha 692 se os dois lados liberarem
node scripts/mami/filas.mjs issues concluir --ref 692 --contrato contrato-692.json  # filaVazia=true

sha=0123456789abcdef0123456789abcdef01234567
node scripts/mami/filas.mjs merges enqueue --ref 691 --head-sha "$sha"
node scripts/mami/filas.mjs merges despachar --regulacao regulacao-691.json
node scripts/mami/filas.mjs merges concluir --ref 691 --head-sha "$sha" --contrato contrato-691.json
node scripts/mami/filas.mjs auditar --despachado issues:690 --despachado issues:692 --despachado merges:691
unset MAMI_FILAS_DIR
```

## Evidência de adoção

**A adoção permanece em 0% até a rotina real consumir e atualizar as filas
de ponta a ponta.** O exemplo isolado só testa o motor. Obtenha os eventos
reais de uma fonte independente das filas, pois derivá-los de `list` ocultaria
os desvios. Cada despacho real consome uma ocorrência com `despachadoEm`
do mesmo par fila e referência durante a comparação. Dois despachos de
`issues:1` exigem duas entradas consumidas. Cada excedente aparece em
`foraDaFila` e zera o percentual.

Com os arquivos do exemplo, se a rotina também despachou a issue 700 por
fora, acrescente `--despachado issues:700` à auditoria. O resultado será
`fracao: "3/4"`, `foraDaFila: [{"fila":"issues","ref":700}]` e
`operacionalPercent: 0`. Basta um desvio. Sem nenhum `despachadoEm` ou
com lista real vazia (`0/0`), também dá 0%. Só há 100% com consumo e
todos os eventos correspondendo a itens com `despachadoEm` na fila correta,
inclusive bloqueados após o despacho. A CLI emite JSON e sai com código 2 em recusa ou auditoria
de 0%, e 0 em sucesso.
