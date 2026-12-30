# Validação controlada #681 — cenários do gate

Registro documental dos cenários de validação ao vivo do `mami/gate`
(issue #681), para a evidência não viver só em comentários.

## Provados ao vivo

- Caso válido 0B/0I no head exato, gate verde e merge em `dev`
  (PR #769, 2026-12-29).
- Ausência de parecer: gate pendente, sem liberar merge
  (PR descartável #1083, 2026-12-30, fechado sem merge).
- Importantes > 0 no parecer do chefe: gate bloqueado com diagnóstico
  causal (PR descartável #1084, 2026-12-30, fechado sem merge).
- Novo push invalidando parecer anterior: gate não verde no head novo
  (PR descartável #1085, 2026-12-30, fechado sem merge).

## Ainda por provar ao vivo

- Divergência de autoria/identidade do parecer.
- Autor do PR como revisor-chefe.
- Falta de autorização do executor.
- SHA antigo no parecer.

Atualização de registro (2026-12-30): os quatro cenários provados acima
têm evidência registrada nos comentários da issue #681. Este PR descartável
testa a divergência chefe = primeiro votante no executor: a publicação deve
ser recusada e nada deve ser publicado pela App nesse despacho.
