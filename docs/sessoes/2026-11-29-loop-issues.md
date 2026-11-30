# Passagem 28 e 29/11/2026: conversa com o dono e loop de issues

> Documento de fim de conversa (procedimento em `docs/fluxo/guia-varias-conversas.md`).

## Resumo

- **Produção:** o `dev` foi promovido pelo dono no #452, antes deste loop. Tudo abaixo está no `dev` e vai para o ar na próxima promoção, que continua sendo feita pelo dono.
- **Acesso ao banco:** a sessão passou a ler produção e staging com contas de serviço só de leitura (variáveis de ambiente `FIREBASE_SERVICE_ACCOUNT_JSON_PROD` e `FIREBASE_SERVICE_ACCOUNT_JSON`, em base64). Nada foi gravado no banco.
- **Loop:** 13 PRs de código mergeados no `dev` (#461, #463, #464, #465, #466, #468, #469, #470, #471, #473, #474, #475) mais este documento (#472).

## Decisões do dono nesta conversa

| Tema | Decisão | Onde ficou |
|---|---|---|
| Venda de balcão | Nada de trabalho extra para a atendente. O site estima; a conferência periódica (Noturno e "Encerrar rolo") manda | #436 |
| Fita de R$ 1 no Noturno | É usada para laço **e** para metro solto. Itens de laço já existem no Noturno, mas não são usados (hábito) | #436 |
| Estoque fora de múltiplo do rolo | Provável rolo aberto. Vira alerta na importação (#471) | #436 |
| Integridade do estoque | O site só afirma o que o Noturno sustenta. "Estoque conferido" até **2 dias** (ajustável no admin); depois, "confirme no WhatsApp" | #460 |
| WhatsApp | Botão flutuante e "Perguntar no WhatsApp" no lugar de decisão | #460 |
| Laço | Só fita plástica (as outras sob consulta). Só rolo aberto (opção B). Preço fixo por tamanho | #436 |
| Listas | 12 produtos, 18 amostras, 12 opções. Cuidado com rolagem do dedo e da roda do mouse | #451 |
| Preço "a partir de" do anúncio | R$ 10 (Maxi 16mm FM 100L, 50 m; conferido no banco) | checklist |
| Metragem do laço | Já estava no banco: G 4 m, M 2,3 m, P 1,5 m | checklist |

**Achado para o dono (não decidido):** com fita de R$ 1/m, o laço Grande (4 m, R$ 5) deixa só R$ 1 pelo trabalho, menos que o Pequeno (R$ 1,50). Pelo custo do rolo (R$ 0,44/m), todos dão lucro. Depende do tempo de cada laço.

## PRs do loop

| PR | Issue | O quê |
|---|---|---|
| #461 | #457 | Vercel builda só `master`, `dev` e `preview/**`; push só de docs não builda |
| #463 | #458, #459 | Produto em ISR 5 min (falha relança, não guarda 404); home e /natura 10 min; menu 30 min; imagens 30 dias e larguras enxutas; Sentry a 10% |
| #464 | #448, #450 | Endereço único (CEP 69314-543, Doutor Sílvio Botelho); sai o toggle da maquininha |
| #465 | #460 | Estoque honesto pela idade da importação + botões de WhatsApp; fita por metro sem trava pela estimativa |
| #466 | #453 | Categoria única "Fitas para laço" com acabamento; botão "Padronizar categoria" (prévia, grava ao confirmar) |
| #468 | #449, #455 (fatia 1) | Nome "Fita {Modelo} {Cor} {Largura} × {Comprimento}"; botão "Padronizar nomes" com marca do Noturno |
| #469 | #454 | Filtros de /fitas por tamanho e acabamento |
| #470 | #451, #436 | Padrão único de listas; montador de laço com plásticas primeiro |
| #471 | #436 | Alerta "provável rolo aberto" na fila do Lançamento |
| #473 | #436, #453 | Sugestões das revisões: subcategoria ao salvar fita, "sob consulta" no resumo do laço, acento em PLÁSTICA |
| #474 | #455 (fatia 2) | Ficha técnica e "Como comprar na Mix" na página de produto |
| #475 | #455 | Ficha não afirma forma de venda sem cadastro; contagem deste documento |

Conferido nos 140 nomes reais de produção (só leitura): depois das duas migrações, nada mais a mudar e 140 nomes únicos.

## Para o dono (também no checklist)

1. **Promover `dev` → `master`.**
2. **Depois da promoção, no admin de produção › Fitas:** rodar "Padronizar categoria" e depois "Padronizar nomes" (as duas mostram prévia).
3. **Marcar a fita genérica de R$ 1 como "fora da loja"** no Lançamento, para não virar produto.
4. **Conferir no preview do `dev` (celular e computador):** listas (/categoria, /fitas, laço, balões, produto), botão flutuante, texto de estoque. Esta sessão não abre `*.vercel.app` (proxy) e não tem a configuração web do Firebase para subir a loja local com dados.
5. **Sentry (#162):** ver no painel se já chegou algum erro; se não, conferir `NEXT_PUBLIC_SENTRY_DSN` na Vercel.
6. **Título 4 do anúncio:** "Fitas a Partir de R$ 10".
7. **Tempo de cada laço** para decidir o preço do Grande.

## Ficou para depois

- **#399:** carrinho e montador de kit ainda leem o catálogo ao abrir. Plano no comentário da issue.
- **#455 fatias 2 e 3:** ficha técnica na página do produto e outras famílias.
- **#456:** carrossel de fotos de uso (depende das fotos da loja).
- **Itens "nova fita" sem subcategoria:** se a atendente salvar sem escolher, fica sem acabamento (sugestão da revisão do #466).
