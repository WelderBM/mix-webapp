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

- **Cadência documental como teto (fonte única)**: a periodicidade operacional máxima é definida exclusivamente pelo campo `Cadência de reconciliação (horas)` no cabeçalho deste documento (faixa válida de 1 a 168 horas; valor atual configurado no cabeçalho acima). A cadência efetiva é `min(snapshot.cadenciaHoras, cadência documental)` quando o snapshot informa `cadenciaHoras`, ou a própria cadência documental quando o snapshot a omite — um snapshot pode ser mais restritivo que o documento, nunca mais permissivo. A CLI `reconciliar` **sempre** lê `docs/fluxo/padrao-operacional.md` (ou o caminho informado em `--padrao <caminho>`); se o documento estiver ilegível ou sem cadência válida, a execução falha com exit 1, sem fallback silencioso (o fallback constante só existe em chamadas à função pura sem markdown fornecido).
- **Mecanismo operacional sem workflow (gatilho + estado local)**: enquanto a automação por workflow depender de autorização de Welder, o gatilho é operacional — rodar a reconciliação obrigatoriamente no início de cada ciclo e verificar `devida` a cada despacho/ciclo. A CLI aceita `--estado <caminho>` apontando para um arquivo JSON local (`{"ultimaReconciliacaoEm": "<ISO-8601>"}`), lido antes da reconciliação (quando o snapshot não informa `ultimaReconciliacaoEm`). Semântica de `ultimaReconciliacaoEm`: registra a **última reconciliação bem-sucedida**. Executar a reconciliação cura a própria `reconciliacao-atrasada` (na primeira execução sem estado prévio, em atraso comum ou em registro anterior inválido/futuro); as pendências bloqueantes que impedem a gravação do `--estado` e o exit `0` são as divergências de severidade `erro` restantes **exceto** `reconciliacao-atrasada`. Assim, o estado grava e a CLI retorna exit `0` quando só resta `reconciliacao-atrasada` ou nenhuma divergência erro (`pendencias.length === 0`, `okDepois: true`); havendo qualquer outra pendência erro (como `fila-merge-head-divergente`), o estado **não** avança e a CLI retorna exit `1`.
- **Fuso operacional e instantes**: vencimentos de `Reavaliação` e de `prazo` dos próximos passos são comparados na data corrente de `America/Boa_Vista` (UTC-4 fixo, sem horário de verão), derivada de `agora` em UTC-4. Instantes em snapshots (`agora`, `ultimaReconciliacaoEm`) exigem data, hora e offset explícito (`Z` ou `±HH:MM`); datas sem horário (`AAAA-MM-DD`) e timestamps sem offset são rejeitados como inválidos.
- **Limites e anomalias de cadência**: no limite exato (`agora === ultimaReconciliacaoEm + cadência`), `devida` passa a `true` sem erro bloqueante; `reconciliacao-atrasada` (erro) só é emitida quando há atraso estrito (`agora > ultimaReconciliacaoEm + cadência`), ausência de registro anterior, timestamp inválido ou registro futuro impossível (`ultimaReconciliacaoEm > agora`).
- **O que compara e completude do snapshot (`completo`)**: cruza o estado das filas operacionais (`filas.issues` e `filas.merges`) com o estado real das issues, dos PRs e dos `headSha` publicados no repositório (snapshots com `number` duplicado em `issues` ou `prs` são rejeitados antes de qualquer correção). Quem coleta o snapshot deve declarar explicitamente `"completo": true` apenas quando a listagem estiver completa (paginação esgotada): sem `completo: true`, itens ativos na fila ausentes em `issues`/`prs` **não** são removidos automaticamente e viram pendência manual com aviso de completude não comprovada; itens com evidência positiva de fechamento (`closed`/`merged`) continuam removíveis mesmo sem `completo: true`.
- **Relatório verificável, antes/depois e aplicação explícita (`--aplicar`)**: toda execução produz relatório estruturado (markdown + JSON) com timestamp `geradoEm`, cadência efetiva (`cadenciaHoras`, `cadenciaOrigem`, `cadenciaLimiteDocumental`), flag `devida`, status explícitos `okAntes` e `okDepois` (mantendo `ok` igual a `okAntes` por compatibilidade), `correcoesAplicadas`, resumo quantitativo, `corrigidas` (cada item com `aplicada: boolean`), `filasResultantes` e `pendencias`. O markdown exibe **OK inicial** e **OK final (após correções)** e distingue **divergências detectadas**, **correções propostas (não aplicadas)** (padrão sem `--aplicar`, com `aplicada: false`) vs. **correções aplicadas** (somente quando executada com `--aplicar <caminho-filas.json>` e após gravar `filasResultantes` `{issues, merges}` com sucesso; falha de gravação retorna exit 1 sem declarar correções aplicadas). O código de saída da CLI é `0` se e somente se não restarem pendências bloqueantes (`pendencias.length === 0`, divergências erro restantes exceto `reconciliacao-atrasada`, coerente com `okDepois`).
- **Correções seguras automáticas vs. manuais**:
  - *Automáticas seguras* (`corrigirFilas` / `reconciliarECorrigir`): remover itens ativos cuja issue ou PR foi positivamente confirmado como fechado (`closed`/`merged`); remover itens inexistentes **somente** quando `snapshot.completo === true`; eliminar duplicatas ativas em `filas.issues` **somente** quando todas as ocorrências ativas compartilharem o mesmo `estado`; em `filas.merges`, eliminar duplicatas ativas **somente** quando todas as ocorrências ativas compartilharem o mesmo `estado` e tiverem `headSha` hex de 40 caracteres válido e idêntico ao `headSha` do PR aberto (estados conflitantes, como `aguardando` × `bloqueada`, ou `headSha` conflitante/inválido preservam todas as ocorrências para triagem manual).
  - *Manuais obrigatórias*: `headSha` ausente/malformado (`fila-merge-head-invalido`, exigindo 40 caracteres hex na fila e no PR aberto) ou divergente (`fila-merge-head-divergente`) **nunca** é ajustado automaticamente porque exige validação/re-revisão no head exato; item ausente em snapshot sem `completo: true` permanece como pendência manual; duplicata ativa com estados conflitantes permanece para triagem manual; issue ou PR aberto cuja única ocorrência na fila está `concluida` gera erro `fila-concluida-reaberta` para triagem de reabertura; issues e PRs abertos sem ocorrência alguma na fila geram aviso (`info`) para triagem; reconciliação atrasada exige execução e registro de novo timestamp.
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
