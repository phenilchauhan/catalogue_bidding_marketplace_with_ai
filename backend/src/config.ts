import 'dotenv/config';

const isTest = process.env.NODE_ENV === 'test';

function str(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function int(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set (>=16 chars) when NODE_ENV=production');
  }
  return 'development-only-secret-do-not-use-in-production';
}

export const config = {
  isTest,
  port: (() => { const p = int(process.env.PORT, 4000); return p > 0 ? p : 4000; })(),
  corsOrigins: str(process.env.CORS_ORIGIN, 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  db: {
    host: str(process.env.DB_HOST, 'localhost'),
    port: int(process.env.DB_PORT, 3306),
    user: str(process.env.DB_USER, 'root'),
    password: process.env.DB_PASSWORD ?? '',
    // Tests always point at their own database.
    database: str(process.env.DB_NAME, 'catalogue_bidding_marketplace_with_ai'),
    connectionLimit: int(process.env.DB_CONNECTION_LIMIT, 10),
  },

  auth: {
    jwtSecret: resolveJwtSecret(),
    tokenTtlSeconds: 7 * 24 * 60 * 60,
    cookieName: 'cbm_token',
    passwordMinLength: 8,
  },

  /** Anti-sniping: a bid inside the last `windowMs` pushes the end out by `extensionMs`. */
  antiSniping: {
    windowMs: 120_000,
    extensionMs: 120_000,
  },

  currency: 'INR',

  ai: {
    /** 'openai' | 'ollama' | 'heuristic' | 'auto' */
    provider: str(process.env.AI_PROVIDER, 'auto').toLowerCase(),
    baseUrl: process.env.AI_BASE_URL?.trim() ?? '',
    apiKey: process.env.AI_API_KEY?.trim() ?? '',
    chatModel: str(process.env.AI_CHAT_MODEL, 'gpt-4o-mini'),
    embedModel: str(process.env.AI_EMBED_MODEL, 'text-embedding-3-small'),
    timeoutMs: int(process.env.AI_TIMEOUT_MS, 12_000),
  },
} as const;

export type AppConfig = typeof config;
