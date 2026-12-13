import { describe, it, expect } from "vitest";
import { avaliar } from "./gate.mjs";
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
});
