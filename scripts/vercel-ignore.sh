#!/usr/bin/env bash
# "Ignored Build Step" da Vercel (#457): pula o build quando o push só mexe
# em documentação. Saída 0 = pula; saída 1 = builda.
#
# Na dúvida, builda: sem commit anterior conhecido (primeiro deploy da
# branch, clone raso sem o commit) ou com qualquer arquivo fora da lista.
set -u

prev="${VERCEL_GIT_PREVIOUS_SHA:-}"
if [ -z "$prev" ] || ! git cat-file -e "${prev}^{commit}" 2>/dev/null; then
  echo "Sem commit anterior conhecido: builda."
  exit 1
fi

# --no-renames: um arquivo movido de src/ para docs/ conta como saída de src/.
changed="$(git diff --name-only --no-renames "$prev" HEAD)" || exit 1
if [ -z "$changed" ]; then
  echo "Nada mudou desde o último deploy: builda (redeploy pedido)."
  exit 1
fi

# Só documentação: docs/, .claude/, .agents/ ou qualquer .md.
if printf '%s\n' "$changed" | grep -qvE '^(docs/|\.claude/|\.agents/)|\.md$'; then
  echo "Há mudança fora da documentação: builda."
  exit 1
fi

echo "Só documentação mudou: pula o build."
exit 0
