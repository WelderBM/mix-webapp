# Padrão Operacional da Turma (MAMI)

Objetivo: manter a turma trabalhando continuamente para a Mix avançar sem depender de Welder, controlando cota para nenhum agente cair, chamando Welder só quando a decisão é exclusivamente dele.

Reavaliação: 2026-12-28
Cadência de reconciliação (horas): 6

## Releitura obrigatória no início de ciclo

Antes de abrir ou despachar qualquer fatia nova, quem coordena o ciclo deve cumprir este checklist:

- [ ] Reler integralmente este arquivo (`docs/fluxo/padrao-operacional.md`) antes de despachar trabalho novo.
- [ ] Validar este documento com o script (`node scripts/mami/padrao-operacional.mjs validar`) e confirmar `ok: true`.
- [ ] Se a data de reavaliação estiver vencida ou houver qualquer passo em aberto vencido, parar todo despacho novo e escalar antes de retomar.
- [ ] Registrar a releitura e o resultado da validação no log/issue do ciclo em andamento.

## Padrão

Regras vivas obrigatórias em toda a operação:

- **Issue primeiro**: nenhum código, fila ou PR nasce sem issue aberta descrevendo escopo e critério de aceite.
- **Um implementador por fatia**: cada fatia tem um único implementador dono do início ao fim; sem concorrência no mesmo escopo.
- **Revisão cruzada com chefe único de outro fornecedor**: toda entrega passa por revisão cruzada conduzida por um único revisor-chefe de fornecedor diferente do implementador.
- **Merge em `dev` só com CI verde + 0 bloqueantes no head exato**: qualquer novo commit invalida aprovação anterior e exige nova verificação no SHA exato do head.
- **Produção, `master` e arquivos restritos só Welder**: nenhuma promoção a produção, alteração em `master` ou edição em arquivos restritos (como workflows) ocorre sem autorização explícita de Welder no head exato.
- **Travessão de cota**: monitorar consumo e cadência de despacho para manter margem segura e evitar que qualquer agente caia por exaustão de cota.
- **Silêncio nunca aprova item da lista de parada**: silêncio ou timeout de Welder **NUNCA** aprova item da lista de parada (produção, `master`, arquivo restrito, custo, credencial); sem resposta, o item de parada segue bloqueado e o restante da fila continua.
- **Atualizações por evento**: reportar marcos concretos (abertura, bloqueio, PR pronto, merge, escalonamento) em vez de ruído periódico sem mudança de estado.
- **Quórum seletivo**: mudança de regra/arquitetura (`scripts/mami`, `docs/fluxo`, workflows) exige 2 de 3 fornecedores distintos aprovando no head exato dentro da janela, com chefe de outro fornecedor e 0 bloqueantes/importantes.

## Reconciliação periódica

- **Cadência**: executar obrigatoriamente no início de cada ciclo e, em operação contínua, no máximo a cada 6 horas (configurável entre 1 e 168 horas).
- **O que compara**: cruza o estado das filas operacionais (`filas.issues` e `filas.merges`) com o estado real das issues, dos PRs e dos `headSha` publicados no repositório.
- **Relatório verificável**: toda execução produz relatório estruturado (markdown + JSON) com timestamp `geradoEm`, cadência, flag `devida`, status `ok`, resumo quantitativo e lista de divergências com código, referência e ação corretiva.
- **Correções seguras automáticas vs. manuais**:
  - *Automáticas seguras* (`corrigirFilas`): remover itens ativos cuja issue ou PR foi fechado (`closed`/`merged`) ou deixou de existir, e eliminar duplicatas ativas na mesma fila mantendo apenas a primeira ocorrência.
  - *Manuais obrigatórias*: `headSha` divergente entre fila e PR aberto **nunca** é ajustado automaticamente porque exige re-revisão no head novo; issues e PRs abertos fora da fila exigem triagem explícita; reconciliação atrasada exige execução e registro de novo timestamp.
- **Follow-up nomeado (automação restrita)**: automatizar a cadência por GitHub Actions / workflow envolve arquivo restrito e depende exclusivamente da autorização de Welder no head exato.

## Próximos passos

- [ ] Rodar a primeira reconciliação real e registrar o relatório na issue #694 — dono: Russell — prazo: 2026-12-15
- [ ] Integrar a validação do padrão no início de ciclo do despachante — dono: ✨ agy Gemini — prazo: 2026-12-18
- [ ] Automatizar a cadência por workflow com autorização de Welder no head exato — dono: Welder — prazo: 2026-12-21
- [ ] Reavaliar este padrão e renovar a data de reavaliação — dono: 🧠 Claude Code — prazo: 2026-12-28

## Aceite e evidência

Este padrão é versionado e auditável em conjunto com sua implementação e suíte de testes na frente #694:

- Documento normativo: `docs/fluxo/padrao-operacional.md`
- Validador e reconciliador: `scripts/mami/padrao-operacional.mjs`
- Testes automatizados: `scripts/mami/padrao-operacional.test.mjs`
