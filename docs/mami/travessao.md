# Travessão preditivo

Esta é a **fatia 1** da #689, responsável pela decisão. A **fatia 2** ligará o módulo ao despachante e à regulação. A integração segue pendente.

O travessão reserva parte da janela de 5 horas para que o consumo caiba no orçamento semanal. Com piso de 42%, esperar uma leitura de 31% ou 26% já deixa a reserva comprometida. A decisão de reduzir trabalho vem antes, pelo tempo que falta até o piso.

## Cálculo do piso

Todos os saldos são percentuais **restantes**. A conversão mede quantos pontos percentuais (p.p.) do semanal uma janela de 5h cheia consome.

```text
dias = horas do marco até o reset semanal / 24
janelas = janelasAteResetSemanal, se informado, ou max(1, dias × janelasPorDia)
orçamento por janela = max(0, semanal restante − reserva semanal) / janelas
gasto permitido em 5h = orçamento por janela / conversão × 100
piso = limitar(100 − gasto permitido em 5h, 0, 100)
```

Em `calcularTravessao`, o semanal restante é o valor fornecido e o marco é `agora`. Em `avaliarAgente`, o cálculo do piso usa uma estimativa do saldo no início da janela para evitar contar duas vezes o gasto corrente.

```text
semanalEfetivo = min(100, semanal real + (100 − restante de 5h) × conversão / 100)
```

A avaliação expõe `semanalEfetivoPct` com duas casas e calcula o piso antes desse arredondamento. O bloqueio por reserva usa sempre o saldo semanal **real**. Com uma janela, conversão 10 e reserva zero, passar de 10% semanais e 100% de 5h para 5% semanais e 50% de 5h mantém o semanal efetivo em 10% e o piso em zero.

Sem `janelasAteResetSemanal`, `avaliarAgente` usa o mesmo marco para o saldo reconstruído e a contagem de dias e janelas até o reset semanal. Esse marco é o início da janela de 5h, limitado a `min(agora, reset5h − 5h)`. Com 12 horas até o reset semanal nesse marco, três janelas por dia, conversão 10 e reserva zero, o orçamento divide 10% por 1,5 janela. Quatro horas depois, com 40% de 5h e 4% semanais, o piso continua em 33,33%. Se informado, `janelasAteResetSemanal` fixa o divisor. Em ambos os casos o reset semanal precisa ser posterior a `agora`.

Por padrão são três janelas por dia e reserva semanal zero. O cálculo mantém as frações até arredondar a saída a duas casas.

- **Codex** com 90% semanais, sete dias e conversão 15 tem 21 janelas. Cabem 4,29 p.p. semanais por janela, ou 28,57% da janela de 5h. O piso fica em **71,43%**.
- **Usa-ou-perde** com 63% semanais, 11 horas e conversão 9 dá 1,375 janela e **piso zero**. Ainda é preciso evitar esgotar as 5h antes do reset.

## Quando intervir

A API aceita instantes ISO com fuso ou objetos `Date`. Se presente, `leitura.lidoEm` inválido, futuro ou com idade superior a `opcoes.idadeMaximaLeituraMin` (15 por padrão, limite inclusivo) torna o estado desconhecido. **Sem `lidoEm`, quem chama responde pelo frescor da leitura.** Na CLI, informe `idadeMaximaLeituraMin` no nível de `agora`. O limite deve ser finito e não negativo. Se for inválido, a API retorna estado desconhecido sem classificar a leitura como velha, e a CLI retorna código 1. Omita campos numéricos opcionais para usar os padrões. Valores explícitos `null` são inválidos.

Com `agora` inválido, `avaliarAgente` retorna estado desconhecido, a CLI retorna código 1 e `transicionar` usa `avaliacao.avaliadoEm` se válido.

A margem é o restante de 5h menos o piso. Com taxa positiva em p.p. de 5h por hora, faltam `margem / taxa × 60` minutos para o cruzamento. Só conta se ocorrer **antes** do reset. Chegar ao piso exatamente no reset não antecipa o corte. A comparação tolera até 1e-12 p.p. de diferença por arredondamento numérico.

