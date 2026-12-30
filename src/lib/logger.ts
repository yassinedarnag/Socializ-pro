import type { LogLevel } from '../config/env.ts';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_RE = /(password|secret|token|apikey|api_key|authorization|cookie|credential|private_key)/i;
const SECRET_VALUE_PATTERNS: ReadonlyArray<RegExp> = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
  /mv_[A-Za-z0-9_-]{16,}/g,
];

let currentLogLevel: LogLevel =
  process.env.NODE_ENV === 'production' ? 'info' : 'debug';

export function setLogLevel(level: LogLevel) {
  currentLogLevel = level;
}

export function getLogLevel(): LogLevel {
  return currentLogLevel;
}

export function redactSensitiveString(input: string): string {
  let out = input;
  for (const re of SECRET_VALUE_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveString(value.slice(0, 1500));
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveString(value.message),
      ...(process.env.NODE_ENV !== 'production' && value.stack
        ? { stack: redactSensitiveString(value.stack.slice(0, 1200)) }
        : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: Record<string, unknown>;
}

export function formatLogEntry(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
): LogEntry {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    message: redactSensitiveString(message),
  };
  if (context && Object.keys(context).length > 0) {
    entry.context = sanitizeLogValue(context) as Record<string, unknown>;
  }
  return entry;
}

function emit(level: LogLevel, message: string, context?: Record<string, unknown>) {
  if (LEVEL_RANK[level] < LEVEL_RANK[currentLogLevel]) return;
  const entry = formatLogEntry(level, message, context);
  const serialized = JSON.stringify(entry);
  if (level === 'error') console.error(serialized);
  else if (level === 'warn') console.warn(serialized);
  else console.info(serialized);
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
  child: (baseContext: Record<string, unknown>) => ({
    debug: (message: string, ctx?: Record<string, unknown>) => emit('debug', message, { ...baseContext, ...ctx }),
    info: (message: string, ctx?: Record<string, unknown>) => emit('info', message, { ...baseContext, ...ctx }),
    warn: (message: string, ctx?: Record<string, unknown>) => emit('warn', message, { ...baseContext, ...ctx }),
    error: (message: string, ctx?: Record<string, unknown>) => emit('error', message, { ...baseContext, ...ctx }),
  }),
};
