/**
 * Structured logging module using pino
 * Follows action-first message format per project-context.md
 */

import fs from 'node:fs'
import path from 'node:path'
import pino, { Logger, LoggerOptions } from 'pino'

// Sensitive patterns to redact from logs (NFR8)
const SENSITIVE_PATTERNS = [
  /ghp_[a-zA-Z0-9]{30,}/g, // GitHub personal access tokens
  /gho_[a-zA-Z0-9]{30,}/g, // GitHub OAuth tokens
  /github_pat_[a-zA-Z0-9_]{22,}/g, // GitHub fine-grained PATs
  /sk[_-][a-zA-Z0-9_]{20,}/g, // API keys (sk_ or sk- prefixed)
  /Bearer\s+[a-zA-Z0-9._-]+/gi, // Bearer tokens
]

/**
 * Structured context for logging operations
 */
export interface LogContext {
  [key: string]: unknown
  command?: string
  issueId?: number
  repo?: string
  taskId?: string
  workerId?: string
}

/**
 * Redact sensitive data from a string
 */
export function redactSensitive(value: string): string {
  let redacted = value
  for (const pattern of SENSITIVE_PATTERNS) {
    redacted = redacted.replace(pattern, '[REDACTED]')
  }

  return redacted
}

/**
 * Redact sensitive data from an object recursively
 */
function redactObject(obj: unknown): unknown {
  if (typeof obj === 'string') {
    return redactSensitive(obj)
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => redactObject(item))
  }

  if (obj !== null && typeof obj === 'object') {
    const redacted: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(obj)) {
      // Redact keys that look sensitive
      const lowerKey = key.toLowerCase()
      redacted[key] = lowerKey.includes('token') ||
        lowerKey.includes('secret') ||
        lowerKey.includes('password') ||
        lowerKey.includes('apikey') ||
        lowerKey.includes('api_key') ||
        lowerKey.includes('authorization') ? '[REDACTED]' : redactObject(value);
    }

    return redacted
  }

  return obj
}

/**
 * Get the logs directory path
 */
export function getLogsDir(): string {
  return path.join(process.cwd(), 'logs')
}

/**
 * Ensure logs directory exists
 */
function ensureLogsDir(): void {
  const logsDir = getLogsDir()
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true })
  }
}

/**
 * Create pino logger options
 */
function createLoggerOptions(options?: {
  level?: string
  pretty?: boolean
}): LoggerOptions {
  const level = options?.level ?? process.env.LOG_LEVEL ?? 'info'
  const pretty = options?.pretty ?? process.env.NODE_ENV !== 'production'

  const baseOptions: LoggerOptions = {
    formatters: {
      bindings: () => ({}),
      level: (label) => ({ level: label }),
    },
    hooks: {
      logMethod(inputArgs, method) {
        // Redact sensitive data from all log arguments
        const redactedArgs = inputArgs.map((arg) => {
          if (typeof arg === 'object' && arg !== null) {
            return redactObject(arg)
          }

          if (typeof arg === 'string') {
            return redactSensitive(arg)
          }

          return arg
        })
        return method.apply(this, redactedArgs as Parameters<typeof method>)
      },
    },
    level,
    timestamp: pino.stdTimeFunctions.isoTime,
  }

  if (pretty) {
    return {
      ...baseOptions,
      transport: {
        options: {
          colorize: true,
          ignore: 'pid,hostname',
          translateTime: 'SYS:standard',
        },
        target: 'pino-pretty',
      },
    }
  }

  return baseOptions
}

/**
 * Create the main application logger
 */
export function createLogger(options?: {
  level?: string
  name?: string
  pretty?: boolean
}): Logger {
  const loggerOptions = createLoggerOptions(options)

  if (options?.name) {
    loggerOptions.name = options.name
  }

  return pino(loggerOptions)
}

/**
 * Create a file logger that writes to rotating files
 * Uses pino-roll for automatic rotation
 */
export async function createFileLogger(options?: {
  filename?: string
  level?: string
}): Promise<Logger> {
  ensureLogsDir()

  const level = options?.level ?? process.env.LOG_LEVEL ?? 'info'
  const filename = options?.filename ?? 'fulcrum'
  const logsDir = getLogsDir()

  // Dynamic import for pino-roll (ESM)
  const { default: pinoPretty } = await import('pino-roll')

  const transport = pinoPretty({
    extension: '.log',
    file: path.join(logsDir, filename),
    frequency: 'daily',
    mkdir: true,
  })

  return pino(
    {
      formatters: {
        bindings: () => ({}),
        level: (label) => ({ level: label }),
      },
      hooks: {
        logMethod(inputArgs, method) {
          const redactedArgs = inputArgs.map((arg) => {
            if (typeof arg === 'object' && arg !== null) {
              return redactObject(arg)
            }

            if (typeof arg === 'string') {
              return redactSensitive(arg)
            }

            return arg
          })
          return method.apply(this, redactedArgs as Parameters<typeof method>)
        },
      },
      level,
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    transport
  )
}

/**
 * Create a child logger with preset context
 * Use this for operation-specific logging with consistent context
 */
export function createContextLogger(
  parent: Logger,
  context: LogContext
): Logger {
  return parent.child(context)
}

// Default logger instance for the application
let defaultLogger: Logger | null = null

/**
 * Get the default logger instance (lazily created)
 */
export function getLogger(): Logger {
  if (!defaultLogger) {
    defaultLogger = createLogger()
  }

  return defaultLogger
}

/**
 * Set a custom default logger
 */
export function setDefaultLogger(logger: Logger): void {
  defaultLogger = logger
}
