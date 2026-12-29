import { z } from "zod";

const requiredEnv = z.string().trim().min(1);

const envSchema = z.object({
  NEXT_PUBLIC_FIREBASE_API_KEY: requiredEnv,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: requiredEnv,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: requiredEnv,
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: requiredEnv,
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: requiredEnv,
  NEXT_PUBLIC_FIREBASE_APP_ID: requiredEnv,
  // Opcional: sem DSN, a inicialização do Sentry vira no-op (ver
  // instrumentation.ts / instrumentation-client.ts). O valor real de
  // produção/preview é configurado no dashboard da Vercel, não commitado.
  NEXT_PUBLIC_SENTRY_DSN: z.string().min(1).optional(),
});

function parseEnv() {
  const result = envSchema.safeParse({
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined,
  });

  if (!result.success) {
    const missing = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(
      `Env inválida/faltando: ${missing}. Confira o .env local ou as env vars da branch na Vercel.`
    );
  }

  return result.data;
}

export const env = parseEnv();
