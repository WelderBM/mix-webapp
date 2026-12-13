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
});
