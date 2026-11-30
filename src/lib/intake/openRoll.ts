import { extractRollMeters } from "./publish";

// "Provável rolo aberto" (#436, regra do dono de 29/11): fita vendida por
// metro cujo estoque no Noturno não é múltiplo do rolo (50, 100, 150…)
// provavelmente tem um rolo aberto. É sugestão, não verdade: o balcão às
// vezes vende pela fita genérica de R$ 1, e aí a sobra não aparece.
//
// Com o tamanho do rolo no nome: estoque 22,47 em rolo de 10 m → 2 fechados
// e ~2,47 m abertos. Sem o tamanho: só dá para dizer que há um aberto
// (estoque quebrado), sem os metros. Estoque inteiro menor que um rolo é
// contagem de rolos (como a fita plástica é cadastrada) e não alerta.

export interface OpenRollEstimate {
  closedRolls: number | null; // null = tamanho do rolo desconhecido
  openMeters: number | null;
}

const EPS = 0.01;
const PLASTIC = /\b(MAXI|MASTER|PLASTICA|LINE)\b/;

export function openRollEstimate(name: string, stock: number): OpenRollEstimate | null {
  if (!(stock > 0)) return null;
  const roll = extractRollMeters(name);
  const fractional = Math.abs(stock - Math.round(stock)) > EPS;
  // Fita plástica de laço é cadastrada em ROLOS: 2,5 = 2 fechados e meio rolo.
  // Sem acento, como o resto da fila ("PLÁSTICA" também casa; revisão do #471).
  const plain = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (roll && roll > 0 && PLASTIC.test(plain)) {
    if (!fractional) return null;
    const closed = Math.floor(stock + EPS);
    return { closedRolls: closed, openMeters: Math.round((stock - closed) * roll * 100) / 100 };
  }
  // Inteiro menor que um rolo é contagem de ROLOS (fita plástica: "3" = 3
  // rolos), não de metros: não alerta.
  if (roll && roll > 0 && !fractional && stock < roll) return null;
  if (roll && roll > 0) {
    const closed = Math.floor(stock / roll + EPS);
    const open = Math.round((stock - closed * roll) * 100) / 100;
    return open > EPS ? { closedRolls: closed, openMeters: open } : null;
  }
  return fractional ? { closedRolls: null, openMeters: null } : null;
}

export function openRollLabel(e: OpenRollEstimate): string {
  if (e.openMeters == null) return "Provável rolo aberto";
  const m = String(e.openMeters).replace(".", ",");
  return `Provável rolo aberto (~${m} m)`;
}
