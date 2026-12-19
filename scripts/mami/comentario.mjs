import { pathToFileURL } from 'node:url';
// Formato estruturado único claim/status/review/blocker (#672)
export const CAMPOS = ['agente','frente','estado','head','bloqueantes','proximo','dono'];
export const ESTADOS = ['claim','status','review','blocker','done'];
export function parseComentario(texto){
  const campos={}; const erros=[];
  for(const linha of String(texto).split(/\r?\n/)){
    const m=linha.match(/^([a-z]+):\s*(.+)$/); if(!m) continue;
    if(campos[m[1]]!==undefined) erros.push(`campo duplicado: ${m[1]}`);
    else campos[m[1]]=m[2].trim();
  }
  for(const c of CAMPOS) if(!campos[c]) erros.push(`campo ausente: ${c}`);
  if(campos.estado && !ESTADOS.includes(campos.estado)) erros.push(`estado invalido: ${campos.estado}`);
  if(campos.head && !/^[0-9a-f]{40}$/i.test(campos.head)) erros.push('head deve ser SHA de 40 hex');
  if(campos.bloqueantes && !/^\d+$/.test(campos.bloqueantes)) erros.push('bloqueantes deve ser numero');
  const ok=erros.length===0;
  // Blocker novo gera evento; demais estados sao registro silencioso.
  const evento = ok && campos.estado==='blocker' ? {tipo:'blocker', frente:campos.frente, head:campos.head, dono:campos.dono} : null;
  return {ok, campos, erros, evento};
}
export function reviewValeParaHead(textoOuCampos, headAtual){
  const r = typeof textoOuCampos==='string' ? parseComentario(textoOuCampos) : (textoOuCampos?.campos ? textoOuCampos : {ok:false, campos:textoOuCampos});
  if(!r.ok) return false;
  const c=r.campos;
  // exige comentario completo valido
  if(CAMPOS.some(k=>!c?.[k])) return false;
  return c.estado==='review' && c.head.toLowerCase()===String(headAtual).toLowerCase();
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const r=parseComentario(process.argv.slice(2).join('\n'));
  console.log(JSON.stringify(r,null,2));
  process.exit(r.ok?0:1);
}
