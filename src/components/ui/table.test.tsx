// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { render, within } from "@testing-library/react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";

describe("Table", () => {
  it("mantém a tabela dentro de uma região rolável rotulada e focável", () => {
    const { getByRole } = render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Produto</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Fita</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    );

    const region = getByRole("region", { name: "Tabela com rolagem horizontal" });
    expect(region.tabIndex).toBe(0);

    const table = within(region).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Produto" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Fita" })).toBeInTheDocument();
  });
});
