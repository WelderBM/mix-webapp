# Passagem 26 a 29/11/2026: chat do app (claude.ai) encerrado e dividido por assunto

Conversa longa do dono com o Claude do app, de 26/11 a 29/11/2026. Ela foi encerrada em 29/11 e dividida em chats por assunto. Esta passagem é o que sobra dela. Decisão que não está numa issue, aqui ou no `docs/decisoes.md` (#478) não vale.

Mapa de contexto (fontes, hierarquia de regras, o que o GitHub força, proposta aprovada): https://claude.ai/artifact/VM9KRUvsJquduqasBeyMND

## Revisão feita no fechamento

O chat foi revisto em 6 partes, conferindo cada decisão contra issues e sessões.

| Parte | Onde está registrado | Situação |
| --- | --- | --- |
| Fitas e Noturno | #413, #415, #416, #436, #449, #453 a #456, sessões de 27 e 29/11 | Completo |
| Loja e site público | #417 (horário), #448 (endereço), #450 (sem motoboy próprio), #460, #476, #477 ("podemos verificar", nunca "temos") | Completo |
| Balões | #287: a lista de conferência de estoque **continua de pé** (confirmado em 29/11) | Completo |
| Custo e infraestrutura | #457 a #459 (feitos), #462 (teto ~US$ 30, sem pausar produção, print do Usage), #203 (chave da Anthropic: passo a passo em comentário de 29/11) | Completo |
| Política de trocas | **#480 (nova).** Vai ser feita; a decisão antiga de não fazer caiu. Conteúdo a decidir | Espera o dono |
| Fluxo e contexto | **#478** (registro único de decisões), **#479** (revisor não chama o dono em mudança só visual em tela sensível) | Fila `autonomo` |
| Anúncios | Fora do repo: "Plano de Marketing da Mix", seção 9, no Drive. Google Ads de fitas no ar, custo baixo, sem Natura e sem laço, "a partir de R$ 10" | Completo |

## Decisões de contexto (29/11)

- Fonte do site é o repositório. O Drive guarda só material da loja (serviços digitais, marketing), não decisões do site.
- O Claude do app passa a ler o `docs/decisoes.md` e a última passagem de `docs/sessoes/` antes de responder sobre a Mix.
- Os relatórios de outubro no Drive estão desatualizados. O dono vai marcar com "[ANTIGO]" (o conector não tem permissão de renomear).

## Pendências do dono

- [ ] Segunda, 30/11, das 9h às 12h: colar no Claude Code os prompts da última seção do Mapa de contexto
- [ ] Renomear os 6 relatórios de outubro no Drive com "[ANTIGO]"
- [ ] #480: responder as perguntas da política de trocas
- [ ] #203: criar a chave da Anthropic e pôr na Vercel
- [ ] #462: teto do Spend Management e print do Usage
- [ ] #287: pares de cor e lista de conferência dos balões
- [ ] #456: fotos de uso das fitas
- [ ] #94: testar o kit do Noturno
