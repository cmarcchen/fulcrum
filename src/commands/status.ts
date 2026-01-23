import { Command, Flags } from '@oclif/core'

import type { WorkerState } from '../worker/worker.js'

import { ConfigError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter, formatDuration } from '../core/output.js'
import { getTrackingSummary } from '../github/tracking.js'
import { DEFAULT_TIMEBOX_MS } from '../worker/timebox.js'

/**
 * Failed task information
 */
export interface FailedTaskInfo {
  category: string
  code: string
  failedAt: string
  hint: string
  issueNumber: number
  message: string
}

/**
 * Skipped task information
 */
export interface SkippedTaskInfo {
  issueNumber: number
  reason: string
  skippedAt: string
}

/**
 * Fleet status information
 */
export interface FleetStatusInfo {
  activeTask: null | {
    durationMs: number
    isOvertime: boolean
    issueNumber: number
    overtimeMs: number
    remainingMs: number
    timeboxMs: number
  }
  failedTasks: FailedTaskInfo[]
  skippedTasks: SkippedTaskInfo[]
  state: WorkerState
  tasksCompleted: number
  totalCostUsd?: number
  totalInputTokens?: number
  totalOutputTokens?: number
}

/**
 * Status response structure
 */
export interface StatusResponse {
  fleet: FleetStatusInfo
  repository: string
  summary?: {
    accuracy: null | number
    avgDurationMs: null | number
    failCount: number
    mergedCount: number
    overtimeCount: number
    passCount: number
    totalPRs: number
  }
}

export default class Status extends Command {
  static description = 'View current fleet status and worker state'
static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> --summary',
    '<%= config.bin %> <%= command.id %> --json',
  ]
static flags = {
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
    summary: Flags.boolean({
      char: 's',
      default: false,
      description: 'Include completed work summary',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { flags } = await this.parse(Status)
    const formatter = createFormatter(this.log.bind(this), flags.json)
    const startTime = Date.now()

    try {
      // Load configuration
      const { loadConfig } = await import('../core/config.js')
      const config = loadConfig()
      const { host, owner, repo } = config.github

      logger.debug({ owner, repo }, 'Getting fleet status')

      // Get fleet status (from worker state file or process)
      const fleetStatus = await getFleetStatus()

      // Build response
      const response: StatusResponse = {
        fleet: fleetStatus,
        repository: `${owner}/${repo}`,
      }

      // Get summary if requested
      if (flags.summary) {
        const { createGitHubClient } = await import('../github/client.js')
        const client = await createGitHubClient(host)
        const trackingSummary = await getTrackingSummary({
          client,
          host,
          owner,
          repo,
        })

        // Get average duration and overtime count from state file if available
        const { avgDurationMs, overtimeCount } = await getTaskStats()

        response.summary = {
          accuracy: trackingSummary.accuracy,
          avgDurationMs,
          failCount: trackingSummary.failCount,
          mergedCount: trackingSummary.mergedCount,
          overtimeCount,
          passCount: trackingSummary.passCount,
          totalPRs: trackingSummary.totalCount,
        }
      }

      const responseTimeMs = Date.now() - startTime
      logger.debug({ responseTimeMs }, 'Status retrieved')

      // Verify response time requirement (NFR2: < 2 seconds)
      if (responseTimeMs > 2000) {
        logger.warn({ responseTimeMs }, 'Status response exceeded 2 second target')
      }

      // Output results
      if (flags.json) {
        formatter.data({ ...response } as Record<string, unknown>)
      } else {
        this.outputHumanReadable(response, formatter)
      }
    } catch (error) {
      if (error instanceof ConfigError) {
        formatter.error(error.message, { hint: error.hint })
      } else {
        const message = error instanceof Error ? error.message : 'Unknown error'
        formatter.error(`Failed to get status: ${message}`)
      }

      this.exit(1)
    }
  }

  private outputHumanReadable(
    response: StatusResponse,
    formatter: ReturnType<typeof createFormatter>
  ): void {
    const { fleet, summary } = response

    // Fleet status section
    formatter.info(`Repository: ${response.repository}`)
    formatter.info(`State: ${formatState(fleet.state)}`)
    formatter.info(`Tasks Completed: ${fleet.tasksCompleted}`)

    // Cost tracking
    if (fleet.totalCostUsd !== undefined && fleet.totalCostUsd > 0) {
      formatter.info(`Total Cost: $${fleet.totalCostUsd.toFixed(4)}`)
      if (fleet.totalInputTokens !== undefined && fleet.totalOutputTokens !== undefined) {
        const totalTokens = fleet.totalInputTokens + fleet.totalOutputTokens
        formatter.info(`Total Tokens: ${totalTokens.toLocaleString()} (in: ${fleet.totalInputTokens.toLocaleString()}, out: ${fleet.totalOutputTokens.toLocaleString()})`)
      }
    }

    // Active task info
    if (fleet.activeTask) {
      formatter.info('')
      formatter.info('Active Task:')
      formatter.info(`  Issue: #${fleet.activeTask.issueNumber}`)
      formatter.info(`  Duration: ${formatDuration(fleet.activeTask.durationMs)}`)
      formatter.info(`  Remaining: ${formatDuration(fleet.activeTask.remainingMs)}`)

      // Overtime warning
      if (fleet.activeTask.isOvertime) {
        formatter.warning(
          `⚠ Task #${fleet.activeTask.issueNumber} exceeded time-box by ${formatDuration(fleet.activeTask.overtimeMs)}`
        )
      }
    }

    // Summary section
    if (summary) {
      formatter.info('')
      formatter.info('Work Summary:')
      formatter.info(`  Total PRs: ${summary.totalPRs}`)
      formatter.info(`  PASS: ${summary.passCount}`)
      formatter.info(`  FAIL: ${summary.failCount}`)
      formatter.info(`  Merged: ${summary.mergedCount}`)

      if (summary.avgDurationMs !== null) {
        formatter.info(`  Avg Duration: ${formatDuration(summary.avgDurationMs)}`)
      }

      if (summary.accuracy !== null) {
        formatter.info(`  Accuracy: ${Math.round(summary.accuracy * 100)}%`)
      }

      // Overtime warning in summary
      if (summary.overtimeCount > 0) {
        formatter.warning(`  ⚠ Overtime Tasks: ${summary.overtimeCount}`)
      }
    }

    // Failed tasks section (Story 6.1: Failure Alerts)
    if (fleet.failedTasks.length > 0) {
      formatter.info('')
      formatter.info('Failed Tasks:')
      for (const failed of fleet.failedTasks) {
        formatter.error(`✗ Task #${failed.issueNumber} failed: [${failed.category}] ${failed.code}: ${failed.message}`)
        formatter.info(`  Hint: ${failed.hint}`)
      }
    }

    // Skipped tasks section (Story 6.4: Task Skipping)
    if (fleet.skippedTasks.length > 0) {
      formatter.info('')
      formatter.info('Skipped Tasks:')
      for (const skipped of fleet.skippedTasks) {
        formatter.warning(`⏭ Task #${skipped.issueNumber} skipped: ${skipped.reason}`)
      }
    }
  }
}

/**
 * State file structure
 */
interface StateFileData {
  activeTask?: {
    durationMs: number
    issueNumber: number
    remainingMs: number
    timeboxMs?: number
  }
  failedTasks?: FailedTaskInfo[]
  skippedTasks?: SkippedTaskInfo[]
  state: WorkerState
  taskHistory?: Array<{ durationMs: number; timeboxMs?: number }>
  tasksCompleted: number
  totalCostUsd?: number
  totalInputTokens?: number
  totalOutputTokens?: number
}

/**
 * Get current fleet status
 * Reads from state file or returns idle state
 */
async function getFleetStatus(): Promise<FleetStatusInfo> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const stateFile = join(process.cwd(), '.fulcrum', 'state.json')

  try {
    const content = await readFile(stateFile, 'utf8')
    const state = JSON.parse(content) as StateFileData

    // Calculate overtime if there's an active task
    let activeTask: FleetStatusInfo['activeTask'] = null

    if (state.activeTask) {
      const timeboxMs = state.activeTask.timeboxMs ?? DEFAULT_TIMEBOX_MS
      const isOvertime = state.activeTask.durationMs > timeboxMs
      const overtimeMs = Math.max(0, state.activeTask.durationMs - timeboxMs)

      activeTask = {
        durationMs: state.activeTask.durationMs,
        isOvertime,
        issueNumber: state.activeTask.issueNumber,
        overtimeMs,
        remainingMs: state.activeTask.remainingMs,
        timeboxMs,
      }
    }

    return {
      activeTask,
      failedTasks: state.failedTasks ?? [],
      skippedTasks: state.skippedTasks ?? [],
      state: state.state,
      tasksCompleted: state.tasksCompleted,
      totalCostUsd: state.totalCostUsd,
      totalInputTokens: state.totalInputTokens,
      totalOutputTokens: state.totalOutputTokens,
    }
  } catch {
    // No state file or invalid - return idle
    return {
      activeTask: null,
      failedTasks: [],
      skippedTasks: [],
      state: 'idle',
      tasksCompleted: 0,
    }
  }
}

