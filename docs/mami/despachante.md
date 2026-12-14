# Despachante e regulação de cota

A fatia 2 da #689 (issue #698) aplica o [travessão preditivo](travessao.md) por agente. Antes de iniciar trabalho, o coordenador coleta as leituras, passa as tarefas ao ciclo e consulta **`despachos[i].permitido` para cada tarefa**. Mesmo com o agente livre, o custo ou um cruzamento distante pode impedir o despacho. A avaliação de cada tarefa usa o mesmo saldo. Para despachos sucessivos, consulte novamente com o consumo atualizado.

## Coleta

O coordenador usa as sessões locais já autenticadas. O módulo recebe texto ou JSON e não abre sessão, consulta rede ou lê credenciais. Em coleta ao vivo, marque o início da consulta em UTC. Para arquivos históricos use o instante original da medição, nunca a hora de abrir o arquivo.

```sh
modulo=scripts/mami/despachante.mjs
captura=$(date -u +%FT%TZ)
agy usage | node "$modulo" parse --fonte agy --lido-em "$captura" > agy.json

captura=$(date -u +%FT%TZ)
claude -p "/usage" | node "$modulo" parse --fonte claude --lido-em "$captura" > claude.json
```

Para o Codex, aponte `SESSAO` para o JSONL da sessão em uso. O exemplo usa `jq` apenas no shell. Se faltar evento ou carimbo, interrompa a coleta dessa fonte e mantenha suas tarefas no ciclo, sem leitura.

```sh
evento=$(jq -c 'select(.payload.type == "token_count" and .payload.rate_limits.limit_id == "codex")' "$SESSAO" | tail -n 1)
captura=$(printf '%s\n' "$evento" | jq -r '.timestamp')
printf '%s\n' "$evento" | node "$modulo" parse --fonte codex --lido-em "$captura" > codex.json
```

- `parseAgyUsage` lê TSV com grupo, limite, percentual restante e reset ISO. Cada grupo precisa de `Weekly Limit Remaining` e `Five Hour Limit Remaining`. A lista contém `agy-gemini` para Gemini Models e `agy-claude-gpt` para Claude and GPT models, conforme os grupos presentes. Preserve o TAB final. Reset vazio vira `null` e impede trabalho não essencial até a janela começar e uma nova leitura trazer o reset.
- `parseClaudeUsage` retorna um objeto `claude-code`. Lê `Current session` e `Current week (all models)`, subtrai o uso de 100 e interpreta `Dec 14, 8:10am (UTC)` ou `Dec 20, 2am (GMT)` pela próxima ocorrência a partir da coleta, inclusive na virada do ano. Outros fusos geram erro.
- `parseCodexRateLimits` retorna um objeto `codex`. Aceita os limites diretamente, em `rate_limits` ou em `payload.rate_limits`, como objeto ou JSON. Exige janelas primária de 300 e secundária de 10080 minutos, desconta `used_percent` de 100 e converte `resets_at` de segundos Unix para ISO.

Os três parsers recebem `(entrada, { lidoEm })`. Instantes aceitam ISO com fuso ou `Date` na API. Formato inesperado, percentual fora de 0 a 100 ou carimbo inválido gera erro. Use apenas arquivos de coletas bem-sucedidas.

## Ciclo

Com os três arquivos acima e uma lista de tarefas em `tarefas.json`, o coordenador pode montar a entrada assim. Use o mesmo caminho de estado local entre chamadas.

```sh
jq -s '{leituras: (.[0] + [.[1], .[2]]), tarefas: .[3]}' agy.json claude.json codex.json tarefas.json > entrada.json
node scripts/mami/despachante.mjs ciclo --file entrada.json --estado .local/cotas.json
```

Sem `--estado`, a CLI usa `estadoAnterior` da entrada ou começa vazia e não grava. Sem `--file`, lê stdin. A CLI usa o relógio atual se faltar `agora`. A função pura `regularCiclo(entrada)` exige esse instante. Exemplo reproduzível com piso de 42% e cruzamento às 12h15 UTC, usando uma conversão de simulação.