| Estado | Condição |
| --- | --- |
| `desconhecido` | Leitura inválida ou velha, inclusive reset vencido em qualquer janela |
| `bloqueado` | Restante de 5h no piso ou abaixo dele, ou semanal na reserva ou abaixo dela |
| `alerta` | Faltam até **5 min**. A entrada gera log e mantém o bloqueio de novos despachos não essenciais |
| `recuperacao` | Faltam mais de 5 e até **15 min**. Começam os cortes e o bloqueio de novos despachos não essenciais |
| `livre` | Demais casos válidos. Um cruzamento mais distante continua visível na projeção |

A projeção arredonda `minutosAteCruzamento` e `gastoSemanalProjetadoPorJanelaPp` a duas casas. A classificação usa os minutos antes do arredondamento.

Sem taxa, os campos da projeção ficam nulos. Com margem positiva de até 2 p.p. entra em recuperação por precaução. Taxa medida igual a zero indica saldo estável.

## Ordem de corte

Cada tarefa não essencial recebe a primeira regra que casar. Na fila, o corte cancela o despacho. Em execução, pausa o trabalho, salvo a redução da ordem 5.

| Ordem | Alvo | Ação |
| --- | --- | --- |
| 1 | `volume`, `revisao-extra` | Cancelar ou pausar |
| 2 | `documentacao`, `preparo` | Cancelar ou pausar |
| 3 | Demais frentes na fila | Cancelar despacho |
| 4 | Em recuperação, P3 e P2 em execução. Em alerta ou bloqueio, também P1 | Pausar |
| 5 | Em execução, P1 em recuperação ou qualquer prioridade não essencial em estado desconhecido | Reduzir esforço ou modelo |

Dentro da ordem, P3 vem antes de P2 e P1. Empates seguem o id crescente. Tarefas com id em branco ou ausente, prioridade inválida ou custo fora do intervalo numérico de 0 a 100 recebem ordem 0 e cancelamento. Em estado livre o plano mantém todas as tarefas válidas.

## Despacho e retomada

Entre as tarefas válidas, o plano mantém P0 e tarefas com `essencial: true`. Para **novo despacho**, desconte o custo estimado em p.p. de 5h (zero por padrão). Mesmo o essencial precisa caber acima do piso ou exatamente nele. O não essencial exige estado livre e também precisa caber no saldo projetado para o reset, quando disponível. Se houver `cruzaPisoEm`, todo despacho não essencial é negado, mesmo com custo zero e saldo projetado arredondado ao piso ou limitado a zero.

Em bloqueio, só passa a retomada essencial de custo zero (`tipo: "retomada"`). Em estado desconhecido, o essencial passa com aviso de continuidade e os demais ficam retidos.

Guarde o estado final e o `reset5hEm` da leitura anterior. Após um estado restrito, na primeira avaliação livre com margem de pelo menos 2 p.p., `transicionar` emite `retomada-automatica`. Se o reset anterior passou, o motivo é `reset-janela`. Caso contrário é `margem-restaurada`. Abaixo de 2 p.p., uma avaliação livre após `recuperacao`, `alerta`, `bloqueado` ou `desconhecido` fica em recuperação. A entrada em recuperação gera evento `travessao-recuperacao` com motivo de histerese e log. Permanecer em recuperação não gera evento nem log. Com anterior ausente, inválido ou livre, a avaliação livre permanece livre sem evento. Estados anteriores inválidos contam como ausentes.

```text
[travessao] retomada-automatica agente=Codex de=recuperacao para=livre motivo=reset-janela em=2026-12-13T13:00:00.000Z
```

## CLI

```sh
node scripts/mami/travessao.mjs avaliar --file leitura.json
node scripts/mami/travessao.mjs avaliar < leitura.json
```

Entrada de simulação com conversão 10 para reproduzir o piso de 42%. Use instantes ISO com fuso. Para acompanhar uma transição, inclua também `anterior` com `estado` e `reset5hEm`.

