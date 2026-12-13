# Matriz compartilhada de competências de IA

Esta matriz é o inventário de capacidades da [issue 563](https://github.com/WelderBM/mix-webapp/issues/563). A [issue 506](https://github.com/WelderBM/mix-webapp/issues/506) concentra as decisões de roteamento e custo. As regras vigentes — incluindo a referência de entrada (§6) e os modos de atuação e uso econômico (§7) — estão no [AGENTS.md](../../AGENTS.md) e no [registro de decisões](../decisoes.md).

Última atualização: 13/12/2026, com as evidências do fluxo vigente (orquestração pelo Russell/MAMI, executores locais despachados por CLI e tanque reserva congelado). A matriz separa **modelo**, **ferramenta**, **modo** (conversacional, consultivo ou executor) e **permissões**: competência de família não substitui capacidade verificada do ambiente, e nenhuma linha abaixo é ranking global — é hipótese operacional de roteamento, sempre subordinada a disponibilidade, orçamento de uso da janela e acessos confirmados na sessão.

## Capacidades verificadas por ambiente

A família identifica o agente. O modelo e sua versão identificam o que rodou naquela sessão, quando a interface expõe essa informação. O modo indica como o agente atua (conversacional/chat, consultivo ou executor, conforme o [AGENTS.md](../../AGENTS.md) §7). Ferramentas instaladas e permissões efetivas são registradas separadamente: Git não comprova permissão de push, e um navegador instalado não comprova acesso autenticado ao staging.

| Família | Ambiente e modo | Evidência observada no projeto | O que confirmar antes de encaminhar |
| --- | --- | --- | --- |
| Russell (Muse) | Orquestrador · despacho, revisão de fluxo e QA visual | Em 10–13/12/2026, orquestrou as frentes paralelas (MAMI), despachou executores locais por CLI, reservou/encerrou fatias no GitHub e entregou PRs próprios mergeados em `dev`, ex.: [PR 600](https://github.com/WelderBM/mix-webapp/pull/600), [PR 629](https://github.com/WelderBM/mix-webapp/pull/629), [PR 634](https://github.com/WelderBM/mix-webapp/pull/634) e [PR 655](https://github.com/WelderBM/mix-webapp/pull/655). Arranjo operacional vigente: navegador real do orquestrador para captura e QA visual quando a turma não alcança a tela (confirmar o alvo a cada uso; ver [issue 614](https://github.com/WelderBM/mix-webapp/issues/614)). | Não é o revisor-chefe do lote (evitar sobrecarga do orquestrador) nem substitui executor em implementação longa. Produção, arquivo restrito, custo e credencial seguem decisão do dono. |
| Claude | Claude Code · execução e veredito | Entrega documentada no [PR 570](https://github.com/WelderBM/mix-webapp/pull/570) e, no fluxo vigente, implementação de fatias complexas despachadas pelo orquestrador, ex.: [PR 603](https://github.com/WelderBM/mix-webapp/pull/603) (implementação Claude, orquestração Russell). | Checkout e execução de testes na sessão atual, navegador e acesso ao alvo, se exigidos. Orçamento da janela de uso antes de despachar frente longa. |
| Claude | Claude no app · chat | Em 02/12/2026, sessão com área de trabalho: clone, leitura e comentário no GitHub por REST. GraphQL recusado e push ainda por testar ([revisão do PR 569](https://github.com/WelderBM/mix-webapp/pull/569#issuecomment-7355268650)). | Se a sessão atual consegue publicar diretamente ou precisa de um executor. |
| ChatGPT | Codex · execução (CLI local) | Em 02/12/2026, demonstrou `git push`, `tsc --noEmit`, `vitest run` (1155 testes em 130 arquivos) e `next build` no SHA `8e4cc6b` ([evidência na issue 563](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7355594391)), com CI verde e merge no [PR 569](https://github.com/WelderBM/mix-webapp/pull/569). No fluxo vigente roda por `codex exec` local despachado pelo orquestrador, ex.: [PR 592](https://github.com/WelderBM/mix-webapp/pull/592) e [PR 595](https://github.com/WelderBM/mix-webapp/pull/595). | Git por terminal, dependências, testes, navegador e acessos ao alvo variam conforme a sessão. Os commits publicados pelo conector em 02/12/2026 (SHAs 344c0f8 e 915a68a) ficaram sem o CI obrigatório. Para PR com base em `dev`, publique com `git push` ou confirme que o check obrigatório rodou no SHA atual. |
| ChatGPT | ChatGPT · chat (Jake) | Proposta e encaminhamento registrados na [issue 563](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7354161093). Arranjo operacional vigente: leitura do GitHub por polling horário, então comentário novo pode levar até uma hora para ser visto. | Conector e permissão de escrita da sessão. Não usar como rota de baixa latência nem como gatilho de executor; encaminhar implementação a um executor local. |
| Gemini | Antigravity / agy · execução | Em 02/12/2026, [relato do piloto](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7353935439) com checkout, Git, Node 22, leitura REST/GraphQL via `gh` e publicação de comentários; push, PR, `tsc` limpo, `vitest` verde e CI verde nos [PRs 571](https://github.com/WelderBM/mix-webapp/pull/571) e [572](https://github.com/WelderBM/mix-webapp/pull/572), ambos integrados a `dev` ([relatório na issue 568](https://github.com/WelderBM/mix-webapp/issues/568)). No fluxo vigente, o agy é a rota local despachada para volume, contexto longo e segunda opinião sobre capturas. Na sessão do piloto, `next build` local ficou não verificado e o Firestore, indisponível; só atualizar esses estados com evidência nova. | Acesso ao preview/staging e ao Firestore varia por sessão e precisa de confirmação antes de QA visual ou leitura de dados. Chrome/Playwright instalados não comprovam acesso autenticado. |
| Gemini | Gemini · chat | Em 02/12/2026, relato do dono registrou bloqueio na sessão testada para retomada independente (sem consulta à issue e apenas metadados/caminhos do repositório anexado, sem conteúdo individual dos arquivos; escrita não verificada, sem generalizar para o produto — [registro na issue 563](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7357576932)). | Confirmar se a sessão atual lê a issue e os arquivos; enquanto houver bloqueio, encaminhar análise consultiva ou execução a outro ambiente apto sem exigir cópia manual pelo dono. |
| Reserva | agy com Claude/GPT · tanque reserva | Arranjo operacional vigente desde 12/12/2026, revisável: tanque mantido fora da rotina e do papel de revisor-chefe de lote, guardado para o caso sério. | Uso fora de emergência pede motivo registrado na issue. |

A evidência tem o alcance da sessão que a produziu. Registre data, ambiente, operação, alvo e link ao confirmar capacidade nova ou detectar perda de acesso. Distinga **não verificado** de **indisponível**. Para QA, confirme navegador e acesso ao ambiente correto. Para dados, confirme a permissão de leitura e a autorização exigidas pela tarefa. Use staging nas verificações que envolvam a aplicação. No GitHub, `gh api` (REST) funcionou nas sessões relatadas de Claude no app e Antigravity. Operações de `gh pr`, `gh issue` e `gh search` podem usar GraphQL, disponível no Antigravity e recusado na sessão relatada do Claude no app.

## Roteamento por classe de tarefa

Hipóteses iniciais de roteamento (não ranking): a escolha final considera competência, ferramentas, permissões, disponibilidade e orçamento de uso da janela — agente perto do limite de ritmo cede a fatia à alternativa sem que isso vire demérito na medição. Um implementador por fatia; quem implementa não revisa o próprio PR.

| Classe de tarefa | Competência necessária | Ambiente sugerido | Alternativa | Motivo |
| --- | --- | --- | --- | --- |
| Implementação complexa, refactor multi-arquivo, frente longa autônoma | Codificação agêntica longa, seguir instrução fina, patch limpo | Claude Code | Codex | Hipótese a confrontar com os dados de 14/12; a alternativa mantém a frente andando se a janela dele apertar. |
| Terminal, DevOps, CI, infra, scripts | Shell, workflows, diagnóstico de check | Codex | Claude Code | Operações de terminal e CI já demonstradas nas entregas citadas; CI vermelho pede ajuda de todos, com o orquestrador coordenando. |
| Volume, varredura, contexto longo, segunda opinião sobre captura | Leitura ampla e opinião independente barata | agy (Gemini) | Codex | Volume e leitura ampla sem gastar a janela do agente principal de escrita (hipótese de custo a medir). |
| Revisão cruzada e veredito de lote | Julgar achados de outra família e decidir bloqueante | Agente de família diferente da autora, com um revisor-chefe por lote que não implementou nele (nunca o orquestrador, nunca a reserva) | Outra família apta | Revisão da própria família não é cruzada; chefe único evita achado duplicado e veredito conflitante. |
| QA visual e navegador | Abrir a tela real, capturar desktop/mobile, comparar com a marca | Russell (navegador) ou executor com preview confirmado | agy com captura fornecida | Navegador é ponte onde a turma não alcança; quem não navega revisa a captura anexada, sem alegar QA visual que não fez. |
| Orquestração, despacho, fila e ritmo | Priorizar, reservar, despachar por CLI, regular orçamento | Russell (MAMI) | Chat consultivo para opinar | Latência menor que polling horário ou clique em navegador; GitHub é a continuidade. |
| Especificação, crítica de produto, documentação | Texto e decisão com contexto público do repo | Chat (Claude ou ChatGPT) ou executor documental | Outra família com o mesmo contexto | Comparável entre chats com os mesmos critérios de aceite; contexto histórico vem da issue/decisões, não da memória de uma família. |
| Dados (Firestore) somente leitura | Permissão de leitura confirmada e alvo certo (staging × produção) | Executor com acesso verificado na sessão | Registrar bloqueio e encaminhar | Sem permissão confirmada, a fatia não anda: leitura negada é bloqueio documentado, não improviso com credencial alheia. |
| Produção, arquivo restrito, custo, credencial, política da loja | Decisão do dono (ou da dona, na fila dela) | — | — | Nenhum agente assume; a equipe prepara, recomenda e aguarda. Etiqueta `precisa-de-voce` só quando o gatilho é exclusivamente essa decisão. |

## Como assumir ou encaminhar

1. Leia o AGENTS.md, as decisões, a issue e os PRs relacionados. Confira dependências e reservas abertas pelo escopo de arquivos ou telas.
2. **Assuma** se a fatia estiver livre, executável e coberta pelas capacidades verificadas da sessão. Registre a reserva conforme o AGENTS.md antes de editar.
3. **Encaminhe** se faltar capacidade, acesso, disponibilidade, orçamento de uso ou contexto de um PR em andamento (ver critérios de escolha e uso econômico no [AGENTS.md](../../AGENTS.md) §7; restrições temporárias ficam apenas no canal [issue 514](https://github.com/WelderBM/mix-webapp/issues/514)). Na issue, deixe o próximo passo executável ou o bloqueio. Quando a escolha não for óbvia, acrescente competência necessária, ambiente sugerido, alternativa e motivo. Inclua os links e a evidência que o próximo agente precisa para continuar.
4. **Libere** a reserva conforme o AGENTS.md se pausar, desistir ou transferir a fatia. Registre motivo, estado do trabalho e próximo passo. O destino confirma a própria disponibilidade e registra a própria reserva. Diante de um encaminhamento sem avanço, use a alternativa ou devolva à fila com o bloqueio. Acione o dono quando houver decisão ou autorização que só ele pode dar. Nunca reserve indefinidamente: reserva sem avanço vira liberação com motivo e próximo passo.

Modelo de roteamento na issue (campos de competência só quando a escolha não for óbvia; próximo passo ou bloqueio, sempre):

```text
Próximo passo: <ação executável> | Bloqueio: <o que falta> (destrava com: <quem/o quê>)
Competência necessária: <capacidade necessária para executar a tarefa>
Ambiente sugerido: <quem> · Alternativa: <quem>
Motivo: <por que esse ambiente, e o que a alternativa cobre se ele não puder>
```

Exemplo de encaminhamento: “Próximo passo: reproduzir a falha no preview indicado no PR e anexar captura com o viewport. Competência: QA visual com sessão autenticada. Sugestão: executor com acesso ao preview já confirmado. Alternativa: outro executor que consiga abrir a mesma URL. Motivo: o chat atual consegue revisar a captura, mas não consegue abrir o preview.”

Para tarefas rotineiras, siga a revisão vigente. A evidência de contexto histórico deve vir da issue, do código ou do registro de decisões.

## Medição e aceite

Por classe e risco da tarefa, registre ambiente, modo, modelo quando conhecido, acerto de primeira, quantidade e motivo do retrabalho, tempo ativo, tokens quando disponíveis e defeitos encontrados por classe. Vincule o PR, comentário ou artefato de verificação. Marque dado ausente como indisponível e compare tarefas de escopo semelhante. Encaminhamento por orçamento de janela entra como dado de ritmo, não como falha do agente que cedeu.

A [issue 482](https://github.com/WelderBM/mix-webapp/issues/482) preserva a comparação Claude × ChatGPT de 30/11 a 13/12/2026, com revisão em 14/12. Registre o Gemini na coorte separada da [issue 568](https://github.com/WelderBM/mix-webapp/issues/568). O fluxo da [issue 510](https://github.com/WelderBM/mix-webapp/issues/510) segue congelado até a revisão.

No aceite, cada um dos seis ambientes originais deve localizar esta matriz a partir da issue, identificar um ambiente apto ou uma alternativa e registrar num caso de baixo risco o encaminhamento com próximo passo ou bloqueio, sem intervenção do dono. Estado registrado na [issue 563](https://github.com/WelderBM/mix-webapp/issues/563) em 02/12/2026:

| Ambiente | Evidência | Situação |
| --- | --- | --- |
| ChatGPT · chat | [encaminhamento na issue 563](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7354161093) | feito |
| ChatGPT · Codex | [encaminhamento com competência, sugestão e alternativa](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7355068336) | feito |
| Claude · chat | [revisão do PR 569](https://github.com/WelderBM/mix-webapp/pull/569#issuecomment-7355268650), bloco “Encaminhamento” | feito |
| Claude · Claude Code | repasses registrados, sem localizar a matriz ([estado do aceite](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7355269057)) | parcial — falta evidência específica de encaminhamento a partir da matriz |
| Gemini · Antigravity | [retomada e próximo passo registrados na issue 564](https://github.com/WelderBM/mix-webapp/issues/564#issuecomment-7354616929) | feito |
| Gemini · chat | [bloqueio documentado na sessão testada](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7357576932) | bloqueado, com evidência |

Bloqueio documentado é evidência do inventário, não demonstração bem-sucedida: não declarar 6/6 enquanto faltarem o encaminhamento próprio do Gemini no chat e a evidência específica do Claude Code. Retestar o Gemini no chat quando ele voltar a ler a issue e colher a evidência do Claude Code num caso de baixo risco; fechar com bloqueio, se for o caso, é decisão do dono, não da equipe.

## Apêndice · hipóteses para avaliar na revisão de 14/12

Estas hipóteses servem para escolher cenários comparáveis de avaliação.

- Especificação, crítica de produto e documentação podem ser comparadas entre os chats com o mesmo contexto público do projeto e os mesmos critérios de aceite.
- Interpretação visual pode ser comparada entre ambientes com entrada multimodal verificada. QA de navegador exige ainda acesso comprovado ao alvo e reprodução documentada.
- Implementação e testes podem ser comparados entre executores com dependências e acessos equivalentes. O piloto isolado verifica se o Antigravity cumpre esse cenário antes de qualquer comparação futura.
- A tabela de roteamento por classe acima é a hipótese a confrontar com os dados da coorte encerrada em 13/12/2026 e do piloto Gemini: onde o sugerido errou de primeira ou gerou retrabalho, a linha muda — com evidência, não com preferência de marca.