```sh
node scripts/mami/despachante.mjs ciclo <<'JSON'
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

A saída JSON vai para stdout e as transições também aparecem em stderr. Código **0** indica parse bem-sucedido ou ciclo sem agente restrito. **2** indica restrição em pelo menos um agente avaliado. **1** indica erro, com `ok: false` e `erro`. Em erro, não despache.

1. O ciclo reúne agentes de leituras e tarefas. Envie no máximo uma leitura por agente. Sem leitura, sem carimbo válido, com data futura, anterior à última medição persistida ou idade acima de `idadeMaximaLeituraMin` (15 por padrão, inclusive no limite), o estado fica desconhecido. Consulte `frescor.ok`, `idadeMin` e `motivo`. Só tarefas essenciais válidas (P0 ou `essencial: true`) passam em desconhecido, com aviso.
2. O ciclo avalia a cota e aplica `transicionar`. Em `agentes[nome]`, compare `avaliacao` com `estadoEfetivo` para ver a histerese. Após restrição, uma avaliação livre com margem de pelo menos 2 p.p. gera `retomada-automatica` em `eventos` e `log`, sem reinício manual.
3. O estado efetivo orienta `podeDespachar` e, quando restrito, `planejarDegradacao`. Inclua `tipo`, `estado: "rodando"` e `custoEstimadoPct` quando aplicáveis. A saída reúne despachos na ordem de entrada e cortes por agente na ordem do travessão. Manter uma tarefa em execução não concede permissão para iniciar outra.
4. `planejarReconsultas` devolve marcos em ordem temporal, com agente, instante `em` e motivo. No exemplo, recuperação imediata às 12h00, alerta às 12h10, cruzamento às 12h15 e reset às 13h00. Marcos passados são descartados. Agente restrito com reset futuro ganha reconsulta no reset mesmo sem projeção.

O coordenador aplica os cortes, despacha, retoma e agenda novas medições pelo cron ou hook existente. Mantenha o ciclo regular de 15 minutos, consulte antes de despachar e substitua marcos antigos pelos recalculados. Consuma cada marco imediato uma vez para evitar repetir o mesmo ciclo. O módulo decide e registra. Não cria workflow, usa secrets ou autoriza merge ou produção.

## Histórico e recalibração

`recalibrarConversao` compara duas medições do mesmo agente com os dois resets inalterados. Exige queda de pelo menos 5 p.p. nas 5h para reduzir ruído e queda semanal não negativa. A estimativa é `100 × queda semanal / queda de 5h`. Uma queda de 10 p.p. nas 5h e de 1 p.p. na semana resulta em conversão 10. Estimativa zero fica registrada, mas o travessão exige conversão positiva para liberar.

A precedência é `leitura.conversaoPpSemanalPorJanela`, `conversoes[agente]`, recalibração nova e, por fim, recalibração persistida. Sem conversão, o agente fica desconhecido. O ciclo informa `conversao.usada`, `origem` e `recalibrada` e guarda a estimativa mesmo com configuração explícita. Sem taxa ou amostras próprias, o travessão usa o histórico da janela atual.

`lerEstado`, `salvarEstado` e `executarCicloPersistido` são assíncronos. Arquivo ausente inicia `{"version":1,"agentes":{}}`. JSON corrompido ou versão desconhecida interrompe o ciclo. Com `--estado`, o arquivo prevalece sobre a entrada. Um lock exclusivo cobre leitura, decisão e gravação por arquivo temporário seguido de rename.

Cada chave em `agentes` guarda `estado`, `reset5hEm`, `atualizadoEm`, `ultimaLeitura` (carimbo e duas janelas válidas ou null), `amostras` (até 48 instantes distintos da janela), `conversaoRecalibrada` (número ou null) e `eventos` (últimos 50). Agentes ausentes das tarefas e leituras mantêm seu histórico.
