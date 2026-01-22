/**
 * Issue claiming module
 * Allows workers to claim issues to prevent duplicate work
 */

import type { Octokit } from '@octokit/rest'

import type { Issue } from '../github/issues.js'

import { GitHubError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createGitHubClient, withRetry } from '../github/client.js'

/**
 * Label used to mark issues as claimed by a worker
 */
export const CLAIM_LABEL = 'fulcrum:claimed'

/**
 * Label color for the claim label (orange/amber)
 */
const CLAIM_LABEL_COLOR = 'FFA500'

/**
 * Label description
 */
const CLAIM_LABEL_DESCRIPTION = 'Issue is being worked on by Fulcrum worker'

/**
 * Result of a claim attempt
 */
export interface ClaimResult {
  claimed: boolean
  issue: Issue
  reason?: string
}

/**
 * Ensure the claim label exists in the repository
 * Creates it if it doesn't exist
 *
 * @param client - Octokit client
 * @param owner - Repository owner
 * @param repo - Repository name
 */
export async function ensureClaimLabelExists(
  client: Octokit,
  owner: string,
  repo: string
): Promise<void> {
  const logger = getLogger()

  try {
    // Check if label exists
    await withRetry(async () =>
      client.issues.getLabel({
        name: CLAIM_LABEL,
        owner,
        repo,
      })
    )

    logger.debug({ label: CLAIM_LABEL, owner, repo }, 'Claim label exists')
  } catch (error) {
    // If 404, create the label
    if ((error as { status?: number }).status === 404) {
      logger.info({ label: CLAIM_LABEL, owner, repo }, 'Creating claim label')

      await withRetry(async () =>
        client.issues.createLabel({
          color: CLAIM_LABEL_COLOR,
          description: CLAIM_LABEL_DESCRIPTION,
          name: CLAIM_LABEL,
          owner,
          repo,
        })
      )

      logger.info({ label: CLAIM_LABEL, owner, repo }, 'Claim label created')
      return
    }

    throw error
  }
}

/**
 * Check if an issue is already claimed
 *
 * @param issue - Issue to check
 * @returns true if issue is claimed
 */
export function isIssueClaimed(issue: Issue): boolean {
  return issue.labels.some(
    (label) => label.toLowerCase() === CLAIM_LABEL.toLowerCase()
  )
}

/**
 * Claim an issue by adding the claim label
 *
 * @param client - Octokit client
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param issue - Issue to claim
 * @returns Claim result
 */
export async function claimIssue(
  client: Octokit,
  owner: string,
  repo: string,
  issue: Issue
): Promise<ClaimResult> {
  const logger = getLogger()

  logger.info(
    { issueNumber: issue.number, owner, repo },
    'Attempting to claim issue'
  )

  // Check if already claimed
  if (isIssueClaimed(issue)) {
    logger.warn(
      { issueNumber: issue.number },
      'Issue already claimed'
    )
    return {
      claimed: false,
      issue,
      reason: 'Issue is already claimed by another worker',
    }
  }

  try {
    // Ensure label exists first
    await ensureClaimLabelExists(client, owner, repo)

    // Add the claim label to the issue
    await withRetry(async () =>
      client.issues.addLabels({
        // eslint-disable-next-line camelcase
        issue_number: issue.number,
        labels: [CLAIM_LABEL],
        owner,
        repo,
      })
    )

    logger.info(
      { issueNumber: issue.number, owner, repo },
      'Issue claimed successfully'
    )

    // Return updated issue with the claim label
    return {
      claimed: true,
      issue: {
        ...issue,
        labels: [...issue.labels, CLAIM_LABEL],
      },
    }
  } catch (error) {
    const { status } = error as { status?: number }

    // Handle race condition - label was added by another worker
    if (status === 422) {
      logger.warn(
        { issueNumber: issue.number },
        'Race condition: issue claimed by another worker'
      )
      return {
        claimed: false,
        issue,
        reason: 'Issue was claimed by another worker (race condition)',
      }
    }

    // Permission denied
    if (status === 403) {
      throw new GitHubError(
        'PERMISSION_DENIED',
        `Cannot add labels to issue #${issue.number}`,
        'Ensure your GitHub token has write access to issues'
      )
    }

    throw new GitHubError(
      'API_ERROR',
      `Failed to claim issue #${issue.number}: ${(error as Error).message}`,
      'Check your network connection and try again'
    )
  }
}

/**
 * Release a claim on an issue by removing the claim label
 *
 * @param client - Octokit client
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param issueNumber - Issue number to release
 */
export async function releaseClaim(
  client: Octokit,
  owner: string,
  repo: string,
  issueNumber: number
): Promise<void> {
  const logger = getLogger()

  logger.info(
    { issueNumber, owner, repo },
    'Releasing claim on issue'
  )

  try {
    await withRetry(async () =>
      client.issues.removeLabel({
        // eslint-disable-next-line camelcase
        issue_number: issueNumber,
        name: CLAIM_LABEL,
        owner,
        repo,
      })
    )

    logger.info(
      { issueNumber, owner, repo },
      'Claim released successfully'
    )
  } catch (error) {
    // 404 means label wasn't on the issue - that's fine
    if ((error as { status?: number }).status === 404) {
      logger.debug(
        { issueNumber },
        'Claim label was not present on issue'
      )
      return
    }

    throw new GitHubError(
      'API_ERROR',
      `Failed to release claim on issue #${issueNumber}: ${(error as Error).message}`,
      'Check your network connection and try again'
    )
  }
}

/**
 * Claim the next available issue from a list
 * Handles race conditions by trying the next issue if claim fails
 *
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param issues - List of issues to try claiming
 * @param options - Options including client and host
 * @returns Claim result or null if no issues could be claimed
 */
export async function claimNextAvailableIssue(
  owner: string,
  repo: string,
  issues: Issue[],
  options: {
    client?: Octokit
    host?: string
  } = {}
): Promise<ClaimResult | null> {
  const logger = getLogger()
  const { host = 'github.com' } = options

  // Filter out already claimed issues
  const unclaimedIssues = issues.filter((issue) => !isIssueClaimed(issue))

  if (unclaimedIssues.length === 0) {
    logger.info('No unclaimed issues available')
    return null
  }

  logger.info(
    { count: unclaimedIssues.length },
    'Attempting to claim from available issues'
  )

  // Create client if not provided
  const client = options.client ?? await createGitHubClient(host)

  // Try to claim each issue in order until successful
  for (const issue of unclaimedIssues) {
    // eslint-disable-next-line no-await-in-loop
    const result = await claimIssue(client, owner, repo, issue)

    if (result.claimed) {
      return result
    }

    // Log the failure and try next issue
    logger.debug(
      { issueNumber: issue.number, reason: result.reason },
      'Could not claim issue, trying next'
    )
  }

  logger.warn('Could not claim any available issues')
  return null
}
