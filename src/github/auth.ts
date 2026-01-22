/**
 * GitHub authentication module
 * Delegates authentication to the gh CLI tool
 * Never stores tokens - retrieves them on demand from gh CLI
 */

import { GitHubError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { runProcess } from '../core/process.js'

/**
 * Authentication status result
 */
export interface AuthStatus {
  authenticated: boolean
  host: string
  scopes: string[]
  username: string
}

/**
 * Check if gh CLI is installed and available
 *
 * @returns true if gh CLI is available
 */
export async function isGhCliInstalled(): Promise<boolean> {
  const logger = getLogger()

  try {
    const result = await runProcess('gh', { args: ['--version'] })
    logger.debug({ exitCode: result.exitCode }, 'Checked gh CLI availability')
    return result.exitCode === 0
  } catch {
    logger.debug('gh CLI not found')
    return false
  }
}

/**
 * Check GitHub authentication status via gh CLI
 *
 * @param host - GitHub host (default: github.com)
 * @returns Authentication status
 * @throws GitHubError if not authenticated or gh CLI not available
 */
export async function checkAuth(host: string = 'github.com'): Promise<AuthStatus> {
  const logger = getLogger()

  // First check if gh CLI is installed
  const ghInstalled = await isGhCliInstalled()
  if (!ghInstalled) {
    throw new GitHubError(
      'AUTH_FAILED',
      'GitHub CLI (gh) is not installed',
      "Install gh CLI from https://cli.github.com/ and run 'gh auth login'"
    )
  }

  logger.debug({ host }, 'Checking GitHub authentication')

  // Run gh auth status to check authentication
  const result = await runProcess('gh', {
    args: ['auth', 'status', '--hostname', host],
  })

  if (result.exitCode !== 0) {
    // Parse the error output to provide helpful message
    const output = result.stderr || result.stdout

    if (output.includes('not logged in')) {
      throw new GitHubError(
        'AUTH_FAILED',
        `Not authenticated with GitHub (${host})`,
        "Run 'gh auth login' to authenticate"
      )
    }

    throw new GitHubError(
      'AUTH_FAILED',
      `GitHub authentication check failed: ${output.trim()}`,
      "Run 'gh auth login' to authenticate"
    )
  }

  // Parse the successful output to extract user info
  // Example output: "✓ Logged in to github.com as username (oauth_token)"
  const output = result.stdout || result.stderr
  const usernameMatch = output.match(/Logged in to [^\s]+ as (\S+)/)
  const username = usernameMatch?.[1] ?? 'unknown'

  // Extract scopes if available
  const scopesMatch = output.match(/Token scopes: ([^\n]+)/)
  const scopes = scopesMatch?.[1]?.split(',').map((s) => s.trim()) ?? []

  logger.info({ host, username }, 'GitHub authentication verified')

  return {
    authenticated: true,
    host,
    scopes,
    username,
  }
}

/**
 * Get GitHub authentication token via gh CLI
 * Token is retrieved on-demand and never stored
 *
 * @param host - GitHub host (default: github.com)
 * @returns Authentication token
 * @throws GitHubError if not authenticated or token retrieval fails
 */
export async function getAuthToken(host: string = 'github.com'): Promise<string> {
  const logger = getLogger()

  // First verify authentication
  await checkAuth(host)

  logger.debug({ host }, 'Retrieving auth token')

  // Get token using gh auth token
  const result = await runProcess('gh', {
    args: ['auth', 'token', '--hostname', host],
  })

  if (result.exitCode !== 0) {
    throw new GitHubError(
      'AUTH_FAILED',
      'Failed to retrieve authentication token',
      "Run 'gh auth login' to re-authenticate"
    )
  }

  const token = result.stdout.trim()

  if (!token) {
    throw new GitHubError(
      'AUTH_FAILED',
      'No authentication token available',
      "Run 'gh auth login' to authenticate"
    )
  }

  // Log that we got a token, but NEVER log the token itself
  logger.debug({ host, tokenLength: token.length }, 'Retrieved auth token')

  return token
}

/**
 * Ensure user is authenticated before proceeding
 * Throws descriptive error if not authenticated
 *
 * @param host - GitHub host (default: github.com)
 * @throws GitHubError if not authenticated
 */
export async function ensureAuthenticated(host: string = 'github.com'): Promise<void> {
  await checkAuth(host)
}
