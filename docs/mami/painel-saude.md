# Painel de saúde operacional MAMI (#695)

Módulo: `scripts/mami/painel-saude.mjs`. Testes: `scripts/mami/painel-saude.test.mjs`.

## O que é e o que não é

É um painel auditável: recebe eventos (merges, reverts, paradas e percentuais
externos) e devolve métricas em que cada número vem com a fórmula, o numerador
e o denominador que o produziram. Também codifica os SLAs de parada e diz, para
uma parada em curso, quais gatilhos já dispararam.

Não é:

- autorização de merge nem substituto de revisão; o painel só descreve;
- coleta automática. A [coleta de eventos do GitHub](coleta-painel.md)
  gera o JSON de entrada documentado abaixo.

As funções exportadas são puras: não leem relógio, disco nem rede. Entrada
inválida (timestamp fora do ISO 8601 estrito com fuso, data inexistente como
30 de fevereiro, `fim` antes de `inicio`, `revertAt` antes de `mergedAt`,
`janelaHoras` não positiva, percentual externo sem `nome`) lança erro em vez de
devolver painel.

## Como rodar a CLI

```sh
node scripts/mami/painel-saude.mjs entrada.json [--agora <ISO>] [--janela-horas <n>]
```

- `--agora`: instante de referência em ISO 8601 com fuso. Padrão: o instante
  atual.
- `--janela-horas`: tamanho da janela. Padrão: 48.
- Saída: o painel em Markdown no stdout.
- Erro de uso, de leitura ou de validação: mensagem no stderr, exit 2, nada no
  stdout. Chave desconhecida no topo do JSON também é erro (evita que um erro de
  digitação, como `parada`, vire "sem medição" em silêncio).

Exemplo de `entrada.json`:

```json
{
  "merges": [
    { "mergedAt": "2026-03-09T08:00:00Z", "revertAt": "2026-03-09T18:00:00Z" },
    { "mergedAt": "2026-03-09T20:00:00Z", "revertAt": null }
  ],
  "paradas": [
    { "inicio": "2026-03-09T10:00:00Z", "fim": "2026-03-09T10:10:00Z" },
    { "inicio": "2026-03-10T11:40:00Z", "fim": null }
  ],
  "percentuaisExternos": [
    { "nome": "cobertura-estimada", "estimativa": true }
  ]
}
```

Campos:

- `merges[]`: `mergedAt` obrigatório; `revertAt` opcional (ausente ou `null` =
  sem revert).
- `paradas[]`: `inicio` obrigatório; `fim` ausente ou `null` = parada em curso
  até `--agora`.
- `percentuaisExternos[]`: `nome` obrigatório; `numerador`, `denominador`,
  `formula` e `estimativa` (booleano) opcionais. Sem `formula` o item vira
  estimativa.

Todos os timestamps seguem `AAAA-MM-DDTHH:MM[:SS[.fração]]` seguido de `Z` ou
`±HH:MM`.

## Fórmulas

Janela = `[agora - janelaHoras, agora]`.

| Métrica | Fórmula | Numerador | Denominador |
| --- | --- | --- | --- |
| mergesNaJanela | contagem de merges com mergedAt na janela | contagem | — |
| mergesPorDia | `mergesNaJanela / (janelaHoras / 24)` | mergesNaJanela | janelaHoras / 24 |
| reverts48h | contagem de merges da janela com revertAt até 48h após mergedAt | contagem | — |
| percentualRevert48h | `reverts48h / mergesNaJanela * 100` | reverts48h | mergesNaJanela |
| numeroParadas | contagem de paradas com trecho na janela (inicio <= agora e fim >= início da janela) | contagem | — |
| minutosParados | soma, em minutos, da duração de cada parada recortada à janela | soma | — |
| alertas | contagem de paradas com duração recortada >= 5 min | contagem | — |
| recuperacoes | contagem de paradas com duração recortada >= 15 min | contagem | — |
| incidentes | contagem de paradas com duração recortada >= 60 min | contagem | — |
| paradasDentroTolerancia | contagem de paradas com duração recortada <= 15 min | contagem | — |
| percentualTempoParado | `minutosParados / (janelaHoras * 60) * 100` | minutosParados | janelaHoras * 60 |
| percentualParadasDentroTolerancia | `paradasDentroTolerancia / numeroParadas * 100` | paradasDentroTolerancia | numeroParadas |

