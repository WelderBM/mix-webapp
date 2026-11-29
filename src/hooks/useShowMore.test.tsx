// @vitest-environment happy-dom
import { describe, expect, it, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useShowMore } from "./useShowMore";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";

afterEach(cleanup);

function List({ n, page, pinned }: { n: number; page: number; pinned?: number }) {
  const items = Array.from({ length: n }, (_, i) => i);
  const p = useShowMore(items, page, "k", { pinned: pinned != null ? (x) => x === pinned : undefined });
  return (
    <>
      <ul>
        {p.visible.map((x, i) => (
          <li key={x} ref={p.itemRef(i)}>
            <button type="button">item {x}</button>
          </li>
        ))}
      </ul>
      <ShowMoreButton remaining={p.remaining} pageSize={page} onClick={p.showMore} shown={p.shown} total={p.total} />
    </>
  );
}

describe("useShowMore + ShowMoreButton (#451)", () => {
  it("mostra a página, cresce e leva o foco ao primeiro item novo", () => {
    render(<List n={30} page={12} />);
    expect(screen.getAllByRole("button", { name: /^item/ })).toHaveLength(12);
    expect(screen.getByText("Mostrando 12 de 30")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mostrar mais 12/ }));
    expect(screen.getAllByRole("button", { name: /^item/ })).toHaveLength(24);
    expect(document.activeElement?.textContent).toBe("item 12");
    expect(screen.getByText("Mostrando 24 de 30")).toBeTruthy();
  });

  it("o item escolhido aparece mesmo além do corte", () => {
    render(<List n={30} page={12} pinned={25} />);
    const names = screen.getAllByRole("button", { name: /^item/ }).map((b) => b.textContent);
    expect(names).toHaveLength(13);
    expect(names.at(-1)).toBe("item 25");
    expect(screen.getByRole("button", { name: /faltam 17/ })).toBeTruthy();
  });

  it("acabou a lista: some o botão, fica o aviso", () => {
    render(<List n={5} page={12} />);
    expect(screen.queryByRole("button", { name: /Mostrar mais/ })).toBeNull();
    expect(screen.getByText("Mostrando 5 de 5")).toBeTruthy();
  });
});
