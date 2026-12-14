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
Veredito: 0 bloqueantes | bloqueantes: <lista numerada>
```
