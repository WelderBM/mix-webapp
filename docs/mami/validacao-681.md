# Validação controlada da #681 — SHA antigo no executor do chefe

Em um PR descartável para `dev`, Codex implementa, Gemini dá o primeiro voto e Claude atua como revisor-chefe.

| Despacho ao executor do chefe | Resultado esperado |
| --- | --- |
| 1. Enviar um SHA antigo, diferente do head do PR. | O executor recusa o despacho e não publica nada. |
| 2. Repetir o despacho com o SHA exato do mesmo head. | O executor publica o parecer e o gate fica verde. |

Se confirmado, o contraste comprova apenas a recusa do executor por SHA divergente. A divergência de autoria ou identidade, o autor como chefe e a falta de autorização do executor seguem pendentes de validação ou de decisão do dono.

Precisão (I1 do primeiro voto): o SHA antigo é o commit pai real do head, tip da `dev` no momento da criação do PR, não um hash inválido ou inexistente. O registro guarda o motivo exato da recusa do executor, confere ausência de comentários/reviews da App entre o despacho recusado e o contraste, e o head permanece imutável durante os dois despachos.
