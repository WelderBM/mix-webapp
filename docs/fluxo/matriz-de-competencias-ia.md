# Matriz compartilhada de competências de IA

Esta matriz é o inventário de capacidades da [issue 563](https://github.com/WelderBM/mix-webapp/issues/563). A [issue 506](https://github.com/WelderBM/mix-webapp/issues/506) concentra as decisões de roteamento e custo. As regras vigentes estão no [AGENTS.md](../../AGENTS.md) e no [registro de decisões](../decisoes.md). A referência nos pontos de entrada fica para o PR da [issue 564](https://github.com/WelderBM/mix-webapp/issues/564).

## Capacidades verificadas por ambiente

A família identifica o agente. O modelo e sua versão identificam o que rodou naquela sessão, quando a interface expõe essa informação. O modo indica onde o agente atua (chat ou executor). Ferramentas instaladas e permissões efetivas são registradas separadamente: Git não comprova permissão de push, e um navegador instalado não comprova acesso autenticado ao staging.

| Família | Ambiente e modo | Evidência observada no projeto | O que confirmar antes de encaminhar |
| --- | --- | --- | --- |
| Claude | Claude no app · chat | Em 02/12/2026, sessão com área de trabalho: clone, leitura e comentário no GitHub por REST. GraphQL recusado e push ainda por testar ([revisão do PR 569](https://github.com/WelderBM/mix-webapp/pull/569#issuecomment-7355268650)). | Se a sessão atual consegue publicar diretamente ou precisa de um executor. |
| Claude | Claude Code · execução | Entrega documentada no [PR 570](https://github.com/WelderBM/mix-webapp/pull/570), com alteração versionada e PR. | Checkout e execução de testes na sessão atual, navegador e acesso ao alvo, se exigidos. |
| ChatGPT | ChatGPT · chat | Proposta e encaminhamento registrados na [issue 563](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7354161093). | Conector e permissão de escrita da sessão. Encaminhar implementação a um executor. |
| ChatGPT | Codex · execução | Leitura de arquivos e PR, consulta de reservas e registro da reserva da issue 563 pelo conector GitHub, em 02/12/2026. | Git por terminal, dependências, testes, navegador e acessos ao alvo variam conforme a sessão. Os commits publicados pelo conector em 02/12/2026 (SHAs 344c0f8 e 915a68a) ficaram sem o CI obrigatório. Para PR com base em `dev`, publique com `git push` ou confirme que o check obrigatório rodou no SHA atual. |
| Gemini | Gemini · chat | Leitura ou escrita direta no GitHub ainda sem evidência para este ambiente. | Demonstrar acesso à issue e capacidade de publicar um encaminhamento ou indicar um executor. |
| Gemini | Antigravity · execução | Em 02/12/2026, [relato do piloto](https://github.com/WelderBM/mix-webapp/issues/563#issuecomment-7353935439) com checkout, Git, Node 22, leitura REST/GraphQL via `gh` e publicação de comentários. Chrome e Playwright estavam instalados. No mesmo dia, o piloto demonstrou push, abertura de PR, `tsc` limpo, `vitest` verde e CI verde nos [PRs 571](https://github.com/WelderBM/mix-webapp/pull/571) e [572](https://github.com/WelderBM/mix-webapp/pull/572), ambos integrados a `dev`. O PR 572 teve 1155 testes passando ([relatório na issue 568](https://github.com/WelderBM/mix-webapp/issues/568)). | Ainda por validar no piloto: execução local de `next build`, acesso ao preview e ao staging. Firestore e automação do canal indisponíveis na sessão relatada. |

A evidência tem o alcance da sessão que a produziu. Registre data, ambiente, operação, alvo e link ao confirmar capacidade nova ou detectar perda de acesso. Distinga **não verificado** de **indisponível**. Para QA, confirme navegador e acesso ao ambiente correto. Para dados, confirme a permissão de leitura e a autorização exigidas pela tarefa. Use staging nas verificações que envolvam a aplicação. No GitHub, `gh api` (REST) funcionou nos dois ambientes relatados. Operações de `gh pr`, `gh issue` e `gh search` podem usar GraphQL, disponível no Antigravity e recusado na sessão relatada do Claude.

## Como assumir ou encaminhar

1. Leia o AGENTS.md, as decisões, a issue e os PRs relacionados. Confira dependências e reservas abertas pelo escopo de arquivos ou telas.
2. **Assuma** se a fatia estiver livre, executável e coberta pelas capacidades verificadas da sessão. Registre a reserva conforme o AGENTS.md antes de editar.
3. **Encaminhe** se faltar capacidade, acesso ou contexto de um PR em andamento. Na issue, deixe o próximo passo executável ou o bloqueio. Quando a escolha não for óbvia, acrescente competência necessária, ambiente sugerido, alternativa e motivo. Inclua os links e a evidência que o próximo agente precisa para continuar.
4. **Libere** a reserva conforme o AGENTS.md se pausar, desistir ou transferir a fatia. Registre motivo, estado do trabalho e próximo passo. O destino confirma a própria disponibilidade e registra a própria reserva. Diante de um encaminhamento sem avanço, use a alternativa ou devolva à fila com o bloqueio. Acione o dono quando houver decisão ou autorização que só ele pode dar.

Exemplo de encaminhamento: “Próximo passo: reproduzir a falha no preview indicado no PR e anexar captura com o viewport. Competência: QA visual com sessão autenticada. Sugestão: executor com acesso ao preview já confirmado. Alternativa: outro executor que consiga abrir a mesma URL. Motivo: o chat atual consegue revisar a captura, mas não consegue abrir o preview.”

Para tarefas rotineiras, siga a revisão vigente. A evidência de contexto histórico deve vir da issue, do código ou do registro de decisões.

## Medição e aceite

Por classe e risco da tarefa, registre ambiente, modo, modelo quando conhecido, acerto de primeira, quantidade e motivo do retrabalho, tempo ativo, tokens quando disponíveis e defeitos encontrados por classe. Vincule o PR, comentário ou artefato de verificação. Marque dado ausente como indisponível e compare tarefas de escopo semelhante.

A [issue 482](https://github.com/WelderBM/mix-webapp/issues/482) preserva a comparação Claude × ChatGPT de 30/11 a 13/12/2026, com revisão em 14/12. Registre o Gemini na coorte separada da [issue 568](https://github.com/WelderBM/mix-webapp/issues/568). O fluxo da [issue 510](https://github.com/WelderBM/mix-webapp/issues/510) segue congelado até a revisão.

No aceite, cada um dos seis ambientes deve localizar esta matriz a partir da issue, identificar um ambiente apto ou uma alternativa e registrar num caso de baixo risco o encaminhamento com próximo passo ou bloqueio, sem intervenção do dono. Guarde os seis resultados na issue 563, com links. Quando faltar evidência de um ambiente, mantenha o aceite pendente para ele.

## Apêndice · hipóteses para avaliar na revisão de 14/12

Estas hipóteses servem para escolher cenários comparáveis de avaliação.

- Especificação, crítica de produto e documentação podem ser comparadas entre os chats com o mesmo contexto público do projeto e os mesmos critérios de aceite.
- Interpretação visual pode ser comparada entre ambientes com entrada multimodal verificada. QA de navegador exige ainda acesso comprovado ao alvo e reprodução documentada.
- Implementação e testes podem ser comparados entre executores com dependências e acessos equivalentes. O piloto isolado verifica se o Antigravity cumpre esse cenário antes de qualquer comparação futura.
