# Rubrica de cross-review por risco (#675)

Revisão genérica já deixou passar defeito visual que o Welder viu. Esta
rubrica mira o que cada fatia pode quebrar: o revisor escolhe o(s) tipo(s)
do PR, confere item a item e cita a rubrica usada no veredito.

## Regras gerais

- **Revisor-chefe único, nunca o Russell e nunca quem implementou.** Ele
  decide sobre os achados (confirma, descarta com motivo) e posta o veredito:
  `0 bloqueantes` ou a lista de bloqueantes. Sem chefe, sem merge — inclusive o automático: quem despacha segura o PR
  em draft até o veredito postado no head exato e só então tira do draft;
  antes do push pós-veredito, voltar o PR pra draft (`gh pr ready --undo`).
  CI roda em draft; revisão automática roda ao sair do draft
  (`ready_for_review`), então undraft só com veredito e CI verde no head. Honestidade:
  hoje o pr-gate ainda não confere identidade do chefe nem head do veredito
  dele (lacuna #681); até lá é regra de processo, não trava mecânica.
  Chefe é nomeado na reserva da issue e nunca é o implementador — identidade
  pelo campo `Agente:` da reserva/PR (família + sessão/modelo), porque os
  commits saem como WelderBM; chefe de outra família, ou sessão diferente
  registrada quando a família é a mesma.
- **Profundidade proporcional ao risco e ao travessão**: risco baixo
  (docs de processo, usando o checklist de workflow sem tocar arquivo
  restrito) = checklist do tipo + CI;
  risco alto (visual, dados, arquivo restrito/workflow, preço, texto ao
  cliente) = checklist + rodada 2 ou prova extra do tipo
  (preview, teste de erro, fail-closed). E ao travessão (piso de bateria 5h que
  não se cruza, pra cota semanal durar até o reset). Cota apertada =
  menos frentes, mesma qualidade: nunca encurtar os itens da rubrica do tipo de risco
  da fatia; o que encolhe é a quantidade de frentes/PRs, não o rigor.
- **Evidência obrigatória:** o comentário de veredito cita rubrica(s)
  usada(s), head exato (SHA completo) e o que foi conferido de verdade.
  "Parece ok" sem conferir não é veredito.
- PR sem tipo claro (só docs/fluxo): rubrica workflow; evidência continua
  obrigatória (rubrica, SHA completo, o que foi conferido).
- Achado real 🔴 bloqueante / 🟡 importante (legenda: manual, seção 9) corrige no mesmo PR e re-revisa no head novo; importante também segura o
  merge, "0 bloqueantes" sozinho não libera com 🟡 aberto; veredito
  de head antigo não vale para head novo.

## Critério de severidade e aceite da issue (#699)

A severidade vem da **consequência verificável**, não do tamanho do diff nem de gosto. Todo achado cita a prova: um teste, um passo a passo, um trecho ou um link. A conferência mecânica fica em `scripts/mami/frente-qualidade.mjs`: `avaliarVeredito` para o merge e `avaliarAceite` para o aceite.

### Severidade

- 🔴 **Bloqueante:** quebra algo verificável no head atual, em uma destas frentes:
  - **comportamento** existente ou prometido no escopo da issue;
  - **dado:** perda, corrupção, gravação não idempotente ou ordem que deixa referência quebrada, dado pessoal em log, telemetria ou URL;
  - **segurança:** regra do Firestore afrouxada, secret exposto, permissão ampliada, caminho que libera em erro ou timeout (fail-open);
  - **promessa ao cliente:** preço ou à vista errado, texto que a loja não cumpre, identidade trocada;
  - **gate:** bypass de ruleset ou gate, teste pulado ou em quarentena, arquivo restrito sem autorização no head exato.

  Exemplos: migração que não dá para repetir; à vista aplicado em variante com preço próprio; leitura pública nova no Firestore; teste desativado para o CI ficar verde.
- 🟡 **Importante:** não quebra hoje, mas deixa defeito provável ou lacuna real. Exemplos:
  - caminho de erro sem teste;
  - caso de borda conhecido sem tratamento;
  - estado vazio ou de erro que degrada mal;
  - doc de processo que contradiz outra regra vigente;
  - item do escopo sem evidência de aceite.
- ⚪ **Menor:** estilo, nome, redação, refatoração opcional ou sugestão sem consequência verificável. Exemplos: nome de variável, comentário mais claro, erro de digitação em doc interno que não muda o sentido.

**Regra de dúvida**

- Na dúvida entre importante e bloqueante, o achado é tratado como **bloqueante até o chefe decidir**. O motivo da decisão vai no veredito.
- Menor **nunca segura merge sozinho**, mas é registrado no veredito (linha Achados) e entra no próximo push ou num PR de sugestões (manual, seção 9).
- Achado sem consequência verificável não fica como 🔴: o chefe rebaixa ou descarta, com motivo.

**Checklist de severidade (todo PR)**

- [ ] Cada achado cita a consequência verificável (teste, passo, trecho ou link).
- [ ] A classificação segue as definições acima. A dúvida entre importante e bloqueante foi tratada como bloqueante até a decisão do chefe.
- [ ] Os descartados têm motivo e os menores estão registrados sem segurar o merge.
- [ ] Há 0 bloqueantes e 0 importantes no head exato antes do merge.

### Aceite da issue além do CI verde

CI verde prova que os testes passam, não que o escopo foi entregue. A issue só fecha quando cada item do escopo está ligado a uma evidência.

- O implementador põe no PR o checklist de aceite, com uma linha por item do escopo da issue e a evidência de cada uma:
  - teste: arquivo e nome do caso;
  - doc: arquivo e seção;
  - comentário ou captura: link.
- O chefe confere item a item e registra no veredito (linha Aceite por item). Evidência que não prova o item conta como ausente.
- **Item sem evidência não fecha a issue.** Ou se corrige no PR, ou o PR usa `Refs #N` em vez de `Closes #N` e a issue continua aberta com o que falta listado.

**Checklist de aceite (copiar no PR)**

```text
Aceite (#N):
- [ ] 1. <item do escopo> — evidência: <teste arquivo:caso | doc arquivo#seção | link>
- [ ] 2. <item do escopo> — evidência: <...>
```

- [ ] Todo item do escopo da issue aparece no checklist.
- [ ] Toda linha tem evidência que prova o item, conferida pelo chefe.
- [ ] Item sem evidência mantém a issue aberta.

## 1. Visual (UI, layout, imagem, CSS)

- [ ] Preview/captura conferida em 360px e desktop; captura vai pro chat
      pro olho do Welder antes da promoção, não só o relatório.
- [ ] Sem corte, overflow horizontal, texto truncado ou área vazia nova.
- [ ] Foto real da loja, sem elemento criado/apagado/trocado; identidade
      vermelha (hex em `src/lib/storefront-theme.ts` e `docs/decisoes.md`),
      sem degradê roxo/rosa; verde só no ícone do WhatsApp, compra vermelha;
      Poppins na vitrine.
- [ ] Alt/acessibilidade preservados (nome acessível, foco, contraste AA).
- [ ] Estado vazio, carregando e erro não quebram o cartão/página.
- [ ] Balão sem associação com criança, também em foto/banner.

## 2. Dados / Firestore

- [ ] Regra não afrouxa: nada de leitura/escrita pública nova sem decisão.
- [ ] Migração idempotente e repetível; ordem de gravação não deixa
      referência quebrada no meio.
- [ ] Pedido/cliente: nenhum dado pessoal novo em log, Sentry, Analytics
      ou URL; ID de pedido fora de telemetria.
- [ ] Sem prometer estoque/preço sem dado; ausência de dado degrada honesto.
- [ ] Teste cobre o caminho de erro, não só o feliz.

## 3. Workflow / permissão / secret

- [ ] Arquivo restrito (workflow/secret/permissão; diferente de "alto
      risco" da lista do pr-gate, que é merge manual do agente com veredito)
      só mergeia com autorização do dono no head exato;
      silêncio nunca aprova.
- [ ] Permissão mínima: escopo novo é o menor possível, só neste repo,
      sem produção/master.
- [ ] Gatilho não dispara por autor não confiável (fork, comentário de
      terceiro) nem vaza secret em log/artefato.
- [ ] Falha fecha fechado (fail-closed), nunca libera por erro/timeout.
- [ ] Nenhum bypass de ruleset/gate, nem temporário sem registro.

## 4. Preço / à vista

- [ ] Preço à vista é decisão da dona, caso a caso: sem hardcode de
      produto, fita, medida ou percentual no código.
- [ ] Valor inválido/ausente/não-menor volta ao preço normal; variante com
      preço próprio não herda desconto.
- [ ] Vitrine, carrinho, checkout e JSON-LD contam a mesma história;
      condição definida pela dona no cadastro (ex.: dinheiro/Pix),
      explícita e não fixa no código ao lado do preço.
- [ ] Nenhum valor real cadastrado sem decisão da dona registrada em issue/comentário.

## 5. Texto editorial da Mix

- [ ] Identidade vermelha e logo oficial (laço de cetim, sem toldo);
      Serviços Digitais Mix (roxo/lilás) não se mistura com a loja.
- [ ] Nunca "tudo em promoção"; sem urgência inventada (ex.: "só hoje" em
      campanha de vários dias).
- [ ] Balão sem associação com criança.
- [ ] Só foto real da loja; promessa que a loja não cumpre não entra.
- [ ] pt-BR, nome/handle oficial, WhatsApp real com DDI 55.

## Modelo de veredito

```text
Rubrica: visual + texto editorial (#675)
Revisor-chefe: <quem revisou, nem o Russell nem o implementador>
Implementador (campo Agente): <quem implementou>
Head: <SHA completo>
Conferido: <capturas 360/desktop, diff, CI, testes citados>
Achados: importantes/menores/descartados com motivo
Importantes abertos: 0 | <lista>
Rodadas: <n>/3 | extra: <motivo registrado no PR; uso relido>
Aceite por item: <n>/<total> com evidência | faltantes: <lista>
Integração com dev: em dia | dev avançou → integrado no head acima (quando aplicável)
Timeout: <alerta ou reconhecimento atrasado com estado retomável> (quando aplicável)
Veredito: 0 bloqueantes | bloqueantes: <lista numerada>
```

As linhas `Rodadas` e `Aceite por item` são obrigatórias a partir do #699. As linhas `Integração com dev` e `Timeout` só entram quando se aplicam e podem ser omitidas quando não. As demais linhas não mudam: um veredito no modelo anterior continua legível, e `Veredito` segue sendo a última linha. Critérios em "Critério de severidade e aceite da issue (#699)" e no manual, seção 8, "Qualidade da frente".
