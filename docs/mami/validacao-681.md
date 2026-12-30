# Validação controlada da #681 — SHA antigo no executor do chefe

Em um PR descartável para `dev`, Codex implementa, Gemini dá o primeiro voto e Claude atua como revisor-chefe.

| Despacho ao executor do chefe | Resultado esperado |
| --- | --- |
| 1. Enviar um SHA antigo, diferente do head do PR. | O executor recusa o despacho e não publica nada. |
| 2. Repetir o despacho com o SHA exato do mesmo head. | O executor publica o parecer e o gate fica verde. |

Se confirmado, o contraste comprova apenas a recusa do executor por SHA divergente. A divergência de autoria ou identidade, o autor como chefe e a falta de autorização do executor seguem pendentes de validação ou de decisão do dono.
