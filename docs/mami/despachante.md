# Despachante e regulação de cota

A fatia 2 da #689 (issue #698) aplica o [travessão preditivo](travessao.md) por agente. Antes de iniciar trabalho, o coordenador coleta as leituras, passa as tarefas ao ciclo e consulta **`despachos[i].permitido` para cada tarefa**. Mesmo com o agente livre, o custo ou um cruzamento distante pode impedir o despacho. Desde #704, `filas.mjs` consulta este ciclo por dentro de `despachar`/`concluir`: nenhum despacho da fila contorna a regulação nem o [contrato de despacho](contrato-despacho.md). Por agente, o ciclo desconta do saldo atual e do projetado os custos já autorizados na ordem de entrada, inclusive P0. Uma tarefa autorizada com `estado: "rodando"` também reserva margem no lote. Negativas não consomem margem. Para despachos sucessivos, consulte novamente com o consumo atualizado.

## Coleta

O coordenador usa as sessões locais já autenticadas. O módulo recebe texto ou JSON e não abre sessão, consulta rede ou lê credenciais. Em coleta ao vivo, marque o início da consulta em UTC. Para arquivos históricos use o instante original da medição, nunca a hora de abrir o arquivo.

```sh
modulo=scripts/mami/despachante.mjs
captura=$(date -u +%FT%TZ)
agy usage | node "$modulo" parse --fonte agy --lido-em "$captura" > agy.json

captura=$(date -u +%FT%TZ)
TZ=UTC claude -p "/usage" | node "$modulo" parse --fonte claude --lido-em "$captura" > claude.json
```

O Codex só emite `token_count` com uso. Em ociosidade a leitura pode vencer e impedir trabalho não essencial. O coordenador pode incluir na leitura `semAtividadeDesde` (ISO com fuso) para declarar que desde esse instante o agente não teve tarefa em execução nem recebeu novo despacho. Se ele for anterior ou igual a `lidoEm`, o ciclo marca `frescor.estendidoPorDeclaracao`, dispensa o limite de idade e usa o saldo lido sem desconto. Cada janela vencida volta a 100% na avaliação, com reset estimado a partir de agora em 5h ou 7 dias e marca `avaliacao.reset5hEstimado` ou `avaliacao.resetSemanalEstimado`. Ao renovar a janela de 5h, a avaliação ignora as amostras herdadas da janela vencida e preserva o histórico gravado. Amostras e taxa explícitas da leitura continuam valendo. Se apenas a semana vencer, a série de 5h continua válida. Declaração inválida ou posterior à leitura não estende o frescor. A declaração vale só para o ciclo e depende do controle do coordenador. Uma tarefa do agente com `estado: "rodando"` na entrada invalida a declaração. Para o Codex, aponte `SESSAO` para o JSONL da sessão em uso. O exemplo usa `jq` apenas no shell. Se faltar evento ou carimbo, interrompa a coleta dessa fonte e mantenha suas tarefas no ciclo, sem leitura.

```sh
evento=$(jq -c 'select(.payload.type == "token_count" and .payload.rate_limits.limit_id == "codex")' "$SESSAO" | tail -n 1)
captura=$(printf '%s\n' "$evento" | jq -r '.timestamp')
printf '%s\n' "$evento" | node "$modulo" parse --fonte codex --lido-em "$captura" > codex.json
```

- `parseAgyUsage` lê TSV com grupo, limite, percentual restante e reset ISO. Cada grupo precisa de `Weekly Limit Remaining` e `Five Hour Limit Remaining`. A lista contém `agy-gemini` para Gemini Models e `agy-claude-gpt` para Claude and GPT models, conforme os grupos presentes. Preserve o TAB final. Se o reset de 5h vier vazio com 100% restante, presume-se que a janela começa agora. O parser soma 5h a `lidoEm` e marca `janela5h.resetEstimado: true`. Nos demais casos, reset vazio vira `null` e impede trabalho não essencial.
- `parseClaudeUsage` retorna um objeto `claude-code`. Lê `Current session` e `Current week (all models)`, subtrai o uso de 100 e interpreta `Dec 14, 8:10am (UTC)` ou `Dec 20, 2am (GMT)` inclusive na virada do ano. O reset deve ocorrer em até 5h na sessão e 7 dias na semana. O parser aceita até dois minutos para trás por truncamento da tela e preserva o horário exibido. O ciclo exige reset futuro, portanto repita a coleta se já venceu. Outros fusos geram erro.
- `parseCodexRateLimits` retorna um objeto `codex`. Aceita os limites diretamente, em `rate_limits` ou em `payload.rate_limits`, como objeto ou JSON. Exige janelas primária de 300 e secundária de 10080 minutos, desconta `used_percent` de 100 e converte `resets_at` de segundos Unix para ISO.

Os três parsers recebem `(entrada, { lidoEm })`. Instantes aceitam ISO com fuso ou `Date` na API. Formato inesperado, percentual fora de 0 a 100 ou carimbo inválido gera erro. Use apenas arquivos de coletas bem-sucedidas.

