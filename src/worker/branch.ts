/**
 * Branch creation module for worker task execution
 * Creates feature branches for claimed issues
 */

import { GitHubError, TaskError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { runProcess } from '../core/process.js'

/**
 * Prefix for Fulcrum feature branches
 */
export const BRANCH_PREFIX = 'fulcrum/issue-'

/**
 * Result of branch creation
 */
export interface BranchResult {
  branchName: string
  created: boolean
  fromBranch: string
  issueNumber: number
  pushed: boolean
}

/**
 * Options for branch creation
 */
export interface BranchOptions {
  cwd?: string
  push?: boolean
}

/**
 * Get the default branch name for a repository (main or master)
 *
 * @param cwd - Working directory
 * @returns Default branch name
 */
export async function getDefaultBranch(cwd?: string): Promise<string> {
  const logger = getLogger()

  logger.debug({ cwd }, 'Detecting default branch')

  // Try to get default branch from remote
  const result = await runProcess('git', {
    args: ['symbolic-ref', 'refs/remotes/origin/HEAD', '--short'],
    cwd,
  })

  if (result.exitCode === 0 && result.stdout.trim()) {
    const branch = result.stdout.trim().replace('origin/', '')
    logger.debug({ branch }, 'Default branch detected from remote')
    return branch
  }

  // Fallback: check if main exists, otherwise master
  const mainCheck = await runProcess('git', {
    args: ['rev-parse', '--verify', 'refs/heads/main'],
    cwd,
  })

  if (mainCheck.exitCode === 0) {
    logger.debug('Fallback: using main branch')
    return 'main'
  }

  const masterCheck = await runProcess('git', {
    args: ['rev-parse', '--verify', 'refs/heads/master'],
    cwd,
  })

  if (masterCheck.exitCode === 0) {
    logger.debug('Fallback: using master branch')
    return 'master'
  }

  throw new GitHubError(
    'API_ERROR',
    'Could not determine default branch',
    'Ensure the repository has a main or master branch'
  )
}

/**
 * Check if a branch exists locally
 *
 * @param branchName - Branch name to check
 * @param cwd - Working directory
 * @returns true if branch exists
 */
export async function branchExists(
  branchName: string,
  cwd?: string
): Promise<boolean> {
  const result = await runProcess('git', {
    args: ['rev-parse', '--verify', `refs/heads/${branchName}`],
    cwd,
  })

  return result.exitCode === 0
}

/**
 * Generate a unique branch name for an issue
 * Appends timestamp if branch already exists
 *
 * @param issueNumber - Issue number
 * @param cwd - Working directory
 * @returns Unique branch name
 */
export async function generateBranchName(
  issueNumber: number,
  cwd?: string
): Promise<string> {
  const baseName = `${BRANCH_PREFIX}${issueNumber}`

  // Check if base name is available
  if (!(await branchExists(baseName, cwd))) {
    return baseName
  }

  // Add timestamp suffix for uniqueness
  const timestamp = Date.now()
  const uniqueName = `${baseName}-${timestamp}`

  getLogger().info(
    { baseName, issueNumber, uniqueName },
    'Branch name conflict, using timestamp suffix'
  )

  return uniqueName
}

/**
 * Fetch latest changes from remote
 *
 * @param cwd - Working directory
 */
export async function fetchRemote(cwd?: string): Promise<void> {
  const logger = getLogger()

  logger.debug({ cwd }, 'Fetching remote changes')

  const result = await runProcess('git', {
    args: ['fetch', 'origin'],
    cwd,
  })

  if (result.exitCode !== 0) {
    throw new GitHubError(
      'API_ERROR',
      `Failed to fetch from remote: ${result.stderr}`,
      'Check your network connection and repository access'
    )
  }
}

/**
 * Create a feature branch for an issue
 *
 * @param issueNumber - Issue number
 * @param options - Branch creation options
 * @returns Branch creation result
 */
export async function createFeatureBranch(
  issueNumber: number,
  options: BranchOptions = {}
): Promise<BranchResult> {
  const logger = getLogger()
  const { cwd, push = true } = options

  logger.info({ issueNumber }, 'Creating feature branch')

  // Fetch latest changes
  await fetchRemote(cwd)

  // Get default branch
  const defaultBranch = await getDefaultBranch(cwd)

  // Generate unique branch name
  const branchName = await generateBranchName(issueNumber, cwd)

  logger.info(
    { branchName, defaultBranch, issueNumber },
    'Creating branch from default'
  )

  // Create branch from default branch
  const createResult = await runProcess('git', {
    args: ['checkout', '-b', branchName, `origin/${defaultBranch}`],
    cwd,
  })

  if (createResult.exitCode !== 0) {
    throw new TaskError(
      'BRANCH_FAILED',
      `Failed to create branch ${branchName}: ${createResult.stderr}`,
      'Ensure the repository is in a clean state'
    )
  }

  logger.info({ branchName }, 'Feature branch created locally')

  let pushed = false

  // Push to remote if requested
  if (push) {
    const pushResult = await runProcess('git', {
      args: ['push', '-u', 'origin', branchName],
      cwd,
    })

    if (pushResult.exitCode === 0) {
      pushed = true
      logger.info({ branchName }, 'Feature branch pushed to remote')
    } else {
      logger.warn(
        { branchName, stderr: pushResult.stderr },
        'Failed to push branch to remote'
      )
      // Don't throw - branch was created locally, push can be retried
    }
  }

  return {
    branchName,
    created: true,
    fromBranch: defaultBranch,
    issueNumber,
    pushed,
  }
}

/**
 * Switch to an existing branch
 *
 * @param branchName - Branch to switch to
 * @param cwd - Working directory
 */
export async function checkoutBranch(
  branchName: string,
  cwd?: string
): Promise<void> {
  const logger = getLogger()

  logger.debug({ branchName }, 'Switching to branch')

  const result = await runProcess('git', {
    args: ['checkout', branchName],
    cwd,
  })

  if (result.exitCode !== 0) {
    throw new TaskError(
      'BRANCH_FAILED',
      `Failed to checkout branch ${branchName}: ${result.stderr}`,
      'Ensure the branch exists and working directory is clean'
    )
  }
}

/**
 * Get the current branch name
 *
 * @param cwd - Working directory
 * @returns Current branch name
 */
export async function getCurrentBranch(cwd?: string): Promise<string> {
  const result = await runProcess('git', {
    args: ['rev-parse', '--abbrev-ref', 'HEAD'],
    cwd,
  })

  if (result.exitCode !== 0) {
    throw new TaskError(
      'BRANCH_FAILED',
      'Failed to get current branch',
      'Ensure you are in a git repository'
    )
  }

  return result.stdout.trim()
}

/**
 * Check if there are uncommitted changes
 *
 * @param cwd - Working directory
 * @returns true if working directory is dirty
 */
export async function hasUncommittedChanges(cwd?: string): Promise<boolean> {
  const result = await runProcess('git', {
    args: ['status', '--porcelain'],
    cwd,
  })

  return result.stdout.trim().length > 0
}

/**
 * Push current branch to remote
 *
 * @param branchName - Branch name to push
 * @param cwd - Working directory
 * @returns true if push succeeded
 */
export async function pushBranch(
  branchName: string,
  cwd?: string
): Promise<boolean> {
  const logger = getLogger()

  logger.debug({ branchName, cwd }, 'Pushing branch to remote')

  const result = await runProcess('git', {
    args: ['push', 'origin', branchName],
    cwd,
  })

  if (result.exitCode === 0) {
    logger.info({ branchName }, 'Branch pushed to remote successfully')
    return true
  }

  logger.warn(
    { branchName, exitCode: result.exitCode, stderr: result.stderr },
    'Failed to push branch to remote'
  )
  return false
}

/**
 * Delete a branch locally and optionally from remote
 *
 * @param branchName - Branch to delete
 * @param options - Options including cwd and remote deletion
 */
export async function deleteBranch(
  branchName: string,
  options: { cwd?: string; remote?: boolean } = {}
): Promise<void> {
  const logger = getLogger()
  const { cwd, remote = false } = options

  logger.info({ branchName, remote }, 'Deleting branch')

  // Delete local branch
  const localResult = await runProcess('git', {
    args: ['branch', '-D', branchName],
    cwd,
  })

  if (localResult.exitCode !== 0 && !localResult.stderr.includes('not found')) {
    throw new TaskError(
      'BRANCH_FAILED',
      `Failed to delete local branch ${branchName}: ${localResult.stderr}`,
      'Ensure you are not on the branch being deleted'
    )
  }

  // Delete remote branch if requested
  if (remote) {
    const remoteResult = await runProcess('git', {
      args: ['push', 'origin', '--delete', branchName],
      cwd,
    })

    if (remoteResult.exitCode !== 0) {
      logger.warn(
        { branchName, stderr: remoteResult.stderr },
        'Failed to delete remote branch'
      )
    }
  }
}
