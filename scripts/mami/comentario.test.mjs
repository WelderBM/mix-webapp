import {describe,it,expect} from 'vitest';
import {parseComentario,reviewValeParaHead} from './comentario.mjs';
const SHA='a'.repeat(40);
const valido=`agente: codex\nfrente: #672\nestado: review\nhead: ${SHA}\nbloqueantes: 0\nproximo: merge\ndono: turma`;
describe('comentario estruturado',()=>{
  it('aceita formato completo',()=>{expect(parseComentario(valido).ok).toBe(true)});
  it('sinaliza campo ausente sem travar',()=>{const r=parseComentario('agente: x');expect(r.ok).toBe(false);expect(r.erros.length).toBeGreaterThan(0)});
  it('rejeita head curto',()=>{expect(parseComentario(valido.replace(SHA,'abc')).ok).toBe(false)});
  it('review so vale pro head citado',()=>{const {campos}=parseComentario(valido);expect(reviewValeParaHead(campos,SHA)).toBe(true);expect(reviewValeParaHead(campos,'b'.repeat(40))).toBe(false)});
});
