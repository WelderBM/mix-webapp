# Passagem 30/11/2026: fechamento do chat do app e início do trabalho em paralelo

**Agente:** Claude (chat do app). Completa a passagem `2026-11-29-chat-app-migracao.md`, que foi escrita antes do trabalho em paralelo com o ChatGPT. Com isto, o chat longo de 26 a 30/11 está encerrado. Os próximos chats do app são por assunto.

## Leia primeiro
- `docs/decisoes.md`: registro único de decisões (entrou hoje, #484). Toda decisão nova do dono vai para lá e para a issue.
- `AGENTS.md` §6 (leitura ao começar) e §7 (trabalho em paralelo entre agentes, #485).

## O que mudou de 29/11 à noite a 30/11

| Item | Situação |
| --- | --- |
| #478, registro de decisões (`docs/decisoes.md`) | Mergeado no `dev` (PR #484). Fechada |
| #483, protocolo de reserva entre agentes | Mergeado no `dev` (PR #485). Fechada. Etiqueta `reservada` criada |
| #482, teste de 2 semanas Claude × ChatGPT (30/11 a 13/12) | Aberta. Revisão com o dono em **14/12**, 9h às 12h (está na agenda) |
| #479, revisor não chama o dono em mudança só visual | Aberta, fila `autonomo` |
| #480, política de trocas | Aberta, espera o dono. Bom assunto para conversar com o ChatGPT |
| #287, balões | Decisão de 30/11: a contagem **vai ser feita, mas não agora**. Prioridade baixada para `o:2` |
| PR #486 (ChatGPT, contraste, Refs #221) | Aberto, CI verde. Revisão cruzada do Claude publicada no PR: pode entrar. A #221 provavelmente já foi resolvida pelo #432 e deve fechar na próxima vistoria |

## Como os agentes estão divididos agora
- **Claude** (chat do app e Claude Code) e **ChatGPT** trabalham ao mesmo tempo, em issues diferentes e com o mesmo peso. O papel secundário de cada um é opinar no PR do outro, com comentário: sem aprovar e sem fazer merge.
- Antes de cada issue: termo de reserva com data e hora e a etiqueta `reservada` (`AGENTS.md` §7).
- Em cada PR: campo `Agente:` e o registro do teste (#482): tipo de tarefa, resultado e retrabalho.
- Reserva aberta agora: **#221** (ChatGPT).

## Manual do agente (Claude Code, ainda não commitado)
O Claude Code escreveu `docs/fluxo/manual-do-agente.md` para orientar a outra IA. Antes de commitar, ele precisa de quatro ajustes. O prompt está com o dono.
1. A tabela de decisões e as pendências viram ponteiros para `docs/decisoes.md` e para as issues.
2. O `docs/decisoes.md` entra na leitura obrigatória.
3. Entram o protocolo de reserva e o teste da #482, inclusive no loop da madrugada.
4. Saem os números que envelhecem e entra a troca para `gh api`. O manual passa a ser apontado no `AGENTS.md`.

## Pendências do dono
- [ ] Hoje, 9h às 12h: colar no Claude Code os 2 prompts (Mapa de contexto, seção "Prompts para segunda"; o 2º foi atualizado em 30/11)
- [ ] Mandar o Claude Code ajustar o manual do agente antes do commit
- [ ] Merge do PR #486, se concordar com a revisão
- [ ] Promover `dev` → `master`: o loop de 29/11 e os PRs #484 e #485 ainda não estão em produção. Depois, rodar no admin "Padronizar categoria" e "Padronizar nomes"
- [ ] Renomear os 6 relatórios de outubro no Drive com "[ANTIGO]"
- [ ] #480, #203 (chave da Anthropic), #462 (teto e print do Usage), #456 (fotos), #94 (kit do Noturno)

Checklist com tudo isso: https://claude.ai/artifact/Nj7dqyNwMTcShJ4s8YNCHX · Mapa de contexto: https://claude.ai/artifact/VM9KRUvsJquduqasBeyMND
