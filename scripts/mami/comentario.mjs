// Formato estruturado único claim/status/review/blocker (#672)
export const CAMPOS = ['agente','frente','estado','head','bloqueantes','proximo','dono'];
export const ESTADOS = ['claim','status','review','blocker','done'];
export function parseComentario(texto){
  const campos={}; const erros=[];
  for(const linha of String(texto).split(/\r?\n/)){
    const m=linha.match(/^([a-z]+):\s*(.+)$/); if(m) campos[m[1]]=m[2].trim();
  }
  for(const c of CAMPOS) if(!campos[c]) erros.push(`campo ausente: ${c}`);
  if(campos.estado && !ESTADOS.includes(campos.estado)) erros.push(`estado invalido: ${campos.estado}`);
  if(campos.head && !/^[0-9a-f]{40}$/i.test(campos.head)) erros.push('head deve ser SHA de 40 hex');
  if(campos.bloqueantes && !/^\d+$/.test(campos.bloqueantes)) erros.push('bloqueantes deve ser numero');
  return {ok:erros.length===0, campos, erros};
}
export function reviewValeParaHead(campos, headAtual){
  return campos?.estado==='review' && campos.head?.toLowerCase()===String(headAtual).toLowerCase();
}
if(import.meta.url===`file://${process.argv[1]}`){
  const texto=process.argv.slice(2).join('\n');
  const r=parseComentario(texto);
  console.log(JSON.stringify(r,null,2));
  process.exit(r.ok?0:1);
}
