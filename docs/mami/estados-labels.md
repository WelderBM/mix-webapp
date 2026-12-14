# Máquina de estado das labels (#673)

O estado de uma frente é **uma** label `estado:*` por vez, e só anda
pelas transições do mapa em `scripts/mami/gate.mjs` (`TRANSICOES`).
Transição fora do mapa **não passa no gate**: bloqueia com mensagem
dizendo o estado atual e o próximo válido. Não há caminho manual
silencioso — a única exceção é autorização registrada do dono,
vinculada ao head SHA e ao par de/para exatos.

Isto complementa sem duplicar: o gate determinístico (#643) continua
sendo CI verde + veredito 0 bloqueantes no head (+ autorização do dono
para arquivo restrito); o registro de frentes (#671) diz quem está em
qual worktree; o formato de comentários (#672) registra
claim/status/review/blocker. Esta fatia é só o delta: o mapa de
estados das labels e a sua validação dentro do gate.

## Mapa de estados e transições permitidas

Caminho feliz: `estado:pronta → estado:em-dev → estado:em-review →
estado:liberada → estado:mergeada`.

| Estado atual | Próximos válidos | Por quê |
|---|---|---|
| `estado:pronta` | `estado:em-dev` | reserva/claim e início do trabalho |
| `estado:em-dev` | `estado:em-review`, `estado:pronta` | PR aberto p/ revisão; ou liberação/pausa da reserva (AGENTS.md §7) |
| `estado:em-review` | `estado:liberada`, `estado:em-dev` | veredito 0 bloqueantes; ou bloqueante volta p/ correção |
| `estado:liberada` | `estado:mergeada`, `estado:em-review`, `estado:em-dev` | merge em `dev`; head novo pede re-revisão; CI quebrou/correção |
| `estado:mergeada` | — (terminal) | frente encerrada; trabalho novo é frente nova |

Qualquer outra transição — pular etapa (`pronta → liberada`), voltar
sem passar pelo retrabalho nomeado (`liberada → pronta`), sair do
terminal (`mergeada → em-dev`) ou auto-transição (`em-dev → em-dev`) —
bloqueia no gate, ex.:

```
bloqueado: transição de label inválida: estado:pronta -> estado:liberada; de estado:pronta o próximo válido é: estado:em-dev; exceção exige autorização registrada do dono vinculada ao head SHA e a este par de/para
```

## Contrato do gate

O JSON de entrada do `gate.mjs` ganha dois campos opcionais:

```json
{
  "sha": "<head sha de 40 hex>",
  "checks": { "ci": "success" },
  "veredito": { "bloqueantes": 0, "sha": "<head sha>" },
  "transicao": { "de": "estado:pronta", "para": "estado:em-dev" },
  "labels": ["autonomo", "reservada", "estado:em-dev"]
}
```

- `transicao:{de,para}` — a transição tentada (label completa ou nome
  curto). Fora do mapa, estado desconhecido ou campo malformado:
  `bloqueado` (fail-closed).
- `labels:[...]` — retrato pós-transição. Mais de uma `estado:*`
  (estado ambíguo), `estado:*` desconhecida, ou retrato divergindo do
  `para` declarado, ou retrato sem a label do destino quando há
  `transicao` declarada: `bloqueado`. Sem `transicao` e sem nenhuma
  `estado:*` o gate não opina (migração gradual das frentes antigas).
- Sem `transicao`/`labels` o comportamento anterior não muda — é o
  que mantém o workflow atual funcionando sem tocar arquivo restrito.

## Exceção: só autorização registrada do dono

Exceção fora do mapa exige comentário do dono no PR, linha exata:

```
Dono: autorizo transição estado:pronta -> estado:liberada <head sha de 40 hex>
```

O workflow extrai essa linha (só de comentário do dono, nunca do corpo
do PR nem de label) para `excecaoTransicao:{sha,de,para}`. O gate só
aceita se o SHA for o head exato **e** o par de/para for exatamente o
da transição tentada: autorização de outra transição ou de outro head
não vale, novo push exige nova autorização. A exceção aparece na
saída do gate (`liberado: dev (exceção do dono: estado:pronta ->
estado:liberada)`), nunca é silenciosa. E não dispensa nada do resto:
CI verde e veredito 0 bloqueantes continuam obrigatórios, e exceção
de transição não libera arquivo restrito (nem o contrário —
`autorizacao` de restrito não desculpa transição).

## Pendência nomeada: fiação no workflow (arquivo restrito)

Esta fatia **não** toca `.github/workflows/mami-gate.yml` (arquivo
restrito: merge só com autorização do Welder no head exato). Hoje o
workflow ainda não alimenta `transicao`/`labels`/`excecaoTransicao`,
então o gate valida a máquina sempre que esses campos são informados,
mas a troca manual de label no GitHub ainda não é interceptada em
tempo real. A fiação — workflow lendo as labels do PR/issue, derivando
a transição e extraindo a linha `Dono: autorizo transição ...`, mais
criar as labels `estado:*` no repo e incluí-las nas protegidas do
dry-run de etiquetas — é a fatia seguinte, com autorização do dono
para o arquivo restrito. Requisito dessa fiação: o `de` da transição
tem que ser derivado pelo workflow das labels anteriores reais,
nunca aceito de declaração de quem pede a transição. Até lá, vale a disciplina do mapa acima +
reserva do AGENTS.md §7.
