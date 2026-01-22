import { Command, Flags } from '@oclif/core'

import { ConfigError, TaskError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter } from '../core/output.js'

/**
 * Graceful shutdown timeout (30 seconds)
 */
export const GRACEFUL_TIMEOUT_MS = 30_000

/**
 * Stop result structure
 */
export interface StopResult {
  branchPushed: boolean
  stoppedAt: string
  stoppedTaskIds: number[]
  success: boolean
  type: 'fleet' | 'task'
}

export default class Stop extends Command {
  static description = 'Stop a specific task or the entire fleet'
  static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> --task 123',
    '<%= config.bin %> <%= command.id %> --json',
  ]
  static flags = {
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
    task: Flags.string({
      char: 't',
      description: 'Stop only the specified task (issue number)',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { flags } = await this.parse(Stop)
    const formatter = createFormatter(this.log.bind(this), flags.json)

    try {
      // Load configuration
      const { loadConfig } = await import('../core/config.js')
      loadConfig() // Verify initialized

      let result: StopResult

      if (flags.task) {
        const taskId = Number.parseInt(flags.task, 10)

        if (Number.isNaN(taskId) || taskId <= 0) {
          throw new TaskError('NOT_FOUND', `Invalid task ID: ${flags.task}`)
        }

        logger.debug({ taskId }, 'Stopping specific task')
        result = await stopTask(taskId)
      } else {
        logger.debug('Stopping entire fleet')
        result = await stopFleet()
      }

      logger.info(
        { stoppedTaskIds: result.stoppedTaskIds, type: result.type },
        'Stop completed'
      )

      // Output results
      if (flags.json) {
        formatter.data({
          branchPushed: result.branchPushed,
          stoppedAt: result.stoppedAt,
          stoppedTaskIds: result.stoppedTaskIds,
          success: result.success,
          type: result.type,
        })
      } else if (result.type === 'fleet') {
        formatter.success('Fleet stopped')
        if (result.stoppedTaskIds.length > 0) {
          formatter.info(`  Tasks stopped: ${result.stoppedTaskIds.join(', ')}`)
        }

        if (result.branchPushed) {
          formatter.info('  In-progress work preserved (branch pushed)')
        }
      } else {
        formatter.success(`Task #${result.stoppedTaskIds[0]} stopped`)
        if (result.branchPushed) {
          formatter.info('  In-progress work preserved (branch pushed)')
        }
      }
    } catch (error) {
      if (error instanceof ConfigError || error instanceof TaskError) {
        formatter.error(error.message, { hint: error.hint })
      } else {
        const message = error instanceof Error ? error.message : 'Unknown error'
        formatter.error(`Failed to stop: ${message}`)
      }

      this.exit(1)
    }
  }
}

/**
 * State file data structure
 */
interface StateFileData {
  activeTask?: {
    issueNumber: number
    pid?: number
  }
  state?: string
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
 * Push current branch to preserve work
 */
async function pushCurrentBranch(): Promise<boolean> {
  const { runProcess } = await import('../core/process.js')

  try {
    // Get current branch
    const branchResult = await runProcess('git', {
      args: ['rev-parse', '--abbrev-ref', 'HEAD'],
    })

    if (branchResult.exitCode !== 0) {
      return false
    }

    const branch = branchResult.stdout.trim()

    // Only push fulcrum branches
    if (!branch.startsWith('fulcrum/')) {
      return false
    }

    // Push to origin
    const pushResult = await runProcess('git', {
      args: ['push', '-u', 'origin', branch],
    })

    return pushResult.exitCode === 0
  } catch {
    return false
  }
}

/**
 * Gracefully terminate a process
 */
async function terminateProcess(pid: number): Promise<boolean> {
  const logger = getLogger()

  try {
    // Send SIGTERM first
    process.kill(pid, 'SIGTERM')
    logger.debug({ pid }, 'Sent SIGTERM to process')

    // Wait for graceful shutdown
    await new Promise((resolve) => {
      setTimeout(resolve, GRACEFUL_TIMEOUT_MS)
    })

    // Check if process is still running
    try {
      process.kill(pid, 0) // Signal 0 checks if process exists
      // Process still running, send SIGKILL
      process.kill(pid, 'SIGKILL')
      logger.debug({ pid }, 'Sent SIGKILL to process')
    } catch {
      // Process already terminated
    }

    return true
  } catch (error) {
    logger.warn({ error, pid }, 'Failed to terminate process')
    return false
  }
}

/**
 * Stop a specific task
 */
async function stopTask(taskId: number): Promise<StopResult> {
  const logger = getLogger()
  const stateData = await readStateFile()

  // Check if task is the active task
  if (stateData.activeTask?.issueNumber !== taskId) {
    throw new TaskError(
      'NOT_FOUND',
      `Task #${taskId} is not currently active`,
      'Use `fulcrum status` to see the current task'
    )
  }

  // Push current work before stopping
  const branchPushed = await pushCurrentBranch()

  // Terminate the process if we have a PID
  if (stateData.activeTask?.pid) {
    await terminateProcess(stateData.activeTask.pid)
  }

  // Update state
  await writeStateFile({
    ...stateData,
    activeTask: undefined,
    state: 'idle',
  })

  logger.info({ branchPushed, taskId }, 'Task stopped')

  return {
    branchPushed,
    stoppedAt: new Date().toISOString(),
    stoppedTaskIds: [taskId],
    success: true,
    type: 'task',
  }
}

/**
 * Stop the entire fleet
 */
async function stopFleet(): Promise<StopResult> {
  const logger = getLogger()
  const stateData = await readStateFile()
  const stoppedTaskIds: number[] = []

  // Push current work before stopping
  let branchPushed = false

  if (stateData.activeTask) {
    branchPushed = await pushCurrentBranch()
    stoppedTaskIds.push(stateData.activeTask.issueNumber)

    // Terminate the process if we have a PID
    if (stateData.activeTask.pid) {
      await terminateProcess(stateData.activeTask.pid)
    }
  }

  // Update state
  await writeStateFile({
    ...stateData,
    activeTask: undefined,
    state: 'idle',
  })

  logger.info({ branchPushed, stoppedTaskIds }, 'Fleet stopped')

  return {
    branchPushed,
    stoppedAt: new Date().toISOString(),
    stoppedTaskIds,
    success: true,
    type: 'fleet',
  }
}