/**
 * Format worker state for display
 */
function formatState(state: WorkerState): string {
  const stateMap: Record<WorkerState, string> = {
    branching: '🌿 Creating branch',
    claiming: '🔄 Claiming task',
    completed: '✓ Completed',
    'creating-pr': '📝 Creating PR',
    executing: '⚙️ Executing',
    failed: '✗ Failed',
    idle: '💤 Idle',
    skipped: '⏭ Skipped',
    testing: '🧪 Testing',
  }

  return stateMap[state] ?? state
}

/**
 * Task stats result
 */
interface TaskStats {
  avgDurationMs: null | number
  overtimeCount: number
}

/**
 * Get task statistics from state file history
 */
async function getTaskStats(): Promise<TaskStats> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const stateFile = join(process.cwd(), '.fulcrum', 'state.json')

  try {
    const content = await readFile(stateFile, 'utf8')
    const state = JSON.parse(content) as StateFileData

    if (!state.taskHistory || state.taskHistory.length === 0) {
      return { avgDurationMs: null, overtimeCount: 0 }
    }

    // Calculate average duration
    const totalMs = state.taskHistory.reduce((sum, task) => sum + task.durationMs, 0)
    const avgDurationMs = Math.round(totalMs / state.taskHistory.length)

    // Count overtime tasks
    let overtimeCount = 0
    for (const task of state.taskHistory) {
      const timeboxMs = task.timeboxMs ?? DEFAULT_TIMEBOX_MS
      if (task.durationMs > timeboxMs) {
        overtimeCount++
      }
    }

    return { avgDurationMs, overtimeCount }
  } catch {
    return { avgDurationMs: null, overtimeCount: 0 }
  }
}
