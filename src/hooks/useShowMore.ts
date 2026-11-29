import { useEffect, useRef, useState } from "react";

// Lista longa no celular (#345, padrão do #451): mostra `pageSize` itens e um
// botão "Mostrar mais". Quando `resetKey` muda (outro filtro, outra busca),
// volta para a primeira página.
//
// #451:
// - `pinned`: o item escolhido aparece mesmo além do corte (variação vinda
//   por link, fita marcada em `?fita=`), no fim da página visível.
// - Depois de "Mostrar mais", o foco vai para o primeiro item novo: quem usa
//   teclado ou leitor de tela continua de onde a lista cresceu. Para isso,
//   cada item da lista recebe `ref={page.itemRef(i)}`.

// Tamanhos padrão de página do site (#451).
export const PAGE_PRODUCTS = 12; // grade de ProductCard
export const PAGE_SWATCHES = 18; // grade de amostras (fita, cor de balão)
export const PAGE_OPTIONS = 12; // chips/cartões de escolha

const FOCUSABLE = 'a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])';

export function useShowMore<T>(
  items: T[],
  pageSize: number,
  resetKey: unknown,
  opts?: { pinned?: (item: T) => boolean }
) {
  const [state, setState] = useState({ key: resetKey, shown: pageSize });
  let shown = state.shown;
  if (!Object.is(state.key, resetKey)) {
    shown = pageSize;
    setState({ key: resetKey, shown });
  }

  const head = items.slice(0, shown);
  const pinned = opts?.pinned ? items.slice(shown).filter(opts.pinned) : [];
  const visible = pinned.length ? [...head, ...pinned] : head;

  const refs = useRef<(HTMLElement | null)[]>([]);
  const focusFrom = useRef<number | null>(null);
  useEffect(() => {
    const i = focusFrom.current;
    if (i == null) return;
    focusFrom.current = null;
    const el = refs.current[i];
    if (!el) return;
    const target = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE);
    (target ?? el).focus?.();
  }, [shown]);

  return {
    visible,
    remaining: Math.max(0, items.length - visible.length),
    shown: visible.length,
    total: items.length,
    showMore: () => {
      // Primeiro item novo = o que vem logo depois do corte atual (os fixados
      // saem do fim e voltam à posição normal na lista).
      focusFrom.current = head.length;
      setState((s) => ({ ...s, shown: s.shown + pageSize }));
    },
    itemRef: (i: number) => (el: HTMLElement | null) => {
      refs.current[i] = el;
    },
  };
}
