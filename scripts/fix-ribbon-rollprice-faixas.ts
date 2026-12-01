// Correção pontual da #518: 18 fitas de PRODUÇÃO lançadas no modo antigo
// (grupo por linha) com o preço do rolo fora da tabela do dono (01/12/2026).
// Levantadas pela auditoria só-leitura de 01/12 11:59 (comentário na #518).
// Aprovado pelo dono no chat do app em 01/12/2026 12:00.
//
//   - 32×50 lisa gravada a R$ 25 → R$ 22 (Maxi 32mm Select, 9 cores, e FM 100L Amarelo: 10)
//   - 32×100 gravada a R$ 42 (preço à vista) → R$ 44 (Master 32mm Xingo: 8)
//
// Só mexe em `rollPrice`. O preço do metro (`price`) não muda.
// Fora daqui de propósito: Plástica 32mm Cromus (listrada, textura,
// nacarada), que esperam o preço do dono.
//
// Trava: só grava se o rollPrice atual ainda for o valor visto na auditoria.
// Se mudou desde então, pula e avisa.
//
// Por padrão roda em modo dry-run (só lê e mostra o que faria). Escreve de
// verdade só com --confirm.
//
// Rodar:
//   FIREBASE_SERVICE_ACCOUNT_KEY_PATH=<chave-de-PRODUÇÃO> npx tsx scripts/fix-ribbon-rollprice-faixas.ts
//   FIREBASE_SERVICE_ACCOUNT_KEY_PATH=<chave-de-PRODUÇÃO> npx tsx scripts/fix-ribbon-rollprice-faixas.ts --confirm

import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

function abort(message: string): never {
  console.error(`\n❌ ABORTADO: ${message}\n`);
  process.exit(1);
}

interface Fix {
  id: string;
  name: string;
  from: number;
  to: number;
}

const LISA_32X50 = { from: 25, to: 22 };
const PADRAO_32X100 = { from: 42, to: 44 };

const FIXES: Fix[] = [
  { id: "9hRG1L1E7otFPdFn7Ad5", name: "Fita Maxi 32mm FM 100L Amarelo", ...LISA_32X50 },
  { id: "IFoCAt6yDqTi8JjOe8Bp", name: "Fita Maxi 32mm Select Amarelo Ouro", ...LISA_32X50 },
  { id: "XizBB3icIf2VzoWT6tIV", name: "Fita Maxi 32mm Select Azul Claro", ...LISA_32X50 },
  { id: "PzJTLqIWxbDL1Fe90GPw", name: "Fita Maxi 32mm Select Azul Escuro", ...LISA_32X50 },
  { id: "B4Gg1VLtwXBBAoo6yaXB", name: "Fita Maxi 32mm Select Lavanda", ...LISA_32X50 },
  { id: "NZ0pF4k9xvjib3mhBbqE", name: "Fita Maxi 32mm Select Lilas", ...LISA_32X50 },
  { id: "7Cj9v74I95a4MNXVAY2y", name: "Fita Maxi 32mm Select Ouro", ...LISA_32X50 },
  { id: "jZoMgpAM8kO7SyywTcrR", name: "Fita Maxi 32mm Select Pink", ...LISA_32X50 },
  { id: "kYAhOztxiB5dTRdBOeGk", name: "Fita Maxi 32mm Select Rosa Claro", ...LISA_32X50 },
  { id: "Zspv54XdVkx0fAOTs0cV", name: "Fita Maxi 32mm Select Vermelho", ...LISA_32X50 },
  { id: "1gsfY294YRzqm8u9aDhc", name: "Fita Master 32mm Xingo Azul Royal", ...PADRAO_32X100 },
  { id: "NxgEhfCOeLURPqALOKpv", name: "Fita Master 32mm Xingo Borgonha", ...PADRAO_32X100 },
  { id: "zL4hSBAUwxWimQggkCp7", name: "Fita Master 32mm Xingo Decorada Fiori Borgonha", ...PADRAO_32X100 },
  { id: "zdU6m73s2swCCCVyUOGL", name: "Fita Master 32mm Xingo Decorada Gales", ...PADRAO_32X100 },
  { id: "mDqe73gJuGH56imAq4vY", name: "Fita Master 32mm Xingo Prata", ...PADRAO_32X100 },
  { id: "Uo20NAA5iDMTxnVkNC5k", name: "Fita Master 32mm Xingo Roxa", ...PADRAO_32X100 },
  { id: "eiXCUfakK9mUT6lKBRZU", name: "Fita Master 32mm Xingo Verde Escuro", ...PADRAO_32X100 },
  { id: "B1KZWtPFlo43ZRAnMnhi", name: "Fita Master 32mm Xingo Verde Limao", ...PADRAO_32X100 },
];

