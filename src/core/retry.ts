/**
 * Retry utility with exponential backoff
 * For automatic recovery from transient failures
 */

import {
  ClaudeError,
  type ClaudeErrorCode,
  type FulcrumError,
  GitHubError,
  type GitHubErrorCode,
  isFulcrumError,
} from './errors.js'
import { getLogger } from './logger.js'

const logger = getLogger()

/**
 * Default retry configuration
 */
export const DEFAULT_RETRY_CONFIG = {
  baseDelayMs: 1000,
  maxAttempts: 5,
  maxDelayMs: 60_000,
  multiplier: 2,
} as const

/**
 * Retry configuration options
 */
export interface RetryConfig {
  baseDelayMs?: number
  maxAttempts?: number
  maxDelayMs?: number
  multiplier?: number
}

/**
 * Retry result
 */
export interface RetryResult<T> {
  attempts: number
  error: Error | null
  success: boolean
  value: null | T
}

/**
 * GitHub error codes that indicate transient failures (can be retried)
 */
export const TRANSIENT_GITHUB_ERRORS: GitHubErrorCode[] = [
  'API_ERROR',
  'NETWORK_ERROR',
  'RATE_LIMITED',
]

/**
 * GitHub error codes that indicate permanent failures (should not be retried)
 */
export const PERMANENT_GITHUB_ERRORS: GitHubErrorCode[] = [
  'AUTH_FAILED',
  'BRANCH_EXISTS',
  'ISSUE_NOT_FOUND',
  'NO_ISSUES_AVAILABLE',
  'PERMISSION_DENIED',
  'PR_CREATE_FAILED',
  'REPO_NOT_FOUND',
]

/**
 * Claude error codes that indicate transient failures (can be retried)
 */
export const TRANSIENT_CLAUDE_ERRORS: ClaudeErrorCode[] = [
  'API_ERROR',
  'SESSION_INVALID',
  'TIMEOUT',
]

/**
 * Claude error codes that indicate permanent failures (should not be retried)
 */
export const PERMANENT_CLAUDE_ERRORS: ClaudeErrorCode[] = [
  'BUDGET_EXCEEDED',
  'EXECUTION_FAILED',
  'NOT_INSTALLED',
  'PARSE_ERROR',
]

/**
 * Check if an error is transient (can be retried)
 */
export function isTransientError(error: unknown): boolean {
  if (!isFulcrumError(error)) {
    // Unknown errors might be transient (network issues, etc.)
    return true
  }

  const fulcrumError = error as FulcrumError

  if (fulcrumError instanceof GitHubError) {
    return TRANSIENT_GITHUB_ERRORS.includes(fulcrumError.code as GitHubErrorCode)
  }

  if (fulcrumError instanceof ClaudeError) {
    return TRANSIENT_CLAUDE_ERRORS.includes(fulcrumError.code as ClaudeErrorCode)
  }

  // Config and Task errors are generally not transient
  return false
}

/**
 * Calculate delay for a given attempt using exponential backoff
 */
export function calculateDelay(
  attempt: number,
  config: Required<RetryConfig>
): number {
  const delay = config.baseDelayMs * (config.multiplier ** (attempt - 1))
  return Math.min(delay, config.maxDelayMs)
}

/**
 * Sleep for a given duration
 */
async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * Execute a function with automatic retry on transient failures
 *
 * @param fn - Function to execute
 * @param config - Retry configuration
 * @returns Retry result with value or error
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: RetryConfig = {}
): Promise<RetryResult<T>> {
  const fullConfig: Required<RetryConfig> = {
    ...DEFAULT_RETRY_CONFIG,
    ...config,
  }

  let lastError: Error | null = null

  // Sequential retry with backoff is intentional - must wait between attempts
  for (let attempt = 1; attempt <= fullConfig.maxAttempts; attempt++) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const value = await fn()
      return {
        attempts: attempt,
        error: null,
        success: true,
        value,
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))

      // Check if error is transient
      if (!isTransientError(error)) {
        logger.warn(
          { attempt, code: (error as FulcrumError).code, error: lastError.message },
          'Permanent error - not retrying'
        )
        return {
          attempts: attempt,
          error: lastError,
          success: false,
          value: null,
        }
      }

      // Check if we have more attempts
      if (attempt < fullConfig.maxAttempts) {
        const delay = calculateDelay(attempt, fullConfig)
        logger.info(
          { attempt, delayMs: delay, error: lastError.message, maxAttempts: fullConfig.maxAttempts },
          'Transient error - retrying with backoff'
        )
        // eslint-disable-next-line no-await-in-loop
        await sleep(delay)
      } else {
        logger.warn(
          { attempt, error: lastError.message, maxAttempts: fullConfig.maxAttempts },
          'Max retry attempts reached'
        )
      }
    }
  }

  return {
    attempts: fullConfig.maxAttempts,
    error: lastError,
    success: false,
    value: null,
  }
}

/**
 * Create a retry wrapper with custom configuration
 */
export function createRetryWrapper(config: RetryConfig = {}) {
  return <T>(fn: () => Promise<T>) => withRetry(fn, config)
}

/**
 * Maximum recovery time in milliseconds (NFR12: 5 minutes)
 */
export const MAX_RECOVERY_TIME_MS = 5 * 60 * 1000

/**
 * Check if total retry time would exceed NFR12 limit
 */
export function wouldExceedRecoveryLimit(
  attempt: number,
  config: Required<RetryConfig>,
  elapsedMs: number
): boolean {
  const nextDelay = calculateDelay(attempt, config)
  return elapsedMs + nextDelay > MAX_RECOVERY_TIME_MS
}
