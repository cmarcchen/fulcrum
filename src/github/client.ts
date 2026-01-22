/**
 * GitHub API client factory
 * Creates authenticated Octokit client using gh CLI tokens
 */

import { Octokit } from '@octokit/rest'

import { getLogger } from '../core/logger.js'
import { getAuthToken } from './auth.js'

/**
 * Default API base URL for GitHub.com
 */
const GITHUB_API_URL = 'https://api.github.com'

/**
 * Create an authenticated Octokit client
 *
 * @param host - GitHub host (default: github.com)
 * @returns Authenticated Octokit instance
 */
export async function createGitHubClient(host: string = 'github.com'): Promise<Octokit> {
  const logger = getLogger()

  logger.debug({ host }, 'Creating GitHub API client')

  // Get auth token from gh CLI
  const token = await getAuthToken(host)

  // Determine base URL (for GitHub Enterprise support)
  const baseUrl = host === 'github.com'
    ? GITHUB_API_URL
    : `https://${host}/api/v3`

  const client = new Octokit({
    auth: token,
    baseUrl,
    userAgent: 'fulcrum-cli',
  })

  logger.debug({ baseUrl, host }, 'GitHub API client created')

  return client
}

/**
 * Retry configuration for rate limiting
 */
export interface RetryConfig {
  baseDelayMs: number
  maxAttempts: number
  maxDelayMs: number
}

/**
 * Default retry configuration
 */
export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  baseDelayMs: 1000,
  maxAttempts: 5,
  maxDelayMs: 30_000,
}

/**
 * Calculate exponential backoff delay
 *
 * @param attempt - Current attempt number (0-indexed)
 * @param config - Retry configuration
 * @returns Delay in milliseconds
 */
export function calculateBackoffDelay(
  attempt: number,
  config: RetryConfig = DEFAULT_RETRY_CONFIG
): number {
  // 2^attempt * baseDelay, capped at maxDelay
  const delay = Math.min(
    config.baseDelayMs * 2**attempt,
    config.maxDelayMs
  )

  // Add jitter (±10%) to prevent thundering herd
  const jitter = delay * 0.1 * (Math.random() * 2 - 1)

  return Math.floor(delay + jitter)
}

/**
 * Execute a function with exponential backoff retry
 *
 * @param fn - Function to execute
 * @param config - Retry configuration
 * @returns Result of the function
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: RetryConfig = DEFAULT_RETRY_CONFIG
): Promise<T> {
  const logger = getLogger()
  let lastError: Error | undefined

  for (let attempt = 0; attempt < config.maxAttempts; attempt++) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await fn()
    } catch (error) {
      lastError = error as Error

      // Check if it's a rate limit error (HTTP 403 or 429)
      const isRateLimit =
        (error as { status?: number }).status === 403 ||
        (error as { status?: number }).status === 429

      if (!isRateLimit || attempt === config.maxAttempts - 1) {
        throw error
      }

      const delay = calculateBackoffDelay(attempt, config)
      logger.warn(
        { attempt: attempt + 1, delay, maxAttempts: config.maxAttempts },
        'Rate limited, retrying with backoff'
      )

      // eslint-disable-next-line no-await-in-loop
      await sleep(delay)
    }
  }

  throw lastError
}

/**
 * Sleep for a specified duration
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}
