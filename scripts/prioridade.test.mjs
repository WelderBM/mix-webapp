import { describe, it, expect } from "vitest";
import { issuesEmAndamento, ordenar, pontuar } from "./prioridade.mjs";

const issue = (number, labels, title = `issue ${number}`) => ({ number, title, labels });

describe("pontuar", () => {
  it("3·O + 2·S + A + D − E − R", () => {
    expect(pontuar(["o:5", "s:2", "a:3", "e:p"]).pontos).toBe(21);
    expect(pontuar(["o:4", "s:2", "a:2", "e:p", "destrava"]).pontos).toBe(19);
    expect(pontuar(["o:3", "s:2", "a:3", "e:m", "risco"]).pontos).toBe(13);
  });
  it("sem algum eixo: sem pontuação", () => {
    expect(pontuar(["o:5", "s:2", "e:p"])).toBeNull();
  });
  it("sem 'autonomo' vai para a fila do dono", () => {
    expect(pontuar(["o:5", "s:2", "a:3", "e:p"]).dono).toBe(true);
    expect(pontuar(["o:5", "s:2", "a:3", "e:p", "autonomo"]).dono).toBe(false);
  });
});

describe("ordenar (desempate em 6 degraus)", () => {
  const base = ["s:2", "a:2", "autonomo"];
  it("separa as filas e ignora lembrete, vistoria-resumo e épico", () => {
    const r = ordenar([
      issue(1, ["o:5", ...base, "e:p"]),
      issue(2, ["o:5", "s:2", "a:2", "e:p", "precisa-de-voce"]),
      issue(3, ["lembrete"]),
      issue(4, ["epic", "o:5", ...base, "e:p"]),
      issue(5, ["bug"]),
    ]);
    expect(r.autonoma.map((i) => i.number)).toEqual([1]);
    expect(r.dono.map((i) => i.number)).toEqual([2]);
    expect(r.semPontos.map((i) => i.number)).toEqual([5]);
  });

  it("empate de pontos: destrava → não conflita com PR aberto → frente atual → esforço → número", () => {
    const r = ordenar(
      [
        issue(10, ["o:3", ...base, "e:p", "frente:fitas"]),
        issue(11, ["o:3", ...base, "e:p", "frente:montador"]),
        issue(12, ["o:3", ...base, "e:p", "frente:home"]),
        issue(13, ["o:3", ...base, "e:p", "frente:fitas"]), // tem PR aberto
        issue(9, ["o:3", ...base, "e:p", "frente:home"]),
      ],
      { frente: "montador", emAndamento: new Set([13]) },
    );
    // 13 sai (em andamento); 10 vai para o fim (a frente "fitas" está ocupada);
    // 11 primeiro (frente atual); depois 9 e 12 pelo número.
    expect(r.autonoma.map((i) => i.number)).toEqual([11, 9, 12, 10]);
  });

  it("destrava vence o resto do desempate", () => {
    const r = ordenar([
      issue(1, ["o:3", ...base, "e:m"]), // 9+4+2−2 = 13
      issue(2, ["o:3", ...base, "e:g", "destrava"]), // 9+4+2+2−3 = 14
      issue(3, ["o:3", "s:2", "a:2", "e:p", "autonomo", "destrava"]), // 9+4+2+2−1 = 16
    ]);
    expect(r.autonoma.map((i) => i.number)).toEqual([3, 2, 1]);
  });

  it("issue reservada por um agente (#483) sai da fila e ocupa a frente", () => {
    const r = ordenar([
      issue(20, ["o:3", ...base, "e:p", "frente:loja", "reservada"]),
      issue(21, ["o:3", ...base, "e:p", "frente:loja"]),
      issue(22, ["o:3", ...base, "e:p", "frente:fluxo"]),
    ]);
    expect(r.autonoma.map((i) => i.number)).toEqual([22, 21]);
  });
  it("reserva sem pontuação também fica fora da fila e ocupa a frente", () => {
    const r = ordenar([
      issue(20, ["frente:loja", "reservada"]),
      issue(21, ["o:3", ...base, "e:p", "frente:loja"]),
      issue(22, ["o:3", ...base, "e:p", "frente:fluxo"]),
    ]);
    expect(r.autonoma.map((i) => i.number)).toEqual([22, 21]);
    expect(r.dono).toEqual([]);
    expect(r.semPontos).toEqual([]);
  });
});

