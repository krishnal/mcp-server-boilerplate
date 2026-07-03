/**
 * Application configuration.
 *
 * All configuration enters the process through environment variables and is
 * validated by a Zod schema at startup — the process refuses to boot with an
 * invalid configuration (fail fast, not at first request).
 *
 * The raw env schema is transformed into a structured, strongly-typed
 * `AppConfig` object so the rest of the codebase never touches `process.env`.
 */
import { z } from 'zod';

const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // Server identity (reported in the MCP `initialize` handshake).
  SERVER_NAME: z.string().min(1).default('mcp-server-boilerplate'),
  SERVER_VERSION: z.string().min(1).default('0.1.0'),
  /** Optional human-readable instructions surfaced to MCP clients. */
  MCP_INSTRUCTIONS: z.string().optional(),

  // Transport selection for `src/server.ts` (`--stdio` CLI flag overrides).
  MCP_TRANSPORT: z.enum(['http', 'stdio']).default('http'),

  // HTTP transport.
  HTTP_HOST: z.string().default('127.0.0.1'),
  HTTP_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HTTP_BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),
  /** Comma-separated Origin allowlist (DNS-rebinding protection + CORS). */
  ALLOWED_ORIGINS: z.string().default(''),

  // Logging.
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  LOG_PRETTY: z.stringbool().default(false),

  // Authentication.
  AUTH_MODE: z.enum(['none', 'api-key', 'jwt']).default('none'),
  /**
   * API keys with optional scopes. Format: `key1:scopeA|scopeB,key2:*,key3`.
   * A key without scopes gets the wildcard scope `*`.
   */
  API_KEYS: z.string().default(''),
  JWT_SECRET: z.string().optional(),
  JWT_JWKS_URL: z.url().optional(),
  JWT_ISSUER: z.string().optional(),
  JWT_AUDIENCE: z.string().optional(),

  // Rate limiting (HTTP transport only; use API Gateway throttling on Lambda).
  RATE_LIMIT_ENABLED: z.stringbool().default(true),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),

  // Sessions & requests.
  SESSION_TTL_MS: z.coerce.number().int().positive().default(1_800_000),
  /**
   * Stateless mode: every request runs against an ephemeral, pre-initialized
   * session. Required for Lambda / serverless where no memory is shared
   * between invocations. Disables server-push (subscriptions, notifications).
   */
  STATELESS: z.stringbool().default(false),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  // Observability.
  METRICS_ENABLED: z.stringbool().default(true),

  // Example capability knobs (safe-by-default).
  /** SSRF allowlist for the `fetch_url` example tool. Empty = tool refuses. */
  FETCH_TOOL_ALLOWED_HOSTS: z.string().default(''),
  /** Sandbox root for the `docs://` example resource template. */
  DOCS_ROOT: z.string().default('./docs'),
});

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ApiKeyEntry {
  readonly key: string;
  readonly scopes: readonly string[];
}

export interface AppConfig {
  readonly env: 'development' | 'test' | 'production';
  readonly server: {
    readonly name: string;
    readonly version: string;
    readonly instructions?: string;
  };
  readonly transport: 'http' | 'stdio';
  readonly http: {
    readonly host: string;
    readonly port: number;
    readonly bodyLimitBytes: number;
    readonly allowedOrigins: readonly string[];
  };
  readonly log: { readonly level: LogLevel; readonly pretty: boolean };
  readonly auth: {
    readonly mode: 'none' | 'api-key' | 'jwt';
    readonly apiKeys: readonly ApiKeyEntry[];
    readonly jwt: {
      readonly secret?: string;
      readonly jwksUrl?: string;
      readonly issuer?: string;
      readonly audience?: string;
    };
  };
  readonly rateLimit: {
    readonly enabled: boolean;
    readonly max: number;
    readonly windowMs: number;
  };
  readonly session: { readonly ttlMs: number; readonly stateless: boolean };
  readonly requestTimeoutMs: number;
  readonly shutdownTimeoutMs: number;
  readonly metrics: { readonly enabled: boolean };
  readonly examples: {
    readonly fetchAllowedHosts: readonly string[];
    readonly docsRoot: string;
  };
}

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function parseApiKeys(raw: string): ApiKeyEntry[] {
  return splitCsv(raw).map((entry) => {
    // Split on the FIRST colon only — scopes themselves may contain colons
    // (e.g. `mykey:tools:fetch|resources:read`).
    const separator = entry.indexOf(':');
    const key = separator === -1 ? entry : entry.slice(0, separator);
    const scopesRaw = separator === -1 ? '' : entry.slice(separator + 1);
    const scopes = scopesRaw
      ? scopesRaw.split('|').map((s) => s.trim()).filter(Boolean)
      : ['*'];
    return { key, scopes };
  });
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(`Invalid configuration:\n${message}`);
    this.name = 'ConfigError';
  }
}

/**
 * Load and validate configuration from an environment object.
 * Throws {@link ConfigError} with a human-readable report on failure.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(z.prettifyError(parsed.error));
  }
  const e = parsed.data;

  // Cross-field invariants that a per-field schema cannot express.
  if (e.AUTH_MODE === 'api-key' && parseApiKeys(e.API_KEYS).length === 0) {
    throw new ConfigError('AUTH_MODE=api-key requires at least one entry in API_KEYS');
  }
  if (e.AUTH_MODE === 'jwt' && !e.JWT_SECRET && !e.JWT_JWKS_URL) {
    throw new ConfigError('AUTH_MODE=jwt requires JWT_SECRET or JWT_JWKS_URL');
  }

  return {
    env: e.NODE_ENV,
    server: {
      name: e.SERVER_NAME,
      version: e.SERVER_VERSION,
      ...(e.MCP_INSTRUCTIONS ? { instructions: e.MCP_INSTRUCTIONS } : {}),
    },
    transport: e.MCP_TRANSPORT,
    http: {
      host: e.HTTP_HOST,
      port: e.HTTP_PORT,
      bodyLimitBytes: e.HTTP_BODY_LIMIT_BYTES,
      allowedOrigins: splitCsv(e.ALLOWED_ORIGINS),
    },
    log: { level: e.LOG_LEVEL, pretty: e.LOG_PRETTY },
    auth: {
      mode: e.AUTH_MODE,
      apiKeys: parseApiKeys(e.API_KEYS),
      jwt: {
        ...(e.JWT_SECRET ? { secret: e.JWT_SECRET } : {}),
        ...(e.JWT_JWKS_URL ? { jwksUrl: e.JWT_JWKS_URL } : {}),
        ...(e.JWT_ISSUER ? { issuer: e.JWT_ISSUER } : {}),
        ...(e.JWT_AUDIENCE ? { audience: e.JWT_AUDIENCE } : {}),
      },
    },
    rateLimit: {
      enabled: e.RATE_LIMIT_ENABLED,
      max: e.RATE_LIMIT_MAX,
      windowMs: e.RATE_LIMIT_WINDOW_MS,
    },
    session: { ttlMs: e.SESSION_TTL_MS, stateless: e.STATELESS },
    requestTimeoutMs: e.REQUEST_TIMEOUT_MS,
    shutdownTimeoutMs: e.SHUTDOWN_TIMEOUT_MS,
    metrics: { enabled: e.METRICS_ENABLED },
    examples: {
      fetchAllowedHosts: splitCsv(e.FETCH_TOOL_ALLOWED_HOSTS),
      docsRoot: e.DOCS_ROOT,
    },
  };
}
