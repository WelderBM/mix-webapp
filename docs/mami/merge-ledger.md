# Ledger de merge em `dev` (#614)

Registro append-only (JSONL) de cada merge autônomo em `dev`, para o
critério de saída do piloto MAMI ser auditável: quantos merges entraram
sem o Welder, com quais checks, quem revisou e com que veredito.

O ledger **não autoriza** merge nenhum e não é workflow: é telemetria
local/documental. A autorização continua sendo o gate — CI verde +
revisão cruzada com 0 bloqueantes para `dev`; produção/`master` só do
Welder. O script apenas recusa registrar como `approved` o que não
prova o gate (fail-closed): sem checks, check pendente/falho/cancelado,
sem revisor, sem motivo ou com bloqueantes abertos, nada é gravado.

## Registrar um merge

```bash
node scripts/mami/merge-ledger.mjs \
  --sha <sha-completo-do-merge> \
  --pr 614 \
  --reviewer codex \
  --verdict approved \
  --blockers 0 \
  --reason "CI verde; revisão cruzada 0 bloqueantes" \
  --check ci:success \
  --check tsc:success \
  --require-check ci --require-check tsc
```

- Um `--check nome:conclusao` por check executado e um
  `--require-check nome` por check que o gate exige: `approved` sem
  algum check exigido é recusado. Conclusões aceitas para `approved`:
  só `success`. Quem chama é responsável por listar todos os checks
  exigidos do PR — o ledger não descobre isso sozinho.
- `--blockers` é obrigatório e explícito: omitir nunca vira zero.
- `--verdict` aceita `approved`, `rejected` ou `blocked` (estes dois
  podem ter checks não verdes — servem para registrar a barrada).
- `--file` troca o destino (padrão `docs/mami/merge-ledger.jsonl`);
  `--timestamp` fixa o instante (padrão: agora, ISO 8601).
- SHA já registrado é recusado: o mesmo merge não conta duas vezes.
- Saída: a entrada gravada em JSON; erro de validação sai com código 2
  e não grava nada.

## Verificar o ledger

```bash
node scripts/mami/merge-ledger.mjs --verify --require-check ci
# {"total":N,"approved":M,"duplicates":[],"incomplete":[],"ok":true}
```

Linha corrompida ou entrada inválida faz a verificação (e qualquer
novo registro) falhar fechado, em vez de ignorar a linha em silêncio.

Se um registro for interrompido no meio e sobrar
`merge-ledger.jsonl.lock`, confira que nenhum processo está gravando e
apague o `.lock` à mão; o script nunca remove lock alheio sozinho.
