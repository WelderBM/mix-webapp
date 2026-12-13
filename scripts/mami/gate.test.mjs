import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { avaliar, formatarSaida } from "./gate.mjs";
const sha = "a".repeat(40);
describe("mami/gate estados", () => {
  it("liberado: CI verde + veredito 0 no SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}}).estado).toBe("liberado"));
  it("pendente sem veredito, não vermelho", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:null}).estado).toBe("pendente"));
  it("pendente CI rodando", () =>
    expect(avaliar({sha, checks:{ci:"pending"}, veredito:{bloqueantes:0,sha}}).estado).toBe("pendente"));
  it("bloqueado bloqueantes>0", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:2,sha}}).estado).toBe("bloqueado"));
  it("bloqueado veredito outro SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("bloqueado CI falhou e restrito", () => {
    expect(avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true}).estado).toBe("bloqueado");
  });
  it("restrito liberado com autorização do dono no head SHA exato", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("liberado"));
  it("restrito bloqueado com autorização de outro SHA", () =>
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha:"b".repeat(40)}}).estado).toBe("bloqueado"));
  it("restrito bloqueado com autorização inválida", () => {
    for (const autorizacao of [null, {}, {sha:"curto"}, {sha:123}, "sim"])
      expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao}).estado).toBe("bloqueado");
  });
  it("autorização não dispensa CI nem veredito", () => {
    expect(avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:1,sha}, restrito:true, autorizacao:{sha}}).estado).toBe("bloqueado");
    expect(avaliar({sha, checks:{ci:"success"}, veredito:null, restrito:true, autorizacao:{sha}}).estado).toBe("pendente");
  });
  it("saída sempre 'estado: detalhe' para o workflow extrair o estado (#633)", () => {
    const liberado = avaliar({sha, checks:{ci:"success"}, veredito:{bloqueantes:0,sha}});
    expect(formatarSaida(liberado)).toBe("liberado: dev");
    expect(formatarSaida(liberado).split(":")[0]).toBe("liberado");
    const pendente = avaliar({sha, checks:{ci:"success"}, veredito:null});
    expect(formatarSaida(pendente).split(":")[0]).toBe("pendente");
    const bloqueado = avaliar({sha, checks:{ci:"failure"}, veredito:{bloqueantes:0,sha}});
    expect(formatarSaida(bloqueado).split(":")[0]).toBe("bloqueado");
  });
  it("workflow publica pendente como in_progress, nunca completed/neutral (#637)", () => {
    const workflow = readFileSync(
      new URL("../../.github/workflows/mami-gate.yml", import.meta.url),
      "utf8"
    );
    // neutral satisfaz required check no GitHub: pendente precisa ficar
    // in_progress (sem conclusão) pra segurar o merge sem vermelho.
    expect(workflow).toContain('pendente) status=in_progress; conclusao="" ;;');
    expect(workflow).toContain("liberado) status=completed; conclusao=success ;;");
    expect(workflow).toContain("*) status=completed; conclusao=failure ;;");
    expect(workflow).not.toContain("conclusao=neutral");
    expect(workflow).toContain("-f status=\"$status\"");
  });
});
