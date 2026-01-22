import { Args, Command, Flags } from '@oclif/core'

import type { FailedTaskInfo } from './status.js'

import { ConfigError, TaskError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter } from '../core/output.js'

/**
 * Maximum retry attempts per task
 */
export const MAX_RETRY_ATTEMPTS = 3

/**
 * Retry result structure
 */
export interface RetryResult {
  branchName: null | string
  issueNumber: number
  retryCount: number
  success: boolean
}

export default class Retry extends Command {
  static args = {
    taskId: Args.string({
      description: 'Issue number of the task to retry',
      required: true,
    }),
  }
  static description = 'Retry a failed task'
  static examples = [
    '<%= config.bin %> <%= command.id %> 123',
    '<%= config.bin %> <%= command.id %> 123 --json',
  ]
  static flags = {
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { args, flags } = await this.parse(Retry)
    const formatter = createFormatter(this.log.bind(this), flags.json)

    try {
      // Load configuration
      const { loadConfig } = await import('../core/config.js')
      loadConfig() // Verify initialized

      const issueNumber = Number.parseInt(args.taskId, 10)

      if (Number.isNaN(issueNumber) || issueNumber <= 0) {
        throw new TaskError('NOT_FOUND', `Invalid task ID: ${args.taskId}`)
      }

      logger.debug({ issueNumber }, 'Attempting to retry task')

      // Check if task exists in failed tasks
      const stateData = await readStateFile()
      const failedTask = stateData.failedTasks?.find(
        (t: FailedTaskInfo) => t.issueNumber === issueNumber
      )

      if (!failedTask) {
        throw new TaskError(
          'NOT_FOUND',
          `Task #${issueNumber} not found in failed tasks`,
          'Use `fulcrum status` to see failed tasks'
        )
      }

      // Check retry count
      const retryCount = (stateData.retryCounts?.[issueNumber] ?? 0) + 1

      if (retryCount > MAX_RETRY_ATTEMPTS) {
        throw new TaskError(
          'INVALID_STATE',
          `Task #${issueNumber} has exceeded maximum retry attempts (${MAX_RETRY_ATTEMPTS})`,
          'Consider investigating the issue manually'
        )
      }

      // Queue task for retry
      const result = await queueTaskForRetry(issueNumber, retryCount, stateData)

      logger.info(
        { branchName: result.branchName, issueNumber, retryCount },
        'Task queued for retry'
      )

      // Output results
      if (flags.json) {
        formatter.data({
          branchName: result.branchName,
          issueNumber: result.issueNumber,
          retryCount: result.retryCount,
          success: result.success,
        })
      } else {
        formatter.success(`Task #${issueNumber} queued for retry (attempt ${retryCount}/${MAX_RETRY_ATTEMPTS})`)
        if (result.branchName) {
          formatter.info(`  Branch: ${result.branchName}`)
        }
      }
    } catch (error) {
      if (error instanceof ConfigError || error instanceof TaskError) {
        formatter.error(error.message, { hint: error.hint })
      } else {
        const message = error instanceof Error ? error.message : 'Unknown error'
        formatter.error(`Failed to retry task: ${message}`)
      }

      this.exit(1)
    }
  }
}

/**
 * State file data structure
 */
interface StateFileData {
  failedTasks?: FailedTaskInfo[]
  pendingRetries?: number[]
  retryCounts?: Record<number, number>
}

/**
 * Read state file
 */
async function readStateFile(): Promise<StateFileData> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const stateFile = join(process.cwd(), '.fulcrum', 'state.json')

  try {
    const content = await readFile(stateFile, 'utf8')
    return JSON.parse(content) as StateFileData
  } catch {
    return {}
  }
}

/**
 * Write state file
 */
async function writeStateFile(data: StateFileData): Promise<void> {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const stateDir = join(process.cwd(), '.fulcrum')
  const stateFile = join(stateDir, 'state.json')

  await mkdir(stateDir, { recursive: true })
  await writeFile(stateFile, JSON.stringify(data, null, 2))
}

/**
 * Check if a branch exists for the issue
 */
async function getExistingBranch(issueNumber: number): Promise<null | string> {
  const { runProcess } = await import('../core/process.js')

  const branchName = `fulcrum/issue-${issueNumber}`

  try {
    const result = await runProcess('git', {
      args: ['rev-parse', '--verify', `refs/heads/${branchName}`],
    })
    return result.exitCode === 0 ? branchName : null
  } catch {
    return null
  }
}

/**
 * Queue a task for retry
 */
async function queueTaskForRetry(
  issueNumber: number,
  retryCount: number,
  stateData: StateFileData
): Promise<RetryResult> {
  // Remove from failed tasks
  const failedTasks = stateData.failedTasks?.filter(
    (t: FailedTaskInfo) => t.issueNumber !== issueNumber
  ) ?? []

  // Add to pending retries
  const pendingRetries = stateData.pendingRetries ?? []
  if (!pendingRetries.includes(issueNumber)) {
    pendingRetries.push(issueNumber)
  }

  // Update retry counts
  const retryCounts = stateData.retryCounts ?? {}
  retryCounts[issueNumber] = retryCount

  // Check for existing branch
  const branchName = await getExistingBranch(issueNumber)

  // Write updated state
  await writeStateFile({
    ...stateData,
    failedTasks,
    pendingRetries,
    retryCounts,
  })

  return {
    branchName,
    issueNumber,
    retryCount,
    success: true,
  }
}