```json
{
  "agora": "2026-12-13T12:00:00Z",
  "leitura": {
    "agente": "Codex",
    "janela5h": { "restantePct": 45, "resetEm": "2026-12-13T13:00:00Z" },
    "semanal": { "restantePct": 52.5, "resetEm": "2026-12-20T12:00:00Z" },
    "conversaoPpSemanalPorJanela": 10,
    "janelasAteResetSemanal": 10,
    "taxaConsumoPctPorHora": 12
  },
  "tarefas": [{ "id": "fila", "prioridade": "P2" }]
}
```

Saída em stdout, com código 2. As linhas de log também vão para stderr.

```json
{
  "ok": true,
  "avaliacao": {
    "agente": "Codex",
    "estado": "recuperacao",
    "pisoPct": 42,
    "semanalEfetivoPct": 58,
    "restante5hPct": 45,
    "margemPp": 3,
    "reset5hEm": "2026-12-13T13:00:00.000Z",
    "resetSemanalEm": "2026-12-20T12:00:00.000Z",
    "taxaConsumoPctPorHora": 12,
    "projecao": {
      "restanteNoReset5hPct": 33,
      "cruzaPisoEm": "2026-12-13T12:15:00.000Z",
      "minutosAteCruzamento": 15,
      "gastoSemanalProjetadoPorJanelaPp": 6,
      "orcamentoPpPorJanela": 5.8
    },
    "motivos": [
      "cruzamento projetado em 15 min"
    ],
    "avaliadoEm": "2026-12-13T12:00:00.000Z"
  },
  "despachos": [
    {
      "id": "fila",
      "permitido": false,
      "motivo": "estado recuperacao"
    }
  ],
  "degradacao": [
    {
      "id": "fila",
      "ordem": 3,
      "acao": "cancelar-despacho",
      "motivo": "Cancelar abertura de frente não essencial"
    }
  ],
  "transicao": {
    "estado": "recuperacao",
    "eventos": [
      {
        "tipo": "travessao-recuperacao",
        "agente": "Codex",
        "de": null,
        "para": "recuperacao",
        "em": "2026-12-13T12:00:00.000Z",
        "motivo": "cruzamento projetado em 15 min"
      }
    ],
    "log": [
      "[travessao] travessao-recuperacao agente=Codex de=null para=recuperacao motivo=cruzamento projetado em 15 min em=2026-12-13T12:00:00.000Z"
    ]
  }
}
```

- **0** indica estado final livre. Um cruzamento além de 15 minutos e antes do reset pode negar o despacho individual. Consulte `despachos` para cada tarefa.
- **2** indica estado final restrito, inclusive desconhecido.
- **1** indica erro de comando, leitura de arquivo ou entrada, como JSON quebrado ou ausência de `leitura`. A saída traz `ok: false` e `erro`.

## Integração e limites

Na fatia 2, a cada ciclo de regulação de 15 min, avalie cada agente, aplique a transição e guarde o resultado. Consulte novamente antes de despachar e ao receber leitura nova de reset ou desbloqueio. Para alcançar o alerta de 5 min entre ciclos, programe nova consulta para cinco minutos antes de `cruzaPisoEm` e recalcule com dados atuais. O despachante deverá executar as ações e a retomada usando `transicao.estado`, que já considera a histerese.

A taxa explícita deve ser um número finito não negativo. Se presente, `amostras` deve ser um array mesmo com taxa explícita. Sem taxa explícita, forneça `amostras` com `em` e `restante5hPct`. Só contam amostras válidas até agora, a partir da última subida do saldo. Em cada instante vale o maior saldo antes de detectar subidas. São necessários dois instantes distintos. Mudanças bruscas de ritmo podem antecipar o cruzamento.

Recalibre a conversão empírica por agente comparando Δ5h × Δsemanal no mesmo intervalo sem reset. Para quedas medidas em p.p., use `100 × queda semanal / queda de 5h` quando a queda de 5h for positiva.

Este módulo não é um workflow. Não consulta a rede, não usa secrets, não grava arquivos e não autoriza merge nem produção.
