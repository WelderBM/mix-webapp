# Travessão preditivo

O travessão reserva parte da janela de 5 horas para que o consumo caiba no orçamento semanal. Com piso de 42%, esperar uma leitura de 31% ou 26% já deixa a reserva comprometida. A decisão de reduzir trabalho vem antes, pelo tempo que falta até o piso.

## Cálculo do piso

Todos os saldos são percentuais **restantes**. A conversão mede quantos pontos percentuais (p.p.) do semanal uma janela de 5h cheia consome.

```text
dias = horas até o reset semanal / 24
janelas = janelasAteResetSemanal ?? max(1, dias × janelasPorDia)
orçamento por janela = max(0, semanal restante − reserva semanal) / janelas
gasto permitido em 5h = orçamento por janela / conversão × 100
piso = limitar(100 − gasto permitido em 5h, 0, 100)
```

Por padrão são três janelas por dia e reserva semanal zero. O cálculo mantém as frações até arredondar a saída a duas casas.

- **Codex** com 90% semanais, sete dias e conversão 15 tem 21 janelas. Cabem 4,29 p.p. semanais por janela, ou 28,57% da janela de 5h. O piso fica em **71,43%**.
- **Usa-ou-perde** com 63% semanais, 11 horas e conversão 9 dá 1,375 janela e **piso zero**. Ainda é preciso evitar esgotar as 5h antes do reset.

## Quando intervir

A margem é o restante de 5h menos o piso. Com taxa positiva em p.p. de 5h por hora, faltam `margem / taxa × 60` minutos para o cruzamento. Só conta se ocorrer **antes** do reset. Chegar ao piso exatamente no reset não antecipa o corte.

| Estado | Condição |
| --- | --- |
| `desconhecido` | Leitura inválida ou velha, inclusive reset vencido em qualquer janela |
| `bloqueado` | Restante de 5h no piso ou abaixo dele, ou semanal na reserva ou abaixo dela |
| `alerta` | Faltam até **5 min**. A entrada gera log e mantém o bloqueio de novos despachos não essenciais |
| `recuperacao` | Faltam mais de 5 e até **15 min**. Começam os cortes e o bloqueio de novos despachos não essenciais |
| `livre` | Demais casos válidos. Um cruzamento mais distante continua visível na projeção |

Sem taxa, os campos da projeção ficam nulos. Com margem positiva de até 2 p.p. entra em recuperação por precaução. Taxa medida igual a zero indica saldo estável.

## Ordem de corte

Cada tarefa não essencial recebe a primeira regra que casar. Na fila, o corte cancela o despacho. Em execução, pausa o trabalho, salvo a redução da ordem 5.

| Ordem | Alvo | Ação |
| --- | --- | --- |
| 1 | `volume`, `revisao-extra` | Cancelar ou pausar |
| 2 | `documentacao`, `preparo` | Cancelar ou pausar |
| 3 | Demais frentes na fila | Cancelar despacho |
| 4 | Em execução, P3 e P2. Inclui P1 fora de recuperação | Pausar |
| 5 | P1 em execução durante recuperação | Reduzir esforço ou modelo |

Dentro da ordem, P3 vem antes de P2 e P1. Empates seguem o id crescente. Tarefas sem id ou prioridade válida recebem ordem 0 e cancelamento. Em estado livre o plano mantém todas as tarefas válidas.

## Despacho e retomada

O plano mantém P0 e tarefas com `essencial: true`. Para **novo despacho**, desconte o custo estimado em p.p. de 5h (zero por padrão). Mesmo o essencial precisa caber acima do piso ou exatamente nele. O não essencial exige estado livre e também precisa caber no saldo projetado para o reset, quando disponível.

Em bloqueio, só passa a retomada essencial de custo zero (`tipo: "retomada"`). Em estado desconhecido, o essencial passa com aviso de continuidade e os demais ficam retidos.

Guarde o estado final e o `reset5hEm` da leitura anterior. Na primeira avaliação livre com margem de pelo menos 2 p.p., `transicionar` emite `retomada-automatica`. Se o reset anterior passou, o motivo é `reset-janela`. Caso contrário é `margem-restaurada`. Abaixo de 2 p.p., a saída de um estado restrito fica em recuperação sem evento. Repetir o mesmo estado não duplica o log.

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
    "semanal": { "restantePct": 58, "resetEm": "2026-12-20T12:00:00Z" },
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

- **0** indica estado final livre.
- **2** indica estado final restrito, inclusive desconhecido.
- **1** indica erro de comando, leitura de arquivo ou entrada, como JSON quebrado ou ausência de `leitura`. A saída traz `ok: false` e `erro`.

## Integração e limites

Na regulação de 15 min, avalie cada agente, aplique a transição e guarde o resultado. Consulte novamente antes de despachar e ao receber leitura nova de reset ou desbloqueio. Para alcançar o alerta de 5 min entre ciclos, programe nova consulta para cinco minutos antes de `cruzaPisoEm` e recalcule com dados atuais. O módulo decide. O despachante executa as ações e a retomada usando `transicao.estado`, que já considera a histerese.

A taxa estima o ritmo recente. Sem taxa explícita, forneça `amostras` com `em` e `restante5hPct`. Só contam amostras válidas até agora, a partir da última subida do saldo. São necessários dois instantes distintos. Mudanças bruscas de ritmo podem antecipar o cruzamento.

Recalibre a conversão empírica por agente comparando Δ5h × Δsemanal no mesmo intervalo sem reset. Para quedas medidas em p.p., use `100 × queda semanal / queda de 5h` quando a queda de 5h for positiva.

Este módulo não é um workflow. Não consulta a rede, não usa secrets, não grava arquivos e não autoriza merge nem produção.
