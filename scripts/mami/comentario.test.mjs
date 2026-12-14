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
describe('correcoes revisao',()=>{
  it('duplicado nao oculta bloqueante',()=>{expect(parseComentario(valido+'\nbloqueantes: 1').ok).toBe(false)});
  it('blocker gera evento',()=>{const r=parseComentario(valido.replace('estado: review','estado: blocker').replace('bloqueantes: 0','bloqueantes: 1'));expect(r.evento?.tipo).toBe('blocker')});
  it('review incompleta nao vale',()=>{expect(reviewValeParaHead({estado:'review',head:SHA},SHA)).toBe(false)});
});

describe('review resultado',()=>{it('campos soltos nao valem',()=>{expect(reviewValeParaHead(parseComentario(valido).campos,SHA)).toBe(false)});it('resultado valido vale',()=>{expect(reviewValeParaHead(parseComentario(valido),SHA)).toBe(true)})});