Percentuais saem com 1 casa decimal (`toFixed(1)`, ponto decimal);
`mergesPorDia` com 2; `minutosParados` com 1.

No painel, `paradasDentroTolerancia` olha só a duração de cada parada (até
15 min). O limite de 1 parada tolerada por dia e o teto somado são avaliados
por `avaliarSlaParada`, para a parada em curso.

## Regra do percentual

Percentual sem fórmula auditável (numerador, denominador e fórmula)
é estimativa ou sem medição, nunca medição real.

Na prática:

- sem `formula`, ou com `estimativa: true`: rótulo `estimativa`, valor `null`,
  exibição "estimativa (sem fórmula auditável)", mesmo que numerador e
  denominador venham preenchidos;
- com fórmula e denominador zero: rótulo `sem-medicao`, valor `null`, exibição
  "sem medição";
- com fórmula, numerador e denominador válidos: rótulo `medicao`, exibição com
  o número e `%`;
- com fórmula e numerador ou denominador inválido (ausente, negativo, não
  numérico): erro.

A renderização deriva o texto do rótulo: estimativa e sem medição nunca
aparecem como número seguido de `%`.

## SLAs de parada

| Gatilho | Marco | O que exige |
| --- | --- | --- |
| `alerta-5min` | 5 min de parada | reconhecer a parada |
| `recuperacao-15min` | 15 min de parada | recuperação em curso (meta de recuperação: 15 min) |
| `teto-diario-30min` | 30 min somados no dia | teto diário estourado; tolerância é de no máximo 1 parada por dia de até 15 min |
| `incidente-60min` | 60 min de parada | registro de incidente formal |

Janela de revert: um revert conta em `reverts48h` quando ocorre até 48h após o
merge.

`avaliarSlaParada({ inicio, agora, paradasToleradasHoje, minutosParadosHoje })`
devolve `minutosParado`, `somaDiaMin` (= `minutosParadosHoje + minutosParado`),
`gatilhos` disparados, `nivel` (o mais grave: incidente, teto-diario,
recuperacao, alerta ou ok) e `dentroTolerancia` (parada de até 15 min, nenhuma
parada tolerada antes no dia e soma do dia abaixo de 30 min).

## Decisões de borda

- Limites inclusivos: cada gatilho dispara em `>=` (5 min exatos já é alerta;
  4 min 59 s não é).
- Janela inclusiva nas duas pontas: merge com `mergedAt` igual ao início da
  janela ou igual a `agora` conta.
- Parada em curso (`fim` ausente ou `null`) conta até `agora`. Parada em curso
  com `inicio` depois de `agora` é erro.
- Recorte à janela: parada que começa antes da janela conta só o trecho dentro
  dela, e os gatilhos (5/15/60) usam a duração recortada. Parada totalmente fora
  da janela não conta em `numeroParadas`.
- Parada de duração zero (`inicio` igual a `fim`) dentro da janela conta como
  parada de 0 min: entra em `numeroParadas` e em `paradasDentroTolerancia`.
- Revert exatamente 48h após o merge conta; 48h e 1 ms não conta.
- `revertAt` depois de `agora` é aceito e contado em `reverts48h` quando
  `revertAt - mergedAt <= 48h` (semântica de coorte do merge: o revert pertence
  ao merge da janela). Diferente das paradas, que são recortadas em `agora`.
- Merge fora da janela é ignorado nas contagens, mas timestamp inválido lança
  mesmo fora da janela.

## Ressalva

Os números só valem para os eventos fornecidos na entrada. Evento não
registrado não entra na conta: sem medição não é zero. Em particular,
`percentualTempoParado` pode passar de 100% porque o numerador soma esperas
simultâneas de frentes diferentes. O indicador mede a soma das esperas registradas,
não a fração do relógio em que houve parada. Nas 48 horas até 14/12/2026 às
11h28 UTC, foram 1037,6% com 50 esperas, muitas iniciadas antes da janela
e recortadas ao período.

`percentualTempoParado` tem a janela como denominador, então uma entrada sem
paradas resulta em 0.0%, o que significa "nenhuma parada registrada na
entrada", não "nenhuma parada aconteceu".
