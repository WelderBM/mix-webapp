# Mix Novidades — mix-webapp (Manual de Suporte a Agentes de IA)

> **Instrução Universal para Agentes:** Este repositório utiliza o padrão universal `AGENTS.md` para orientação de IAs (Claude Code, Gemini, Codex, Grok, Kimi, Cursor, etc.). 
> **Se você é uma sessão nova (ou rodando em outra máquina), leia este arquivo inteiro antes de fazer qualquer modificação.** Múltiplas sessões — às vezes em computadores diferentes — trabalham nesse repo em paralelo. Execute `git branch -a` e `git log --all --oneline -20` antes de assumir que a árvore está "limpa".

---

## 1. Visão Geral da Aplicação
Loja de presentes/festas (Boa Vista - RR) com pedido digital-first: cliente monta o carrinho no site, o checkout grava em `orders` no Firestore e monta uma mensagem de WhatsApp pré-preenchida (`wa.me`) pro handoff final. `OrdersTab.tsx` (admin) recebe o pedido em tempo real; `/meu-pedido` deixa o cliente acompanhar o status sem login.

---

## 2. Stack Tecnológica
- **Framework & Runtime**: Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Backend & BaaS**: Firebase (Firestore client SDK, Auth com Google Sign-In, Storage)
- **Estado & UI**: Zustand, shadcn/ui, Tailwind CSS v4
- **Testes & Qualidade**: Vitest, TypeScript CLI (`tsc`)

---

## 3. Fluxo de Git & Trabalho Multi-Sessão (Regra Obrigatória)
- **`dev` é a branch principal**, não `master`. Toda branch de trabalho nasce de `dev` (`git checkout dev && git pull`), e todo PR volta pra `dev`.
- `master` é a branch de release/produção (atualizada por promoção `dev` → `master`).
- **Validação Local Obrigatória**: `.env` local aponta pro projeto Firebase de **staging** (`mix-webapp-staging`), nunca pro de produção. Testes locais não podem sujar dados reais de clientes.
- **Detecção de Concorrência & Worktree**: Antes de iniciar uma fatia, rodar `git branch --show-current` + `git status`. Se o diretório já estiver ocupado por outra sessão: PARAR, avisar, e propor worktree (`node scripts/wt-new.mjs <branch>`). Limpeza via `scripts/wt-clean.mjs`.
- **Promoção**: a tag anotada `promo-AAAA-MM-DD` (data de Boa Vista) é criada sozinha pelo workflow `promo-tag.yml` quando o PR `dev` → `master` é mergeado, no commit de `dev` que foi para o ar. Tags que faltarem: rodar o workflow à mão (Actions → "Tag da promoção") ou `scripts/promo-tags.sh`.

---

## 4. Catálogo de Skills & Roteador por Eventos
As skills do repositório estão centralizadas no ambiente global (`~/.agents/skills/` / `~/.claude/skills/`) e espelhadas localmente em `.agents/skills/` (com link simbólico para `.claude/skills/`). As IAs resolvem skills priorizando a instalação global e mantendo a versão local do projeto para portabilidade. Os eventos a seguir exigem o carregamento da skill correspondente:

| Evento Ocorrido | Skill a Carregar |
| :--- | :--- |
| `npm audit` ou aviso de vulnerabilidade pós-install | `auditoria-de-dependencias` (nunca rodar `npm audit fix` inline) |
| Antes de criar qualquer issue (`gh issue create`) | `triagem-de-issues` |
| Antes de abrir ou aprovar qualquer PR | `auditoria-de-pr` |
| Após merge de dependências/config/infra ou pré-promoção | `smoke-de-runtime` |
| Check da Vercel vermelho / falha de deploy | `deploy-vercel` |
| Início de sessão de planejamento ou backlog extenso | `varredura-de-saude` |
| Alteração em rendering, imagens, cache ou bundle | `next-performance-guide` |
| Despachar várias issues em paralelo como agent master | `orquestracao-multi-branch` |
| Auditar PRs fechados contra o estado atual do código | `engenharia-reversa-pr` |

---

