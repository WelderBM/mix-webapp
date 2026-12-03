# Mix Novidades — mix-webapp (Claude Code Entrypoint)

> **Nota:** As diretivas completas de suporte a agentes foram centralizadas em **[AGENTS.md](AGENTS.md)** para compartilhamento igualitário entre Claude Code, Gemini, Codex, Grok e Kimi.
> As skills do projeto estão centralizadas em `.agents/skills/` e espelhadas em `.claude/skills/`.

---

## Roteiro Rápido para Claude Code

1. **Leitura Obrigatória**: Leia o arquivo **[AGENTS.md](AGENTS.md)** no início de cada sessão e siga a abertura em dois níveis do §6 (retomada = `AGENTS.md`, `docs/decisoes.md` e a issue alvo com a última passagem).
2. **Lições Aprendidas**: Consulte sob demanda e atualize **[docs/claude-lessons.md](docs/claude-lessons.md)**.
3. **Ritual Pré-Commit**:
   - `npx tsc --noEmit`
   - `npx vitest run`
   - `npx next build` (se houver mudanças estruturais)
4. **Skills**: Todas as 15 skills continuam disponíveis em `.claude/skills/` (apontando via link simbólico/junção para `.agents/skills/`).