describe("issues em andamento por PR aberto", () => {
  it("mantém as referências contextuais do corpo do PR #569 na fila", () => {
    const emAndamento = issuesEmAndamento([{
      title: "Matriz de competências (#563)",
      body: "Refs #563, #562, #482, #506\n\nFora de escopo: #564.",
    }]);

    expect(emAndamento).toEqual(new Set([563]));
  });

  it("reconhece as diretivas locais de fechamento e ignora o cabeçalho do template", () => {
    const emAndamento = issuesEmAndamento([{
      title: "Atualiza dependências",
      body: "Closes #532\n\n## Registro do teste entre agentes (#482, até 13/12/2026)\n"
        + "Close #10, Closed #11, Fix #12, fIXes: #13, Fixed #14, Resolve #15, Resolves #16, Resolved #17.",
    }]);

    expect(emAndamento).toEqual(new Set([532, 10, 11, 12, 13, 14, 15, 16, 17]));
  });

  it("ignora exemplos em código e comentários, sem ocultar diretivas seguintes", () => {
    const emAndamento = issuesEmAndamento([{
      title: "Atualiza dependências",
      body: [
        "Como testar: `Fixes #10` ou `` `Fixes #11` ``.",
        "```md", "Closes #12", "<!-- exemplo de comentário", "````",
        "<!-- exemplo", "~~~md", "Resolves #13", "-->",
        "~~~md", "Fixes #14", "~~~",
        "Closes #15",
        "Closes `exemplo` #16.",
      ].join("\r\n"),
    }]);

    expect(emAndamento).toEqual(new Set([15]));
  });

  it("ignora referências de outro repositório e aceita PR sem descrição", () => {
    const emAndamento = issuesEmAndamento([
      { title: "Integra owner/repo#18 e #19", body: null },
      { title: "Ajuste", body: "Closes owner/repo#20. Fixes #19." },
    ]);

    expect(emAndamento).toEqual(new Set([19]));
  });

  it("mantém o desempate da frente quando o corpo traz apenas contexto", () => {
    const labels = ["o:3", "s:2", "a:2", "e:p", "autonomo"];
    const issues = [
      issue(10, [...labels, "frente:fluxo"]),
      issue(11, [...labels, "frente:loja"]),
      issue(12, [...labels, "frente:fluxo"]),
    ];
    const contexto = issuesEmAndamento([{ title: "Ajuste", body: "Refs #12" }]);
    const fechamento = issuesEmAndamento([{ title: "Ajuste", body: "Closes #12" }]);

    expect(ordenar(issues, { emAndamento: contexto }).autonoma.map((i) => i.number)).toEqual([10, 11, 12]);
    expect(ordenar(issues, { emAndamento: fechamento }).autonoma.map((i) => i.number)).toEqual([11, 10]);
  });

  it("expõe a limitação: referência contextual no título ainda retira a issue e ocupa a frente", () => {
    const labels = ["o:3", "s:2", "a:2", "e:p", "autonomo"];
    const issues = [
      issue(10, [...labels, "frente:fluxo"]),
      issue(11, [...labels, "frente:loja"]),
      issue(12, [...labels, "frente:fluxo"]),
    ];
    const emAndamento = issuesEmAndamento([{ title: "Ajuste após discussão na #12", body: null }]);

    expect(ordenar(issues, { emAndamento }).autonoma.map((i) => i.number)).toEqual([11, 10]);
  });
});
