import { zlibSync } from "fflate";

export const labels = ["CODIGO:", "REFERENCIA:", "DESCRICAO DO PRODUTO:", "MARCA:", "ESTOQUE:", "CUSTO UNIT:", "CUSTO TOTAL:"];
export function line(y: number, values: string[]) {
  const xs = y === 715 ? [28, 61.88, 146.59, 341.42, 434.59, 476.95, 532.01]
    : [28, 61.88, 146.59, 341.42, 426.12, 485.42, 544.71];
  return values.map((v, i) => v && "BT\r\n" + xs[i] + " " + y + " Td\r\n(" + v + ") Tj\r\nET\r\n").join("");
}

export function pdf(...pages: string[]) {
  const parts = [Buffer.from("%PDF-1.4\r\n")];
  for (const page of pages) {
    const bytes = zlibSync(Buffer.from(page, "latin1"));
    parts.push(Buffer.from("<< /Length " + bytes.length + " /Filter [/FlateDecode] >>\r\nstream\r\n"),
      Buffer.from(bytes), Buffer.from("\r\nendstream\r\n"));
  }
  return Buffer.concat(parts);
}