## 5. Ritual de Entrega & Qualidade de Código
- **Fatiamento**: Mudanças devem ser divididas em PRs pequenos e revisáveis.
- **Descrição do PR**: siga as seções de `.github/pull_request_template.md` (Critério concluído, Pendências, Fora de escopo). O `gh pr create --body` não usa o modelo; copie as seções para o corpo. `Closes #N` só quando a issue fica 100% resolvida; senão, `Refs #N` e o que falta em Pendências.
- **Checklist Pré-Commit (Obrigatório)**:
  1. `npx tsc --noEmit` (deve passar 100% limpo)
  2. `npx vitest run` (suíte inteira passando)
  3. `npx next build` (obrigatório em mudanças estruturais)
- **Guards Explícitos em Campos Opcionais**: Nenhum fallback (`a || b`) ou comparação de igualdade envolvendo campos opcionais (`?:`) pode ficar sem guard explícito (`!= null`, checks de tipo). Previne bugs reais como `0` sendo substituído incorretamente ou `undefined === undefined` colapsando itens.

---

## 6. Ambientes & Documentação Viva
- **Produção**: Firebase `mix-webapp` | Domain: `www.mixnovidades.com`
- **Staging**: Firebase `mix-webapp-staging` (usado em preview Vercel e `.env` local)
- **Deploys da Vercel (#457)**: só `master`, `dev` e `preview/**` buildam; branch de PR não gera preview, e push só de docs não builda. A validação de PR é o CI do GitHub; preview sob demanda com `git push origin HEAD:preview/<nome>`. Detalhes na skill `deploy-vercel`.
- **Manual do agente**: `docs/fluxo/manual-do-agente.md` — como trabalhar neste repositório (negócio, princípios do dono, fluxo de PR e merge, revisão, Vercel, Firestore e migrações, armadilhas, loop autônomo). Leitura recomendada para qualquer agente novo (Claude Code, Codex); trechos com 🅲 são só do Claude Code.
- **Matriz de competências de IA**: [docs/fluxo/matriz-de-competencias-ia.md](docs/fluxo/matriz-de-competencias-ia.md) — inventário de capacidades verificadas dos ambientes, critérios de encaminhamento e alinhamento com o uso econômico (#563, #506).
- **Documentação de Lições**: `docs/claude-lessons.md` — Registro obrigatório de qualquer gotcha, bug sutil ou decisão de arquitetura descoberta durante a sessão.
- **Continuidade entre conversas (regra do dono, 23/10/2026)** — nada minimamente importante pode ficar só no chat:
  - **Ao começar (abertura em dois níveis, decisão do dono de 02/12/2026, #564):**
    - **Primeira sessão de um ambiente** no projeto: este `AGENTS.md`, o `docs/decisoes.md` e o índice de `docs/fluxo/manual-do-agente.md`; capítulos e skills pertinentes ao papel, sob demanda.
    - **Retomada de tarefa**: este `AGENTS.md`, o `docs/decisoes.md` e a **issue alvo com a última passagem registrada nela** (formato no §7, item 7). Manual, `docs/claude-lessons.md`, `docs/sessoes/` e skills só quando a tarefa pedir.
    - Não perguntar de novo o que já está decidido, nem contrariar sem dizer. Se o `docs/decisoes.md` passar de ~25 KB, propor ao dono mover as linhas riscadas para um histórico.
  - **Decisão do dono**, em qualquer conversa ou agente (chat do app, Claude Code, ChatGPT/Codex, Gemini/Antigravity): vai para a issue **e** ganha uma linha no `docs/decisoes.md` (data, origem, issue, o que substitui). Decisão que mudou: a antiga fica riscada, nunca apagada.
  - **Na hora em que aparece**: achado de revisão que não vou corrigir agora, bug visto de passagem ou promessa ("corrijo depois") vira **issue** (passando pela triagem); pergunta ao dono sem resposta fica listada até ser respondida.
  - **Ao parar uma tarefa**: passagem curta **na própria issue** (§7, item 7). `docs/sessoes/AAAA-MM-DD-<assunto>.md` fica para fim de bloco ou loop, só como resumo com links; onde guardar cada tipo de informação está em `docs/fluxo/guia-varias-conversas.md` §8.
- **Prioridade (regra do dono, 23/10/2026)**: a próxima issue sai de `node scripts/prioridade.mjs` (fila autônoma, etiqueta `autonomo`); decisões ficam na fila do dono (`precisa-de-voce`, com índice no canal #514). O GitHub é a fonte única dessa fila: sem arquivo ou fila paralela (decisão do dono, 02/12/2026). Toda issue nova nasce com os 6 eixos (`o:`, `s:`, `a:`, `e:`, `destrava`, `risco`) e uma `frente:`. Regra completa em `docs/fluxo/prioridade.md`.

## 7. Trabalho em paralelo entre agentes (regra do dono, 30/11/2026, #483)
Claude (chat do app e Claude Code), ChatGPT (chat e Codex) e Gemini (Antigravity) trabalham ao mesmo tempo, com o mesmo peso, em coisas diferentes. Cada um opina no trabalho do outro pela revisão do PR.
1. **Reserva antes de começar.** Comentário na issue com o termo abaixo **e** a etiqueta neutra `reservada`. Início e Previsão sempre com data e hora (Boa Vista):
   ```
   Reserva
   Agente: <família + sessão/modelo, ex.: Claude Code, Codex, agy Gemini>
   Revisor-chefe: <agente> (não Russell nem implementador, #675)
   Início: DD/MM/AAAA HH:MM
   Escopo: arquivos ou telas que vou alterar
   Previsão: DD/MM/AAAA HH:MM
   ```
2. **Respeito.** Issue `reservada` não se toca. Antes de reservar, conferir se o Escopo de alguma reserva aberta cruza com os arquivos da nova issue; se cruzar, sequenciar (`depende de #N`).
3. **Liberação.** A reserva acaba quando o PR que fecha a issue entra no `dev` (tirar a etiqueta) ou com um comentário `Liberação` + `Agente:` + `Data e hora:` + `Motivo: concluída | pausada | desistida | expirada` e uma linha de explicação.
4. **Validade.** Reserva sem commit nem comentário por 48 h cai; qualquer agente libera com o motivo `expirada`.
5. **Autoria discreta.** Branch sem nome de agente (`feat/…`, `fix/…`, `docs/…`). A autoria vai no campo `Agente:` do PR e no rodapé do commit (`Co-Authored-By`).
6. `node scripts/prioridade.mjs` já pula issue `reservada`.
7. **Passagem na issue.** Ao parar (liberação, pausa ou fim de sessão), comentário curto na issue, para qualquer agente retomar só com o link dela:
   ```
   Estado atual: 1 linha + link do PR ou commit
   Próximo passo: … | Bloqueio: … (destrava com: …)
   Evidência / o que falta verificar: ex.: tsc e vitest ok; falta preview
   ```
   Decisão nova do dono citada na passagem também vai para o `docs/decisoes.md`.

### Modos de atuação e uso econômico (#506, #563, #564)
- **Três modos:**
  - **Conversacional:** discussão, planejamento e decisões, preferencialmente em chats convencionais.
  - **Consultivo:** análise contextualizada no repositório, com leitura seletiva e sem execução desnecessária de comandos, testes ou builds.
  - **Executor:** implementação, testes e validação técnica.
- **Princípios de escolha e economia:**
  - Usar esforço de raciocínio proporcional à complexidade e ao risco da tarefa, escalando apenas quando necessário.
  - Escolher ambiente por competências, ferramentas, permissões, disponibilidade e orçamento de uso; encaminhar para outro agente apto quando houver limitação de recursos, sem transferir reserva ativa sem liberação formal.
  - Evitar análises redundantes, exploração desnecessária do repositório e dependência excessiva de uma única família de IA.
  - Preservar integralmente qualidade, segurança e verificações obrigatórias (staging, testes, CI e revisão).
  - Princípios permanentes ficam aqui e no documento de roteamento ([docs/fluxo/matriz-de-competencias-ia.md](docs/fluxo/matriz-de-competencias-ia.md)); restrições temporárias de disponibilidade ou orçamento vão apenas no canal #514.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
