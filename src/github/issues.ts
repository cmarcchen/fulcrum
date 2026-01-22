/**
 * GitHub issue discovery module
 * Fetches and filters issues from a repository
 */

import type { Octokit } from '@octokit/rest'

import { GitHubError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createGitHubClient, withRetry } from './client.js'

/**
 * Simplified issue structure for Fulcrum
 */
export interface Issue {
  body: null | string
  hasAcceptanceCriteria: boolean
  id: number
  isActionable: boolean
  labels: string[]
  number: number
  title: string
  url: string
}

/**
 * Issue discovery result
 */
export interface IssueDiscoveryResult {
  actionableCount: number
  issues: Issue[]
  skippedCount: number
  totalCount: number
  warnings: string[]
}

/**
 * Minimum body length for an issue to be considered actionable
 */
const MIN_BODY_LENGTH = 50

/**
 * Patterns that indicate acceptance criteria
 */
const AC_PATTERNS = [
  /acceptance\s*criteria/i,
  /\bAC\b/,
  /\bgiven\b.*\bwhen\b.*\bthen\b/is,
  /\[ \]/,  // Checkbox
  /- \[ \]/, // Checkbox in list
  /requirements?:/i,
  /expected\s*behavior/i,
  /expected\s*result/i,
]

/**
 * Labels that indicate an issue should be skipped
 */
const SKIP_LABELS = new Set([
  'blocked',
  'discussion',
  'duplicate',
  'fulcrum:claimed',  // Already claimed by a worker
  'invalid',
  'question',
  'wontfix',
])

/**
 * Check if issue body contains acceptance criteria
 */
function hasAcceptanceCriteria(body: null | string): boolean {
  if (!body) return false
  return AC_PATTERNS.some((pattern) => pattern.test(body))
}

/**
 * Check if an issue is actionable
 * An issue is actionable if:
 * - It has a description with sufficient detail
 * - It's not labeled with skip labels
 */
function isIssueActionable(
  body: null | string,
  labels: string[]
): boolean {
  // Skip if has skip labels
  const hasSkipLabel = labels.some((label) =>
    SKIP_LABELS.has(label.toLowerCase())
  )
  if (hasSkipLabel) return false

  // Skip if no body or body is too short
  if (!body || body.trim().length < MIN_BODY_LENGTH) return false

  return true
}

/**
 * Convert GitHub API issue to our Issue type
 */
function toIssue(
  apiIssue: {
    body?: null | string
    html_url: string
    id: number
    labels: Array<string | { name?: string }>
    number: number
    title: string
  }
): Issue {
  const body = apiIssue.body ?? null
  const labels = apiIssue.labels
    .map((l) => (typeof l === 'string' ? l : l.name ?? ''))
    .filter(Boolean)

  return {
    body,
    hasAcceptanceCriteria: hasAcceptanceCriteria(body),
    id: apiIssue.id,
    isActionable: isIssueActionable(body, labels),
    labels,
    number: apiIssue.number,
    title: apiIssue.title,
    url: apiIssue.html_url,
  }
}

/**
 * Fetch open issues from a repository
 *
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param options - Fetch options
 * @returns Issue discovery result
 */
export async function discoverIssues(
  owner: string,
  repo: string,
  options: {
    client?: Octokit
    host?: string
    maxIssues?: number
  } = {}
): Promise<IssueDiscoveryResult> {
  const logger = getLogger()
  const { host = 'github.com', maxIssues = 100 } = options

  logger.info({ owner, repo }, 'Discovering issues')

  // Create client if not provided
  const client = options.client ?? await createGitHubClient(host)

  const issues: Issue[] = []
  const warnings: string[] = []
  let page = 1
  const perPage = 30

  try {
    // Fetch issues with pagination
    while (issues.length < maxIssues) {
      // eslint-disable-next-line no-await-in-loop
      const response = await withRetry(async () =>
        client.issues.listForRepo({
          direction: 'asc',
          owner,
          page,
          // eslint-disable-next-line camelcase
          per_page: perPage,
          repo,
          sort: 'created',
          state: 'open',
        })
      )

      if (response.data.length === 0) break

      for (const apiIssue of response.data) {
        // Skip pull requests (they show up in issues API)
        if ('pull_request' in apiIssue && apiIssue.pull_request) continue

        const issue = toIssue(apiIssue)
        issues.push(issue)

        // Generate warnings for non-actionable issues
        if (!issue.isActionable) {
          if (!issue.body || issue.body.trim().length < MIN_BODY_LENGTH) {
            warnings.push(`#${issue.number}: Missing or insufficient description`)
          } else if (issue.labels.some((l) => SKIP_LABELS.has(l.toLowerCase()))) {
            warnings.push(`#${issue.number}: Has skip label (${issue.labels.join(', ')})`)
          }
        } else if (!issue.hasAcceptanceCriteria) {
          warnings.push(`#${issue.number}: No clear acceptance criteria`)
        }

        if (issues.length >= maxIssues) break
      }

      page++

      // Safety: don't fetch more than 10 pages
      if (page > 10) break
    }
  } catch (error) {
    // Handle specific GitHub errors
    const {status} = (error as { status?: number })

    if (status === 404) {
      throw new GitHubError(
        'REPO_NOT_FOUND',
        `Repository ${owner}/${repo} not found`,
        'Verify the repository URL and your access permissions'
      )
    }

    if (status === 403) {
      throw new GitHubError(
        'PERMISSION_DENIED',
        `Access denied to ${owner}/${repo}`,
        'Ensure you have read access to the repository'
      )
    }

    throw new GitHubError(
      'API_ERROR',
      `Failed to fetch issues: ${(error as Error).message}`,
      'Check your network connection and try again'
    )
  }

  const actionableIssues = issues.filter((i) => i.isActionable)

  logger.info(
    {
      actionableCount: actionableIssues.length,
      owner,
      repo,
      totalCount: issues.length,
      warningCount: warnings.length,
    },
    'Issue discovery complete'
  )

  return {
    actionableCount: actionableIssues.length,
    issues,
    skippedCount: issues.length - actionableIssues.length,
    totalCount: issues.length,
    warnings,
  }
}

/**
 * Get actionable issues only
 */
export async function getActionableIssues(
  owner: string,
  repo: string,
  options: {
    client?: Octokit
    host?: string
    maxIssues?: number
  } = {}
): Promise<Issue[]> {
  const result = await discoverIssues(owner, repo, options)
  return result.issues.filter((i) => i.isActionable)
}