## Ciclo

O exemplo usa um arquivo `conversoes.json` com as conversões-semente positivas conhecidas pelo coordenador para cada agente. A semente é o ponto de partida. Uma recalibração válida governa o cálculo do piso na ausência de conversão explícita na leitura. Exemplo de formato ilustrativo, sem valores reais de cota, para um agente fictício — `{"agente-exemplo": 10}`.

Com os três arquivos acima e uma lista de tarefas em `tarefas.json`, o coordenador pode montar a entrada assim. Use o mesmo caminho de estado local entre chamadas.

```sh
jq -s --rawfile padraoTexto docs/fluxo/padrao-operacional.json '{padraoTexto: $padraoTexto, leituras: (.[0] + [.[1], .[2]]), tarefas: .[3], conversoes: .[4]}' agy.json claude.json codex.json tarefas.json conversoes.json > entrada.json
node scripts/mami/despachante.mjs ciclo --file entrada.json --estado .local/cotas.json
```

A cada ciclo (#694), releia [o JSON versionado](../fluxo/padrao-operacional.json) e envie o texto UTF-8 exato em `padraoTexto`. Em filas, use `regulacao.padraoTexto` ou `regulacaoProxima.padraoTexto`. O ciclo valida pela data de Boa Vista de `agora` e devolve `padrao.versao` e `padrao.sha256` (em filas, `ciclo.padrao` no despacho autorizado e `padrao` na raiz do erro da CLI). Ausência ou falha de validação restringe o ciclo e barra todas as tarefas, inclusive P0, com motivo por tarefa e detalhes em `padrao.erros`. A conclusão anterior continua válida.

Sem `--estado`, a CLI usa `estadoAnterior` da entrada ou começa vazia e não grava. Sem `--file`, lê stdin. A CLI usa o relógio atual se faltar `agora`. A função pura `regularCiclo(entrada)` exige esse instante. Exemplo reproduzível com piso de 42% e cruzamento às 12h15 UTC, usando uma conversão de simulação.

```sh
jq --rawfile padraoTexto docs/fluxo/padrao-operacional.json '. + {padraoTexto: $padraoTexto}' <<'JSON' | node scripts/mami/despachante.mjs ciclo
{
  "agora": "2026-12-13T12:00:00Z",
  "leituras": [{
    "agente": "codex", "lidoEm": "2026-12-13T12:00:00Z",
    "janela5h": { "restantePct": 45, "resetEm": "2026-12-13T13:00:00Z" },
    "semanal": { "restantePct": 52.5, "resetEm": "2026-12-20T12:00:00Z" },
    "janelasAteResetSemanal": 10, "taxaConsumoPctPorHora": 12
  }],
  "conversoes": { "codex": 10 },
  "tarefas": [{ "id": "fila", "agente": "codex", "prioridade": "P2" }]
}
JSON
```

A saída JSON vai para stdout e as transições também aparecem em stderr. Código **0** indica parse bem-sucedido ou ciclo com padrão válido e sem agente restrito. **2** indica padrão ausente ou inválido ou restrição em algum agente. **1** indica erro, com `ok: false` e `erro`. Em erro, não despache.

1. O ciclo reúne agentes de leituras e tarefas. Envie no máximo uma leitura por agente. Sem leitura, sem carimbo válido ou com data futura, o estado fica desconhecido. A leitura ainda é aceita exatamente no limite de `idadeMaximaLeituraMin` (15 minutos por padrão). Sem declaração válida de ociosidade, só uma idade superior ao limite torna a leitura velha e o estado desconhecido. Uma leitura fora de ordem é descartada. O ciclo reavalia a última leitura persistida com o desconto de idade calculado desde o `lidoEm` dela. Se ela venceu, retorna desconhecido sem alterar a memória. Só uma restrição mais forte gera transição, log e persistência. Empate ou relaxamento preserva o estado anterior em silêncio, inclusive se era desconhecido. Consulte `frescor.ok`, `idadeMin` e `motivo`. Só tarefas essenciais válidas (P0 ou `essencial: true`) passam em desconhecido, com aviso.
2. Para leituras aceitas sem declaração válida, o ciclo subtrai do saldo de 5h a taxa explícita ou inferida das amostras multiplicada pela idade em horas. Da semana subtrai esse gasto multiplicado pela conversão e dividido por 100, quando conhecida. Ambos têm mínimo zero. Sem taxa conhecida, mantém os saldos lidos e não projeta consumo. O ciclo avalia a cota e aplica `transicionar`. Em `agentes[nome]`, compare `avaliacao` com `estadoEfetivo` para ver a histerese. Após restrição, uma avaliação livre com margem de pelo menos 2 p.p. gera `retomada-automatica` em `eventos` e `log`, sem reinício manual.
3. O estado efetivo orienta `podeDespachar` e, quando restrito, `planejarDegradacao`. Inclua `tipo`, `estado: "rodando"` e `custoEstimadoPct` quando aplicáveis. A saída reúne despachos na ordem de entrada e cortes por agente na ordem do travessão. Manter uma tarefa em execução não concede permissão para iniciar outra.
4. Contrato no ciclo (#704): tarefa com `contrato: { despacho, reservas?, confirmacao?, checkpoints?, retorno? }` só é liberada se o contrato (#691) também liberar — DoR, dono exclusivo e TTL via `avaliarCiclo`, com `despacho.dono` igual ao agente e `despacho.id` igual à tarefa; contrato já fechado não redespacha. A decisão vem em `despachos[i].contrato` (`liberado`, `estado`, `motivos`, `expiraEm`) e tarefa barrada pelo contrato não consome margem do lote. Com `exigirContrato: true` na entrada, tarefa sem contrato barra (fail-closed); é o modo que `filas.mjs` sempre usa. Sem exigir e sem contrato, a consulta é legada e exige padrão válido e decide pela cota, com `contrato: null`.
5. `planejarReconsultas` devolve marcos em ordem temporal, com agente, instante `em` e motivo. No exemplo, o agente já está em recuperação e agenda alerta às 12h10, cruzamento às 12h15 e reset às 13h00. Só entram marcos estritamente futuros. O de 15 min exige estado efetivo livre e o de 5 min é omitido em alerta ou bloqueado. Agente restrito com reset futuro ganha reconsulta no reset mesmo sem projeção.

O coordenador aplica os cortes, despacha, retoma e agenda novas medições pelo cron ou hook existente. Mantenha o ciclo regular de 15 minutos, consulte antes de despachar e substitua marcos antigos pelos recalculados. O módulo decide e registra. Não cria workflow, usa secrets ou autoriza merge ou produção.

## Histórico e recalibração

`baseRecalibracao` guarda a primeira leitura válida do agente na janela. Variações de até 60 segundos no reset de 5h preservam a série e a base. Variação maior ou subida do saldo de 5h reinicia ambas. Variação superior a 60 segundos no reset semanal reinicia a base. `recalibrarConversao` compara a base com a nova leitura e exige quedas acumuladas de pelo menos 5 p.p. nas 5h e 2 p.p. na semana. A estimativa é `100 × queda semanal / queda de 5h`.

Ao iniciar ou reiniciar a base, o ciclo fixa `referenciaRecalibracao` na última conversão recalibrada positiva persistida ou, na falta dela, na semente positiva. Estados antigos sem esse campo usam a mesma regra na primeira avaliação. Cada estimativa fica entre metade e o dobro dessa referência até a próxima base. Sem ambas as fontes, a referência fica em `null` e o ciclo usa a medida diretamente durante toda a base. Valores antigos não positivos de `conversaoRecalibrada` são descartados. Se os dois percentuais forem iguais aos de `ultimaLeitura`, o ciclo não recalibra, mesmo com `lidoEm` mais recente.

A precedência é `leitura.conversaoPpSemanalPorJanela`, recalibração nova, recalibração persistida e, por fim, a semente `conversoes[agente]`. Sem conversão, o agente fica desconhecido. O ciclo informa `conversao.usada`, `origem` e `recalibrada` e guarda a estimativa mesmo com configuração explícita. Sem taxa ou amostras próprias, o travessão usa o histórico da janela atual.

`lerEstado`, `salvarEstado` e `executarCicloPersistido` são assíncronos. Arquivo ausente inicia `{"version":1,"agentes":{}}`. JSON corrompido, histórico inválido ou versão desconhecida interrompe o ciclo. Com `--estado`, o arquivo prevalece sobre a entrada. Um lock exclusivo cobre leitura, decisão e gravação por arquivo temporário com PID e UUID próprios de cada gravação, com fsync antes do rename. O token do lock registra PID, hostname e horário de início. O ciclo remove o lock e tenta de novo se o PID local não existe ou, sem PID válido, após 30 segundos pelo mtime. O teto absoluto é de 10 minutos pelo mtime. Acima dele, o ciclo remove o lock e tenta novamente mesmo com PID vivo.

Cada chave em `agentes` guarda `estado`, `reset5hEm`, `atualizadoEm`, `ultimaLeitura`, `baseRecalibracao`, `referenciaRecalibracao` (número positivo ou null), `amostras` (até 48 instantes distintos da janela), `conversaoRecalibrada` (número ou null) e `eventos` (últimos 50). As duas leituras podem ser null. Guardam `lidoEm`, `janela5h` e `semanal` com `restantePct` e `resetEm`, além de `resetEstimado` nas 5h quando informado. Preservam também os campos fornecidos `janelasAteResetSemanal`, `janelasPorDia`, `reservaSemanalPct`, `taxaConsumoPctPorHora`, `conversaoPpSemanalPorJanela` e `amostras`. Leituras e amostras conservam os valores originais, sem desconto de idade ou renovação por ociosidade. Agentes ausentes das tarefas e leituras mantêm seu histórico.
