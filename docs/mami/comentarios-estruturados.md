# Comentários estruturados MAMI (#672)

Template único para claim/status/review/blocker:

```text
agente: codex
frente: #672
estado: review
head: <SHA de 40 hex>
bloqueantes: 0
proximo: merge em dev
dono: turma
```

Regras:
- Review só vale para o head citado; head novo invalida review anterior.
- Blocker novo gera evento, não atualização periódica.
- Parser em `scripts/mami/comentario.mjs` sinaliza fora do formato sem travar a frente.
