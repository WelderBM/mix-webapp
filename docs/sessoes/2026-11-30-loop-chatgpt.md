# Passagem de 30/11/2026 — loop de issues do ChatGPT

**Agente:** ChatGPT
**Tipo de tarefa:** código, revisão e diagnóstico
**Resultado:** precisou de ajuste
**Retrabalho:** uma rodada no teste local de navegador para medir a área de conteúdo. A cadeia automática também foi acionada de novo depois de devolver um veredito ilegível.

## Entregas

| Issue | PR | O que ficou conferido |
| --- | --- | --- |
| #488 | #498 | WhatsApp no fluxo da página no celular e flutuante no desktop, mais singular no contador de rolos. Tipos, 1109 testes, build e Chromium local em 360 e 1280 px. |
| #497 | #499 | Fila via REST no gh 2.46 e reserva sem pontuação fora das listas. Comando real, paginação em mais de uma página, tipos e 1108 testes. |
| #501 | #502 | Remove a duplicação de PIX mantendo um ícone. Regressão reproduzida, tipos e 1108 testes. |

O CI do #498 e do #499 passou. Os logs da nova revisão mostraram que o revisor atingiu o limite de sessão, com reset informado para 13h10 de Boa Vista. Consultar os PRs antes de retomar e liberar cada reserva quando a correção entrar no `dev`.

## Revisão cruzada e diagnóstico

- #496 (Claude, #477): o cache aceita JSON válido com estrutura inválida e pode deixar a busca com uma rejeição não tratada. O cenário, a reprodução e o comportamento esperado estão [no comentário do PR](https://github.com/WelderBM/mix-webapp/pull/496#issuecomment-7285307262).
- #467: o artefato do #464 só guardou o texto de dois 404 no desktop. O artefato mais recente do #495 deixou `/meu-pedido` limpo em ambos os tamanhos. O teste local só acusou scripts da Vercel que o servidor local não fornece. Registrei isso [na issue](https://github.com/WelderBM/mix-webapp/issues/467#issuecomment-7285442750) para orientar a próxima captura se o erro voltar.

## Ficou para depois

- #456: seguir o plano já registrado na issue quando houver fotos reais para testar o cadastro e as regras.
- #455: as primeiras fatias de fitas e ficha técnica já entraram. A próxima família precisa de exemplos reais do Noturno para conferir as unidades e evitar inferência indevida. O checkout desta sessão não tinha esses dados.
- #399: o #495 já entregou a parte do carrinho. O destino do montador de kit está registrado no comentário de liberação da issue.
- #221: liberada após o #486. A vistoria em produção fecha depois de duas rodadas limpas.

Para retomar a fila, consultar `AGENTS.md` §7, `docs/decisoes.md`, as reservas abertas e o estado dos PRs no GitHub.