const CONFIRM = process.argv.includes("--confirm");

const serviceAccountKeyPath = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_PATH;
if (!serviceAccountKeyPath) {
  abort(
    "FIREBASE_SERVICE_ACCOUNT_KEY_PATH não configurada. Aponte pro .json da " +
      "service account do projeto de PRODUÇÃO."
  );
}

let serviceAccount: { project_id?: string; [key: string]: unknown };
try {
  serviceAccount = JSON.parse(readFileSync(resolve(serviceAccountKeyPath), "utf-8"));
} catch (err) {
  abort(`Não consegui ler/parsear a service account key: ${(err as Error).message}`);
}

if (!serviceAccount.project_id) {
  abort("A service account key não tem project_id — arquivo inválido?");
}

if (serviceAccount.project_id.includes("staging")) {
  abort(
    `A service account key é do projeto "${serviceAccount.project_id}" (parece staging). ` +
      `Este fix é pra PRODUÇÃO — os IDs alvo só existem lá.`
  );
}

const app = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: cert(resolve(serviceAccountKeyPath)),
      projectId: serviceAccount.project_id,
    });
const db = getFirestore(app);

const brl = (n: unknown) =>
  typeof n === "number" ? `R$ ${n.toFixed(2).replace(".", ",")}` : String(n);

async function main() {
  console.log(
    `\n${CONFIRM ? "✍️  ESCREVENDO" : "🔍 DRY-RUN"} — projeto conectado: "${serviceAccount.project_id}"\n`
  );

  let changed = 0;
  let skipped = 0;
  for (const fix of FIXES) {
    const ref = db.collection("products").doc(fix.id);
    const snap = await ref.get();
    if (!snap.exists) {
      console.log(`  ⚠️  ${fix.name} (${fix.id}): doc não existe — pulando`);
      skipped++;
      continue;
    }
    const data = snap.data()!;
    if (data.type !== "RIBBON" || data.ribbonInventory?.status === "ABERTO") {
      console.log(
        `  ⚠️  ${data.name} (${fix.id}): não é rolo fechado (type=${data.type}, status=${data.ribbonInventory?.status}) — pulando`
      );
      skipped++;
      continue;
    }
    if (data.rollPrice === fix.to) {
      console.log(`  ⏭️  ${data.name}: já está em ${brl(fix.to)} — pulando`);
      skipped++;
      continue;
    }
    if (data.rollPrice !== fix.from) {
      console.log(
        `  ⚠️  ${data.name}: rolo atual ${brl(data.rollPrice)}, esperado ${brl(fix.from)} (mudou desde a auditoria) — pulando`
      );
      skipped++;
      continue;
    }
    console.log(`  ${CONFIRM ? "✅" : "→"} ${data.name}: rolo ${brl(fix.from)} → ${brl(fix.to)}`);
    if (CONFIRM) {
      await ref.update({ rollPrice: fix.to });
    }
    changed++;
  }

  console.log(
    `\n${changed} ${CONFIRM ? "corrigidas" : "a corrigir"}, ${skipped} puladas.` +
      (CONFIRM ? "\n✅ Gravado.\n" : "\n🔍 Nada foi escrito (dry-run). Rode de novo com --confirm pra aplicar.\n")
  );
}

main().catch((err) => {
  console.error("\n❌ Falhou:", err);
  process.exit(1);
});
