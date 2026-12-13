#!/usr/bin/env node
// Dry-run #565: simula simplificação de etiquetas SEM migrar nada.
// Só leitura via gh. Nunca escreve no GitHub.
import { execFileSync } from "node:child_process";
const gh = (args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8" }));
const repo = process.env.REPO || "WelderBM/mix-webapp";
const labels = gh(["label","list","--repo",repo,"--limit","100","--json","name"]).map(x=>x.name);
const issues = gh(["issue","list","--repo",repo,"--state","open","--limit","200","--json","number,title,labels"])
  .map(i=>({number:i.number,title:i.title,labels:i.labels.map(l=>l.name)}));
// Consumidores conhecidos: nunca remover sem migração coordenada
const PROTEGIDAS = new Set(["revisar","revisao-local","dependencies","javascript","canal","precisa-de-voce","precisa-da-dona","autonomo","reservada","backlog","epic","lembrete","vistoria","vistoria-resumo","destrava","risco"]);
const ehMedidor = l => /^(o|s|a|e):/.test(l) || l.startsWith("frente:");
const OCIOSAS = ["duplicate","good first issue","help wanted","invalid","wontfix","navegacao"];
const REDUNDANTES = ["P0","P1","P2","P3","frontend","admin","ux","mobile","seo","modelo","acessibilidade","refactor"];
const usadas = new Set(issues.flatMap(i=>i.labels));
const ociosasReais = OCIOSAS.filter(l=>labels.includes(l)&&!usadas.has(l)&&!PROTEGIDAS.has(l));
let antes=0,depois=0,acima3=0;
for(const i of issues){
  antes+=i.labels.length;
  const simuladas=i.labels.filter(l=>!REDUNDANTES.includes(l)||ehMedidor(l)||PROTEGIDAS.has(l));
  depois+=simuladas.length; if(simuladas.length>3)acima3++;
}
console.log(JSON.stringify({dryRun:true,repo,etiquetasCadastradas:labels.length,issuesAbertas:issues.length,
 mediaAntes:+(antes/issues.length).toFixed(2),mediaDepoisSimulada:+(depois/issues.length).toFixed(2),
 issuesAcima3Depois:acima3,ociosasRemoviveis:ociosasReais,
 protegidasNuncaRemover:[...PROTEGIDAS],migracaoExecutada:false},null,2));
