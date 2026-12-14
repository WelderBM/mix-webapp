# Quórum seletivo em dev (#693)

Mudanças de regra ou arquitetura exigem revisão independente no mesmo commit. Uma operação simples dispensa apenas a votação.

| Criticidade | Exemplos e sinais | Quórum |
| --- | --- | --- |
| Operacional | `src/`, `docs/decisoes.md`, conteúdo sem sinal crítico | Dispensado |
| Regra ou arquitetura | `.github/workflows/**`, `scripts/mami/**`, `docs/fluxo/**`, `AGENTS.md` ou `CLAUDE.md` na raiz | 2 de 3 |
| Regra ou arquitetura | Rótulo regra ou arquitetura, tipo regra, arquitetura ou regra-arquitetura | 2 de 3 |

Um único sinal crítico prevalece. Dados malformados ou lista vazia sem rótulo nem tipo exigem quórum.

## Procedimento

1. Mantenha o PR em draft até o veredito e o CI verde. Congele o SHA completo do head. Novo push invalida votos e veredito. Reclassifique o PR e reinicie a avaliação no novo head.
2. Para regra ou arquitetura, registre `janelaInicio` em UTC e abra dez minutos de votação. Registre por voto `agente`, `fornecedor`, `head` exato, instante `em` e `veredito` (`aprova` ou `bloqueia`). Informe `agora` explicitamente. As duas bordas contam. Ignore votos futuros, fora da janela, de outro head ou do implementador.
3. Exija duas aprovações de agentes e fornecedores distintos. Um veto válido bloqueia mesmo com duas aprovações. Exija um único chefe de outro fornecedor que o do implementador, diferente do implementador e de Russell. O chefe confirma zero bloqueantes e zero importantes no head congelado. Seu voto só conta se registrado. Se faltar aprovação ao expirar o prazo, abra nova janela.
4. Antes do merge, confira novamente o head e as evidências. Integre **um PR atômico por vez em dev**, com CI verde, zero bloqueantes, zero importantes e quórum aprovado ou dispensado. Informe `mergeEmAndamento` como `null` para fila livre ou como número do PR em curso. Outro PR deve aguardar. Estado da fila ausente bloqueia.

O quórum não dispensa o gate do chefe (#681) nem a lista de parada (#674). Silêncio ou timeout nunca autoriza item de parada. Somente Welder pode autorizar produção, master ou escopo restrito.

## Integração e aceite

`scripts/mami/quorum.mjs` contém regras puras. Não adquire trava, executa merge automático (#510) nem substitui o gate (#681). A integração no workflow segue pendente em tarefa restrita com autorização de Welder para o head exato.

Execute `npx vitest run scripts/mami/quorum.test.mjs` na raiz do projeto.

| Checklist de aceite #693 | Evidência em quorum.test.mjs e neste guia |
| --- | --- |
| ✓ Operacional dispensado e mudanças críticas identificadas | Grupo “Criticidade” e tabela de sinais |
| ✓ 2/3 em dez minutos, chefe independente e novo push invalidando evidências | Grupo “Quórum no head congelado” e passos 1 a 3 |
| ✓ Decisão de merge serializado com CI verde e contagens 0/0 | Grupo “Merge serializado em dev” e passo 4 |
| ☐ Aplicação no workflow | Integração restrita pendente |
