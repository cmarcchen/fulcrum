/**
 * GitHub URL parsing utilities
 * Extracts owner and repository name from various GitHub URL formats
 */

import { ConfigError } from '../core/errors.js'

/**
 * Parsed GitHub repository information
 */
export interface GitHubRepo {
  host: string
  owner: string
  repo: string
}

/**
 * Supported GitHub URL patterns:
 * - https://github.com/owner/repo
 * - https://github.com/owner/repo.git
 * - git@github.com:owner/repo.git
 * - github.com/owner/repo
 * - owner/repo (short form)
 * - https://github.enterprise.com/owner/repo (enterprise)
 */
const URL_PATTERNS = [
  // HTTPS URLs: https://github.com/owner/repo or https://github.com/owner/repo.git
  /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  // SSH URLs: git@github.com:owner/repo.git
  /^git@([^:]+):([^/]+)\/([^/]+?)(?:\.git)?$/,
  // Short domain: github.com/owner/repo
  /^([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/,
  // Shortest form: owner/repo (assumes github.com)
  /^([^/]+)\/([^/]+?)(?:\.git)?$/,
]

/**
 * Parse a GitHub repository URL into owner and repo components
 *
 * @param url - The GitHub URL to parse
 * @returns Parsed repository information
 * @throws ConfigError if URL is invalid or cannot be parsed
 */
export function parseGitHubUrl(url: string): GitHubRepo {
  const trimmedUrl = url.trim()

  if (!trimmedUrl) {
    throw new ConfigError(
      'INVALID_CONFIG',
      'Repository URL cannot be empty',
      'Provide a valid GitHub repository URL, e.g., https://github.com/owner/repo'
    )
  }

  // Try HTTPS pattern
  const httpsMatch = trimmedUrl.match(URL_PATTERNS[0])
  if (httpsMatch) {
    return {
      host: httpsMatch[1],
      owner: httpsMatch[2],
      repo: httpsMatch[3],
    }
  }

  // Try SSH pattern
  const sshMatch = trimmedUrl.match(URL_PATTERNS[1])
  if (sshMatch) {
    return {
      host: sshMatch[1],
      owner: sshMatch[2],
      repo: sshMatch[3],
    }
  }

  // Try short domain pattern (github.com/owner/repo)
  const shortDomainMatch = trimmedUrl.match(URL_PATTERNS[2])
  if (shortDomainMatch && shortDomainMatch[1].includes('.')) {
    return {
      host: shortDomainMatch[1],
      owner: shortDomainMatch[2],
      repo: shortDomainMatch[3],
    }
  }

  // Try shortest form (owner/repo)
  const shortMatch = trimmedUrl.match(URL_PATTERNS[3])
  if (shortMatch && !shortMatch[1].includes('.')) {
    return {
      host: 'github.com',
      owner: shortMatch[1],
      repo: shortMatch[2],
    }
  }

  throw new ConfigError(
    'INVALID_CONFIG',
    `Invalid GitHub repository URL: ${trimmedUrl}`,
    'Use format: https://github.com/owner/repo or owner/repo'
  )
}

/**
 * Format repository info as a display string
 */
export function formatRepoDisplay(repo: GitHubRepo): string {
  return `${repo.owner}/${repo.repo}`
}

/**
 * Format repository info as full URL
 */
export function formatRepoUrl(repo: GitHubRepo): string {
  return `https://${repo.host}/${repo.owner}/${repo.repo}`
}
