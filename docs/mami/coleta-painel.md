# Coleta do painel de saúde MAMI (#711)

Execute na raiz do repositório com Node e `gh` autenticado. Estes comandos
consultam as 48 horas encerradas às 08h de Boa Vista em 14/12/2026 e permitem
regerar o [painel](painel-saude.md) a partir do arquivo salvo.

```sh
node scripts/mami/coleta-painel.mjs --repo WelderBM/mix-webapp --base dev --agora 2026-12-14T12:00:00Z --janela-horas 48 --saida entrada.json
node scripts/mami/painel-saude.mjs entrada.json --agora 2026-12-14T12:00:00Z --janela-horas 48
```

Guarde o horário e a duração junto com o arquivo. O JSON contém apenas
`merges`, `paradas` e `percentuaisExternos`. Os padrões são o repositório,
a base e a duração acima, com o instante atual para `--agora`. As duas
bordas da janela são inclusivas.

- Sem `--saida`, a coleta imprime JSON. Com `--saida`, grava o JSON no arquivo.
- `--painel` imprime Markdown. Pode ser combinado com `--saida` para guardar o JSON também.
- Os avisos vão para stderr. Erro de uso, dados inválidos, falha do `gh api`,
  busca incompleta ou paginação inconclusiva encerram com código 2 e stdout
  vazio. Cada consulta tem limite de 100 páginas de 100 itens. A busca aceita
  até 1.000 resultados e confere o total retornado.

A execução usa a autenticação local do GitHub CLI. Nenhum workflow ou
secret novo é necessário. Agendar por workflow depende de decisão do Welder
porque esses arquivos são restritos.

## Merges e reverts

A coleta percorre PRs fechados da base por atualização decrescente até
encontrar uma atualização anterior à janela. Em `github-pr#N`, `pr` vem de
`number`, `mergedAt` de `merged_at` e `sha` de `merge_commit_sha`. PR fechado
sem merge fica fora. O corpo do PR pode faltar ou ser nulo.

A CLI pagina os commits sem `until` nem `since` e segue `parents[0]` desde a
ponta atual da base. Com `--agora` no passado, um corte por data poderia
iniciar a cadeia em uma branch incorporada depois. Commits posteriores a
`--agora` servem apenas para percorrer a cadeia.
Só essa cadeia first-parent gera merges e reverts diretos. Os laterais só contam via PR na base.
Sem cabeça ou sem cruzar o início da janela em até 100 páginas, a coleta
encerra com código 2. Janelas históricas antigas podem atingir esse teto
mesmo quando o intervalo solicitado é curto.

Entre os commits da cadeia na janela, um SHA já associado a PR
mergeado é ignorado. Os demais com mais de um pai geram merge direto com
`pr: null`, `sha` do commit, `mergedAt` de `commit.committer.date` e
`fonte` igual a `github-commit:<sha7>`.

Uma linha que começa com `Reverts WelderBM/mix-webapp#710` no corpo do PR
identifica o PR alvo #710 e tem prioridade. Sem essa linha, a coleta procura
`This reverts commit <sha>` no corpo ou na mensagem do commit (prefixo único
de pelo menos sete hexadecimais) e depois tenta `Revert #710` no título do
PR ou na primeira linha do commit. O prefixo `Revert ` indica um revert,
mas `Revert "feat: x (#695)"` sozinho não resolve o alvo. O número entre
parênteses identifica a issue.

Sem alvo válido, `montarEntrada` devolve avisos com fonte e motivo. A CLI
imprime os avisos em stderr e encerra com código 2, sem stdout, sem gravar
JSON e sem publicar o painel. Se o merge alvo for anterior à janela, amplie
`--janela-horas` até incluí-lo. A coleta recusa publicar uma contagem
incompleta. Um revert que também é merge conta como merge próprio.
Um commit comum pode reverter sem somar um merge.

`revertAt` registra o primeiro revert resolvido, inclusive após 48 horas.
Só o painel aplica o limite de 48 horas. Sem revert observado até `--agora`,
o valor é nulo. Para fechar a coorte, rode novamente pelo menos 48 horas
depois do último merge, ampliando a janela para manter os merges originais.

## Esperas registradas

- A fonte primária são as labels `precisa-de-voce` e `precisa-da-dona`.
  Para cada uma, entram issues e PRs com a label atualizados desde o início
  da janela e todos os abertos com ela, mesmo antigos. A coleta também consulta
  `GET repos/<repo>/issues/events`, do evento mais recente ao mais antigo,
  até encontrar um evento anterior à janela. Eventos `labeled` e `unlabeled`
  dessas labels entre o início e agora, inclusive, incluem o item mesmo
  que ele já tenha perdido a label. Se uma janela longa esgotar as 100 páginas
  de eventos sem concluir a consulta, a coleta falha para evitar subcontagem.
  Na timeline de cada item,
  `labeled` abre e `unlabeled` ou `closed` fecha. Reaplicação abre outra
  espera. A fonte é `github-label:<label>#N`.
- A busca `repo:WelderBM/mix-webapp "estado: blocker" in:comments` acompanha
  `--repo`. Cada comentário aceito por `comentario.mjs` com estado
  `blocker` abre uma espera em `created_at`. O próximo comentário estruturado
  válido com outro estado no mesmo item ou o fechamento encerra a espera.
  A fonte é `github-comentario-blocker#N:<id>`. Usam-se `closed_at` e os
  fechamentos da timeline, inclusive se o item foi reaberto.

Eventos posteriores à foto ficam fora. No mesmo segundo, o fechamento é
processado por último. Intervalos de fontes diferentes que se sobrepõem ou
se tocam no mesmo número viram uma parada com as fontes unidas por ` + `.
Números diferentes contam separadamente. Só entram esperas que tocam a
janela, com `inicio` e `fim` originais. Em curso, `fim` é nulo. O painel recorta.

A busca pode demorar a indexar comentários de blocker. Edições posteriores
também podem mudar uma consulta histórica. O arquivo salvo preserva a foto.
Parada mede espera registrada por label ou blocker. Ociosidade sem registro
fica invisível e ausência de medição não equivale a zero.

## Percentuais externos

Sem `--percentuais`, a lista fica vazia. O arquivo deve conter um array JSON,
por exemplo `[{"nome":"revisados","numerador":3,"denominador":4,"formula":"revisados / total * 100"}]`.
Cada nome deve ser texto não vazio. Com fórmula textual não vazia, os dois
números devem ser finitos e não negativos. Denominador zero indica ausência
de medição. Sem fórmula ou com `estimativa: true`, só saem o nome e
`estimativa: true`. Descartar os números evita apresentar estimativas como medições.
