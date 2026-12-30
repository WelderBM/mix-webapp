# Validação controlada #681 — cenários do gate

Registro documental dos cenários de validação ao vivo do `mami/gate`
e do executor `mami/chefe-executor` acompanhados na issue #681.

## Provados ao vivo

- Caso válido 0B/0I no head exato, gate verde e merge em `dev`
  (PR #769, 2026-12-29).
- Ausência de parecer com gate pendente, sem liberar merge
  (PR descartável #1083, 2026-12-30, fechado sem merge).
- Parecer do chefe com importantes > 0 e gate bloqueado com diagnóstico
  causal (PR descartável #1084, 2026-12-30, fechado sem merge).
- Novo push invalidando o parecer anterior, com gate não verde no head
  novo (PR descartável #1085, 2026-12-30, fechado sem merge).
- Coincidência de papéis declarados no executor
  (chefe = primeiro votante), com recusa antes da publicação
  (PR descartável #1086, 2026-12-30, fechado sem merge).
- SHA antigo ou divergente no executor, com recusa antes da publicação
  (PR descartável #1087, 2026-12-30, fechado sem merge).

## Ainda por provar ao vivo

- Divergência entre o autor do comentário do parecer e o revisor-chefe
  declarado.
- Recusa de publicação pelo executor quando o revisor-chefe declarado
  coincide com o autor ou implementador do PR, incluindo o caso de
  coautoria registrada no trailer `Co-authored-by`.
- Falta de autorização do executor.

## Estado do registro

Em 2026-12-30, os cenários listados como provados acima têm evidência
registrada nos comentários da issue #681.

Este registro não declara o aceite nem o encerramento da issue.
