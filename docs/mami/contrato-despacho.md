# Contrato de despacho (#691)

Módulo: `scripts/mami/contrato-despacho.mjs` (testes em `scripts/mami/contrato-despacho.test.mjs`).

## O que é

É o contrato que decide se uma **tarefa** pode ser despachada e como o ciclo dela anda: confirmação de início, checkpoints, retorno com evidência e escalonamento. Tem Definition of Ready (DoR) obrigatória, dono exclusivo de arquivo, TTL proporcional ao porte com circuit-breaker, limite fixo de tentativas e um log JSONL de máquina.

Regra de ouro: **silêncio ou timeout nunca aprova**. Entrada inválida ou ausente fecha (fail-closed).

## Fronteiras

| Peça | Responsabilidade | Relação com o contrato |
|---|---|---|
| Despachante (#698, PR #701: `scripts/mami/despachante.mjs`, `docs/mami/despachante.md`) | Decide se o **agente** pode receber trabalho (cota, travessão, frescor, degradação). | Complementar. O contrato não lê cota e não toca despachante nem travessão. |
| Qualidade da frente (#699: manual §8, rubrica, `scripts/mami/frente-qualidade.mjs`) | Teto de 3 rodadas correção↔revisão, SLA de reconhecimento de 5 min, alerta de 15 min, veredito por head exato. | O contrato importa `SLA_RECONHECER_MIN` para a confirmação de início. Não reimplementa rodadas nem veredito. |
| Frentes (`frentes.mjs`) | Registra frentes e detecta colisão de branch, worktree e alvos. | O contrato recebe reservas como entrada pura (`[{ id, dono, arquivos, ativa }]`) e não persiste nada. |
| Parada (`parada.mjs`) | `LISTA_PARADA` e `itemParada`: quem autoriza cada item. | Importa `itemParada` para decidir se acorda Welder ou a dona. |
| Comentário (`comentario.mjs`) | Claim e status legíveis por humanos no GitHub. | Coisa diferente. O log do contrato é JSONL de máquina. |

## DoR, campo a campo (`validarDoR`)

| Campo | Exigência |
|---|---|
| `id` | Texto não vazio (identifica a frente/despacho). |
| `issue` | Inteiro > 0. |
| `criterio` | Texto não vazio (o que precisa ficar pronto). |
| `aceite` | Lista não vazia de `{ id, descricao }`, com `id` único e descrição em texto. Buraco de array conta como item inválido. |
| `dono` | Texto não vazio: o agente dono exclusivo. |
| `arquivos` | Lista não vazia de caminhos relativos ao repo. Não aceita caminho absoluto, drive (`C:`), `\`, segmento vazio, `.` ou `..`, nem duplicado. |
| `porte` | `pequena`, `media` ou `grande`. |
| `despachadoEm` | ISO 8601 com fuso e data real. |
| `tentativa` | Inteiro de 1 a `LIMITE_TENTATIVAS` (3). Acima disso barra **e** escalona ao revisor-chefe. |
| `itemParada` | Opcional. Se vier, precisa existir na lista de parada. |

**Dono exclusivo.** Uma reserva com `ativa: true` de outra frente (`id` diferente) que tenha o mesmo arquivo ou um diretório ancestral (`a/b` contra `a/b/c`, respeitando a fronteira de segmento) barra o despacho. O motivo cita o arquivo, o arquivo reservado, o dono da reserva e a frente dela. Reserva malformada também barra, porque sem ela não dá para provar a exclusividade.

## TTL por porte e circuit-breaker

`TTL = TTL_BASE_MIN (25) × PORTES[porte]`:

| Porte | Fator | TTL | Intervalo de checkpoint `ceil(TTL/3)` |
|---|---|---|---|
| pequena | 1 | 25 min | 9 min |
| media | 2 | 50 min | 17 min |
| grande | 4 | 100 min | 34 min |

`expiraEm = despachadoEm + TTL`. Passado `expiraEm` sem retorno válido, o circuit-breaker encerra o ciclo (`escalonado`). Retorno tardio, com `retornadoEm > expiraEm`, **não fecha**.

## Tentativas e ordem de escalonamento (`decidirEscalonamento`)

A ordem de quem recebe é fixa:

1. **coordenador**, enquanto `tentativa < 3`: redespacha a outro agente, de preferência de outro fornecedor, com `tentativa + 1`.
2. **revisor-chefe**: impasse ou tentativas esgotadas (`tentativa >= 3`).
3. **Welder** (ou a **dona**, em `politica-loja`), só quando o despacho tem `itemParada` da lista de parada. Nesse caso o destino é quem autoriza, e `ordem` mostra a cadeia completa (`coordenador → revisor-chefe → quem autoriza`).

Sem `itemParada`, `acordarWelder` e `acordarDona` são sempre `false`. Entrada inválida, inclusive `itemParada` desconhecido, vai ao coordenador sem acordar ninguém.

O tipo de evento decide qual caminho o escalonamento segue:

- Silêncio na confirmação, TTL estourado e retorno que não fecha passam por `decidirEscalonamento`, que considera tentativa e item de parada.
- Checkpoint atrasado, `agora` inválido e checkpoints malformados vão direto ao coordenador.

## Confirmação, checkpoints e evidência (`avaliarCiclo`)

Estados possíveis:

- `barrado-dor`: DoR inválida ou conflito de dono.
- `aguardando-confirmacao`: ainda não chegou confirmação `{ id, dono, confirmadoEm }` válida, e o prazo de 5 min (o SLA de reconhecimento do #699) não venceu. No limite exato de 5 min ainda está aguardando.
- `escalonado`: entra aqui em qualquer um destes casos:
  - nenhuma confirmação depois de 5 min (silêncio não aprova) ou confirmação fora do SLA;
  - TTL estourado sem retorno válido;
  - mais de `ceil(TTL/3)` min sem checkpoint;
  - retorno `falhou` ou `bloqueado`, ou retorno sem evidência ou tardio;
  - `agora` inválido ou anterior ao despacho.
- `em-execucao`: confirmado, dentro do TTL e com checkpoint em dia. Informa `proximoCheckpointEm`, que é o menor entre o último evento + intervalo e `expiraEm`.
- `fechado`: retorno válido, com evidência para todos os itens do aceite, dentro do TTL e depois da confirmação.

Checkpoint (`{ id, dono, em, nota }`) inválido é ignorado e registrado em `motivos`.

**Escolha documentada.** Durante a execução, checkpoint atrasado escalona ao coordenador. Mesmo assim, um retorno válido com evidência completa dentro do TTL **fecha**, e o atraso fica registrado em `motivos` com a marca "registrado; não barra o fechamento". O motivo é que a evidência prova o aceite e o checkpoint só prova que o agente estava vivo.

`podeDespachar` é `true` só em `aguardando-confirmacao`, `em-execucao` e `fechado`. Um ciclo `escalonado` nunca libera nada. Redespachar significa abrir um despacho novo com `tentativa + 1`.

**Evidência (`validarRetorno`).** O ciclo só fecha quando todas estas condições valem:

- `resultado` é `concluido`;
- `id` e `dono` conferem com o despacho;
- `retornadoEm` é ISO válido, não é anterior ao despacho e não passou de `expiraEm`;
- `evidencias` cobre **todos** os ids do aceite com texto não vazio, sem `aceiteId` desconhecido ou duplicado.

Se não fecha, devolve `escalonar: true` com a decisão de `decidirEscalonamento`.

## Log JSONL

Cada linha traz `{ versao: 1, tipo, id, em, dono, ... }`, com `tipo` em `despacho | inicio | checkpoint | retorno | escalonamento`. Campos extras por tipo:

- `despacho`: `issue`, `porte`, `arquivos`, `tentativa`.
- `checkpoint`: `nota`.
- `retorno`: `evidencias` não vazias; `resultado` é opcional, mas se vier precisa ser válido.
- `escalonamento`: `destino` (`coordenador | revisor-chefe | Welder | dona`) e `motivo`.

Regras de sequência que `parseLog` aplica:

- `despacho` vem primeiro e aparece uma vez só.
- Todas as linhas têm o mesmo `id` e o mesmo `dono`.
- A ordem cronológica não pode decrescer.
- `inicio` aparece no máximo uma vez e vem antes de qualquer checkpoint ou retorno.
- `retorno` aparece no máximo uma vez.
- `retorno` e `escalonamento` são terminais: nada pode vir depois deles.
- `escalonamento` sem `inicio` é válido (é o caso do silêncio).

Qualquer erro deixa `ok = false`.

```jsonl
{"versao":1,"tipo":"despacho","id":"frente-691-a","em":"2026-12-14T13:00:00.000Z","dono":"agente-codex","issue":691,"porte":"pequena","arquivos":["scripts/mami/contrato-despacho.mjs"],"tentativa":1}
{"versao":1,"tipo":"inicio","id":"frente-691-a","em":"2026-12-14T13:01:00.000Z","dono":"agente-codex"}
{"versao":1,"tipo":"checkpoint","id":"frente-691-a","em":"2026-12-14T13:08:00.000Z","dono":"agente-codex","nota":"DoR implementado"}
{"versao":1,"tipo":"retorno","id":"frente-691-a","em":"2026-12-14T13:22:00.000Z","dono":"agente-codex","resultado":"concluido","evidencias":[{"aceiteId":"A1","evidencia":"teste validarDoR verde"}]}
```

## API

| Função ou constante | Retorno |
|---|---|
| `TTL_BASE_MIN`, `PORTES`, `LIMITE_TENTATIVAS`, `VERSAO_LOG`, `TIPOS_LOG` | Constantes congeladas. `SLA_CONFIRMACAO_MIN`, `RESULTADOS`, `ORDEM_ESCALONAMENTO` e `DESTINOS` são auxiliares. |
| `ttlParaPorte(porte)` | Minutos, ou `null`. |
| `validarDoR(despacho, reservas = [])` | `{ podeDespachar, motivos, ttlMinutos, expiraEm }` |
| `decidirEscalonamento({ motivo, tentativa, itemParada })` | `{ escalonar: true, destino, ordem, acordarWelder, acordarDona, motivo }` |
| `validarRetorno(despacho, retorno)` | `{ podeFechar, escalonar, escalonamento, motivos }` |
| `avaliarCiclo({ despacho, reservas, confirmacao, checkpoints, retorno, agora })` | `{ estado, podeDespachar, podeFechar, escalonar, destinoEscalonamento, acordarWelder, acordarDona, motivos, ttlMinutos, expiraEm, proximoCheckpointEm }` |
| `formatarLog(evento)` | Uma linha JSON (string), ou `null` se o evento for inválido. Nunca lança erro, nem com evento cíclico. |
| `parseLog(texto)` | `{ ok, eventos, erros }` |

## Limites honestos

- O módulo é puro: não faz I/O, não usa relógio implícito, não persiste o log, não inicia agente e não envia notificação. Quem chama executa a decisão (redespachar, gravar o log, avisar o destino).
- Não confere cota nem custo: isso é do despachante (#698).
- Não avalia a qualidade do que foi entregue: isso é do #699 (veredito por head, rodadas). Evidência textual não substitui o veredito.
- As reservas são tão boas quanto o registro de frentes que as fornece.

## Follow-ups nomeados

1. **Fiação no despachante real (depois do merge do #698/#701):** chamar `validarDoR` antes de consultar a cota e `avaliarCiclo` a cada evento do ciclo, usando as reservas de `frentes.mjs`.
2. **Persistência do log pelo coordenador:** gravar as linhas de `formatarLog` em JSONL por frente e validar com `parseLog` antes de fechar ou escalonar.
