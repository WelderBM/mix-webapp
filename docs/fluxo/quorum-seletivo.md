# Quórum seletivo em dev (#693)

Mudanças de regra ou arquitetura exigem revisão independente no mesmo commit. Uma operação simples dispensa apenas a votação.

| Criticidade | Exemplos e sinais | Quórum |
| --- | --- | --- |
| Operacional | `src/`, `docs/decisoes.md`, conteúdo sem sinal crítico | Dispensado |
| Regra ou arquitetura | `.github/workflows/**`, `scripts/mami/**`, `docs/fluxo/**`, `AGENTS.md` ou `CLAUDE.md` na raiz | 2 de 3 |
| Regra ou arquitetura | Rótulo regra ou arquitetura, tipo regra, arquitetura ou regra-arquitetura | 2 de 3 |

Um único sinal crítico prevalece. A dispensa exige pelo menos um arquivo válido, mesmo com tipo ou rótulo operacional. Dados malformados exigem quórum.

A comparação ignora maiúsculas e minúsculas e inclui o próprio diretório crítico. Assim, `scripts/mami` exige quórum e `scripts/mamita/x` é operacional. Após converter barras invertidas e remover prefixos `./`, caminhos vazios, com barra inicial, final ou dupla, ou com segmentos `.` ou `..`, são inválidos e exigem quórum.

## Procedimento

1. Mantenha o PR em draft até o veredito e o CI verde. Congele o SHA completo do head. Novo push invalida votos e veredito. Reclassifique o PR e reinicie a avaliação no novo head.
2. Para regra ou arquitetura, registre `janelaInicio` em UTC e abra dez minutos de votação. Registre por voto `agente`, `fornecedor`, `head` exato, instante `em` e `veredito` (`aprova` ou `bloqueia`). Informe `agora` explicitamente. As duas bordas contam. Só considere votos identificados no head exato, dentro da janela e até `agora`. Descarte aprovações do implementador e de qualquer agente do fornecedor dele. Um veto válido de qualquer agente, inclusive desses dois grupos, bloqueia mesmo com duas aprovações. Normalize caixa, acentos e espaços externos antes de comparar identidades e vereditos. Veredito desconhecido em voto elegível bloqueia.
3. Exija duas aprovações de agentes e fornecedores distintos. No mesmo head, cada agente deve declarar um único fornecedor entre implementador, chefe e votos. Divergências bloqueiam. O chefe deve ser de outro fornecedor e não pode ser o implementador nem Russell, inclusive quando o nome aparece como palavra em um identificador como `@russell` ou `russell_bot`. Registre agente, fornecedor, head, zero bloqueantes, zero importantes e o instante obrigatório `chefe.em` na mesma janela, até `agora`. Se informado, `chefe.veredito` deve ser `aprova`. O voto do chefe só conta se registrado separadamente. Se faltar aprovação ao expirar o prazo, abra nova janela.
4. Antes do merge, passe o `head` atual a `avaliarMerge`. O resultado de `avaliarQuorum` traz o SHA completo em minúsculas ou `null`. Exija `aprovado: true` e `motivos: []`. No estado `aprovado`, o SHA deve coincidir com o atual e `votosValidos` deve corresponder a dois ou três fornecedores válidos e distintos. No estado `dispensado`, `head` malformado (não nulo) em `avaliarQuorum` ou `avaliarMerge` bloqueia, assim como `quorum.head` malformado; quando ambos estiverem presentes, devem coincidir. Divergência bloqueia.
5. Integre **um PR atômico por vez em dev**, com CI verde, zero bloqueantes, zero importantes e quórum aprovado ou dispensado. Informe `mergeEmAndamento` como `null` para fila livre ou como número do PR em curso. Outro PR deve aguardar. Estado da fila ausente bloqueia.

O CI libera com `verde` ou `success`. Apenas `pending`, `pendente`, `in_progress`, `queued` e `amarelo` deixam o CI pendente. Após normalização, qualquer outro valor, inclusive ausente ou inválido, bloqueia.

O quórum não dispensa o gate do chefe (#681) nem a lista de parada (#674). Silêncio ou timeout nunca autoriza item de parada. Somente Welder pode autorizar produção, master ou escopo restrito.

## Integração e aceite

`scripts/mami/quorum.mjs` contém regras puras. Não adquire trava, executa merge automático (#510) nem substitui o gate (#681). A integração no workflow segue pendente em tarefa restrita com autorização de Welder para o head exato.

Execute `npx vitest run scripts/mami/quorum.test.mjs` na raiz do projeto.

| Checklist de aceite #693 | Evidência em quorum.test.mjs e neste guia |
| --- | --- |
| ✓ Operacional dispensado e mudanças críticas identificadas | Grupo “Criticidade” e tabela de sinais |
| ✓ 2/3 em dez minutos, chefe independente e novo push invalidando evidências | Grupo “Quórum no head congelado” e passos 1 a 3 |
| ✓ Decisão de merge serializado com CI verde e contagens 0/0 | Grupo “Merge serializado em dev” e passos 4 e 5 |
| ☐ Aplicação no workflow | Integração restrita pendente |
