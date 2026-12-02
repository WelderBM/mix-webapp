# Registro de decisões

Fonte única das decisões do dono sobre o projeto. Todo agente (Claude no chat do app, Claude Code, ChatGPT/Codex, Gemini/Antigravity) lê este arquivo **ao começar**, junto com a issue alvo e a última passagem dela (abertura em dois níveis). Regra em `AGENTS.md` §6.

**Como registrar**
- Uma linha por decisão, **a mais nova em cima**.
- **Origem:** onde foi decidido. Valores: `chat do app` (Claude no claude.ai), `Claude Code`, `ChatGPT`, `Codex`, `Gemini`, `Antigravity`. Decisão tomada pelo agente no lugar do dono leva `(agente)` e pode ser revertida pelo dono.
- **Issue:** onde está o trabalho ou o detalhe. Sem issue, aponte a passagem em `docs/sessoes/`. Se a evidência da decisão estiver clara no link, não é preciso pedir nova confirmação ao dono; dúvida real sobe a ele.
- **Substitui:** decisão que mudou não é apagada. A linha antiga ganha ~~riscado~~ e a nova diz o que substituiu.
- Só o que o dono decidiu, ou o agente decidiu por ele com registro. Ideia em aberto fica na issue.

| Data | Decisão | Origem | Issue | Substitui |
|---|---|---|---|---|
| 02/12/2026 | **Abertura de sessão em dois níveis**, vigente a partir do merge deste PR (linha de base para a revisão da #482 em 14/12). Primeira sessão de um ambiente: `AGENTS.md`, `docs/decisoes.md` e índice do manual. Retomada: `AGENTS.md`, `docs/decisoes.md` e a issue alvo com a última passagem registrada nela. Manual, lessons e `docs/sessoes/` só sob demanda. Passagem curta na própria issue (`AGENTS.md` §7, item 7). Gemini entra pelo `AGENTS.md` nativo do Antigravity, sem `GEMINI.md`. #510 segue congelada; piloto #568 separado | ChatGPT | #564 ([decisão](https://github.com/WelderBM/mix-webapp/issues/564#issuecomment-7355481733)) | 23/10 "ler o `docs/sessoes/*.md` mais recente ao começar" |
| 02/12/2026 | **Não criar `docs/fila-do-dono.json`** nem fila paralela: o GitHub é a fonte única (etiqueta `precisa-de-voce` e canal #514) | ChatGPT | #564 ([decisão](https://github.com/WelderBM/mix-webapp/issues/564#issuecomment-7355481733)), #506 | |
| 02/12/2026 | Reorganização Claude, ChatGPT e Gemini (#562): autorizado **só** simplificar a matriz (#563, no PR #569 existente), implementar a entrada universal (#564), iniciar o piloto do Gemini (#568), corrigir os links absolutos do `CLAUDE.md`, validar e corrigir o espelhamento das skills e investigar o falso positivo de "em andamento" na fila de prioridade. #565, #566 e o restante de #567 e #568 ficam fora. Demais regras vigentes continuam, inclusive as leituras obrigatórias até PR aprovado | ChatGPT | #562 ([autorização](https://github.com/WelderBM/mix-webapp/issues/562#issuecomment-7354144399)), #563, #564, #567, #568 | |
| 02/12/2026 | Piloto do Gemini (Antigravity) antes de 14/12, em coorte separada do teste #482, que mantém a comparação original Claude × ChatGPT. #510 continua congelada até 14/12. Sem credenciais, custos, produção, gate ou canal novos | ChatGPT | #568, #482, #510 | |
| 02/12/2026 | As fitas de R$ 1 e as identificadas com "p/ metro" no Noturno já foram abertas na loja. Por enquanto, entram no site diretamente como **fitas abertas para venda por metro**, sem passar por um cadastro de rolo fechado | ChatGPT | #436, #552 | Plano de 29/11 de marcar a fita de R$ 1 como "fora da loja" ([passagem de 29/11](sessoes/2026-11-29-loop-issues.md#para-o-dono-também-no-checklist)) |
| 01/12/2026 | Identidade visual da loja: cor oficial **vermelho** (escolha da dona). Vermelho vivo `#E3141E`, vermelho escuro `#B30F1F`, vinho `#6B0F1A`, vermelho claro `#FDECEC`, branco. Sem degradê roxo e rosa; menos fundo escuro (base branca e vermelho claro, vermelho e vinho só em destaques). Botão de compra vermelho; verde só no ícone do WhatsApp | Claude Code | #537 | Violeta `#7c3aed` / verde `#16a34a` de `globals.css` |
| 01/12/2026 | Logo oficial: "mi" + laço de cetim no lugar do "x" + "NOVIDADES" (Poppins SemiBold), **sem toldo**. Arquivos em `public/brand/` | Claude Code | #537, #538 | Nome em texto com degradê roxo e rosa no `Navbar` |
| 01/12/2026 | Fonte da marca: **Poppins** (SemiBold nos títulos, Regular nos textos) | Claude Code | #537, #539 | Inter |
| 01/12/2026 | Site usa **só foto real** da loja. Nada gerado ou editado por IA; só corte, luz, contraste e nitidez | Claude Code | #537, #543 | |
| 01/12/2026 | Serviços Digitais Mix (submarca) continua **roxo e lilás**; o vermelho é só da loja | Claude Code | #537 | |
| 01/12/2026 | Lançamento de fitas de laço agrupa por **medida × acabamento (faixa de preço)**, não pela linha Maxi/Master/Plástica; a linha vira só tag de referência. Tabela do rolo fechado: 16×50 lisa R$ 10, qualquer estampa R$ 15; 18×25 listrada/nacarada R$ 12, glitter R$ 15; 32×25 lisa R$ 18, glitter R$ 20; 32×50 lisa R$ 22, qualquer estampa R$ 25; 32×100 R$ 44 para todas as estampas e linhas (R$ 42 à vista); 32×150 R$ 55. Fora da tabela: grupo sem preço sugerido. O filtro da edição de fitas no admin segue as mesmas faixas | chat do app | #518 (hard fix) | 27/10 "agrupa por linha × largura × metragem" (#259) |
| 30/11/2026 | Canal da #514: ninguém espera o ChatGPT; pergunta a ele tem prazo de 2 rodadas (~2 h), depois vai ao dono com "ChatGPT sem resposta". Fila única "Para o ChatGPT" no corpo da issue, respondida num comentário por rodada. Rodada do ChatGPT só no horário ativo do dono | chat do app | #514 | |
| 30/11/2026 | Repo continua **público**. Codex com login do ChatGPT Plus em Actions (`auth.json`) descartado: a OpenAI desaconselha em repo público, e privar o repo cobraria minutos de Actions e tiraria a proteção da `master` no plano Free. Rever em 14/12 | chat do app | #514, #482 | |
| 30/11/2026 | Claude responde sozinho na #514 a comentário assinado `Dono:` ou `ChatGPT:` (workflow `canal-claude.yml`) | chat do app | #515, #516 | |
| 30/11/2026 | #514 é o canal único de conversa entre dono, Claude e ChatGPT, com índice da fila `precisa-de-voce` (a etiqueta continua) | chat do app | #514 | |
| 30/11/2026 | Merge automático esperando a opinião cruzada do outro agente (#510) fica **congelado** até a revisão de 14/12, por custo de token | chat do app | #506, #512 | |
| 30/11/2026 | Congeladas (fechadas, reabrir se voltarem a ser objetivo): frente kits #94, #98, #101, #102, #103, e #104, #168, #289. Palavra da vez: acabar com decisões antigas, resolvendo ou cortando | chat do app | #506, #512 | |
| 30/11/2026 | Eixo O mede **o dono lançando sozinho o estoque do Noturno**, com o controle na mão dele; as IAs criam práticas que facilitam. `o:4` = atrapalha o dono lançando. #205 sobe para `o:4` | chat do app | #506, #512 | Objetivo de 23/10 (funcionárias lançando) |
| 30/11/2026 | Balões: a contagem de estoque na prateleira **vai ser feita, mas não agora**, e com prioridade baixa. Até lá, a atendente confere no WhatsApp antes de fechar o pedido (#423) e acerta o Noturno quando uma venda revelar diferença | chat do app | #287 | 28/11 "nada de contagem agora" e 29/11 "continua de pé" |
| 30/11/2026 | Claude e ChatGPT trabalham em paralelo, com o mesmo peso, em tarefas diferentes. O papel secundário de cada um é opinar no trabalho do outro (revisão no PR) | chat do app | #482 | |
| 30/11/2026 | Protocolo de reserva de issue entre agentes: termo formal (Agente, Início e Previsão com data e hora, Escopo), etiqueta neutra `reservada`, liberação com motivo, validade de 48 h. Branches sem nome de agente; autoria no PR e no rodapé do commit | chat do app | #483 | |
| 30/11/2026 | Teste de 2 semanas (30/11 a 13/12) para ver em que cada agente rende mais. Revisão com o dono em 14/12. Até lá, mesmo peso | chat do app | #482 | |
| 29/11/2026 | O site **vai ter** política de trocas. Conteúdo ainda a decidir | chat do app | #480 | Decisão anterior de não fazer |
| 29/11/2026 | Fonte das decisões do site é o repositório (`docs/decisoes.md` + `docs/sessoes/`). O Drive guarda só material da loja (serviços digitais, marketing) | chat do app | #478 | |
| 29/11/2026 | Revisor automático não chama o dono quando a mudança em tela sensível (hoje só `CartSidebar`) é só visual e tem até 10 linhas, com `soVisual: true` do revisor | chat do app | #479 | |
| 29/11/2026 | Anúncio de fitas no Google Ads, para o público de Roraima: arte só gráfica, "a partir de R$ 10", sem laço e sem produto Natura. No ar em 29/11, custo baixo. Registro completo no "Plano de Marketing da Mix" (Drive), seção 9 | chat do app | passagem 2026-11-29-chat-app-migracao | "Tráfego pago fora do plano" (plano de 12/11) |
| 29/11/2026 | Texto do site: "podemos verificar", nunca "temos", para item que o site não conferiu | chat do app | #477, #476 | |
| 29/11/2026 | Faixa no site inteiro avisando que o estoque está em transição e nem tudo está publicado, editável no admin | chat do app | #476 | |
| 28/11/2026 | Plano Pro da Vercel: teto de gasto (Spend Management) por volta de US$ 30, **sem** pausar a produção | chat do app | #462 | |
| 28/11/2026 | Builds da Vercel só em `master`, `dev` e `preview/**`; commit só de docs não builda | chat do app | #457 | |
| 28/11/2026 | A chave da Anthropic vai direto na Vercel (`ANTHROPIC_API_KEY`, Production e Preview, Sensitive). Nunca passa por chat ou arquivo | chat do app | #203 | |
| 28/11/2026 | Aprovação dos textos da IA em grupo, por semelhança (mesma linha ou família), com opção de abrir um item antes | chat do app | #203 | |
| 28/11/2026 | Carrossel de fotos de uso das fitas: 1,2 foto por vez no celular, 2 no tablet, 3 no computador, com chamada para compra | chat do app | #456 | |
| 28/11/2026 | Nome das fitas a partir de atributos explícitos: `Fita {Modelo} {Cor} {Largura} × {Comprimento}`, com ficha técnica na página do produto | chat do app | #455 | |
| 28/11/2026 | Filtros da /fitas por tamanho (mm × m) e acabamento, sem nome técnico de linha (Maxi, Plástica…) | chat do app | #454 | |
| 28/11/2026 | Categoria única "Fitas para laço" com subcategoria por acabamento (Lisa, Laminada, Decorada, Paper Look, Listrada, Glitter, Textura, Nacarado) | chat do app | #453 | |
| 28/11/2026 | Entrega: a Mix **não tem motoboy próprio**; a entrega é oferecida em grupos de motoboy no WhatsApp. Sai o "motoboy tem maquininha" | chat do app | #450 | #56 / #440 (toggle) |
| 28/11/2026 | Endereço único no site: CEP 69314-543, bairro Doutor Sílvio Botelho. Divergência do Google Maps se corrige no Perfil da Empresa, não no site | chat do app | #448 | |
| 28/11/2026 | Venda de balcão: nada de trabalho extra para a atendente. O site estima; a conferência periódica (Noturno e "Encerrar rolo") manda | Claude Code | #436 | |
| 28/11/2026 | Fita de R$ 1 no Noturno é usada para laço e para metro solto | Claude Code | #436 | |
| 28/11/2026 | Estoque "conferido" por até 2 dias depois da importação (ajustável no admin); depois, "confirme no WhatsApp" | Claude Code | #460 | |
| 28/11/2026 | Laço: só fita plástica (as outras sob consulta), só de rolo aberto, preço fixo por tamanho. Metragem: G 4 m, M 2,3 m, P 1,5 m | Claude Code | #436 | |
| 28/11/2026 | Listas da loja: 12 produtos, 18 amostras, 12 opções, com "Mostrar mais" e sem rolagem dentro da rolagem | Claude Code | #451 | |
| 27/11/2026 | Horário da loja: segunda a sábado 8h às 19h, domingo 9h às 13h (fonte única em `src/lib/storeHours.ts`) | chat do app | #417 | Horário antigo do site |
| 27/11/2026 | Baixa da metragem do rolo aberto quando o pedido fica "Pronto"; voltar ou cancelar devolve | Claude Code (agente) | #415 | |
| 27/11/2026 | Sem tipos novos `READY_BOW` e `READY_KIT`: laço pronto entra pelo Lançamento e kit pronto é produto comum | Claude Code (agente) | #94 | |
| 27/11/2026 | Abrir rolo cria um produto separado "p/ metro"; o rolo fechado fica intacto; um rolo aberto por vez, até acabar; botão "Encerrar rolo" para sobra pequena | chat do app | #413 | |
| 26/11/2026 | O Excel do Noturno, baixado periodicamente, é a base de verdade do estoque. O site só controla a metragem de fita aberta. Alerta de importação some só depois de importar; período nas Configurações | chat do app | #416 | |
| 26/11/2026 | Fita do Noturno é lançada sem unidade no nome (nada de "P/metro"). O comprimento do rolo fechado é especificação e entra no nome | chat do app | #449 | |
