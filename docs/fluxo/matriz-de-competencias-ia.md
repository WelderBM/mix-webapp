# Matriz compartilhada de competências de IA

> Proposta inicial — #563, parte do épico #562. Não substitui decisões vigentes. Referências: #506, #482, #514, #510, AGENTS.md. Revisar com Claude, ChatGPT e Gemini antes de adotar.

## Finalidade
Encaminhar trabalho à família e ao ambiente com melhor adequação demonstrada, evitando depender de memória privada, transferências manuais e três opiniões sobre toda tarefa. Nenhuma família tem autoridade superior; decisões comerciais e permissões continuam com o dono.

## Hipóteses iniciais (não são benchmarks)
| Tarefa | Primeira opção | Alternativa / colaboração | Evidência requerida |
|---|---|---|---|
| Contexto histórico, arquitetura e domínio | Claude (chat/Code) | ChatGPT/Codex; Gemini após onboarding | decisões e código citados; não depender de memória |
| Planejamento, crítica, especificação e produto | ChatGPT (chat) | Claude, Gemini | critérios verificáveis e divergências |
| Documentação extensa | Claude (chat/Code) | ChatGPT/Codex | consistência com AGENTS.md e fontes |
| Análise visual, multimodal e comparação de alternativas | Gemini ou ChatGPT (chat) | Claude | evidência visual e fontes; verificar ferramentas disponíveis |
| Implementação/refatoração/testes | Claude Code ou Codex | Antigravity após piloto | CI, testes locais, diff, ambiente staging |
| QA visual no navegador | Antigravity, se navegador disponível | Claude Code/Codex com ferramentas equivalentes | reprodução, screenshots, viewport e evidência |
| Revisão de PR | família diferente da autora, conforme regra vigente | outro revisor disponível | SHA revisado, achados, testes |
| Decisão de produto, custo, acesso ou produção | dono | recomendação dos agentes | registro explícito da decisão |

A tabela não demonstra superioridade intrínseca: modelo, versão, ferramentas, acesso, limite e familiaridade mudam. Gemini ainda não tem histórico comparável confirmado no projeto. O teste #482 mede Claude/ChatGPT até 13/12; não misturar retrospectivamente seus resultados com novo piloto. #510 está congelada até a revisão de 14/12.

## Chat versus execução
- Chat Claude, ChatGPT e Gemini: discutir, triar, especificar, revisar e registrar no GitHub quando houver permissão. Sem alegar execução de código ou acompanhamento automático inexistente.
- Claude Code, Codex e Antigravity: implementar fatias reservadas, em branch/worktree própria de dev, staging, testes e PR. Acesso efetivo e ferramentas devem ser testados, não presumidos.
- Um agente que não consegue publicar registra a falha verificável e indica o artefato/pendência ao dono. Não expor credenciais.

## Roteamento compartilhado
Antes de assumir: ler AGENTS.md, decisões e issue; conferir dependências, reservas e PRs atuais. Escolher por competência necessária, experiência observada, ferramentas efetivamente disponíveis, custo e capacidade. Segurança e prioridades vigentes precedem preferência de agente.
Na issue, registrar em texto curto:
- Competência necessária:
- Família/ambiente sugeridos e motivo:
- Alternativa se indisponível:
- Próximo passo executável ou bloqueio:
- Evidência de conclusão:

Se outro agente for mais adequado, encaminhar com contexto e link; não segurar reserva em nome de agente ausente. Se tiver competência equivalente e tarefa urgente, assumir respeitando o protocolo vigente. Evitar encaminhamento circular; uma tentativa sem avanço verificável volta à fila ou ao dono conforme regra do canal #514. Não exigir consenso triplo para tarefas rotineiras.

## Aprendizado e revisão
Por classe de tarefa, registrar família, ambiente, modelo quando disponível, dificuldade/risco, resultado (primeira tentativa/ajuste/refeito/abandonado), retrabalho, tempo ativo, consumo se exposto e evidência. Distinguir ausência de métrica de zero. Comparar tarefas semelhantes; registrar limitações da amostra e evitar ranking global. Após piloto separado de Gemini, revisar a matriz com os três agentes e o dono; registrar decisões no docs/decisoes.md. Alterar preferências apenas com evidência ou necessidade operacional explicitada.

## Adoção
Este documento é rascunho para revisão. Não altera reserva, gate, produção, canal ou automações. Integração ao AGENTS.md e aos entrypoints será coordenada com #564. Nenhum custo/credencial nova autorizado.
