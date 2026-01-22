import { Command, Flags } from '@oclif/core'

import type { WorkerState } from '../worker/worker.js'

import { ConfigError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter, formatDuration } from '../core/output.js'
import { getTrackingSummary } from '../github/tracking.js'

/**
 * Fleet status information
 */
export interface FleetStatusInfo {
  activeTask: null | {
    durationMs: number
    issueNumber: number
    remainingMs: number
  }
  state: WorkerState
  tasksCompleted: number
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

        // Get average duration from state file if available
        const avgDurationMs = await getAverageDuration()

        response.summary = {
          accuracy: trackingSummary.accuracy,
          avgDurationMs,
          failCount: trackingSummary.failCount,
          mergedCount: trackingSummary.mergedCount,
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
        formatter.data(response)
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

    // Active task info
    if (fleet.activeTask) {
      formatter.info('')
      formatter.info('Active Task:')
      formatter.info(`  Issue: #${fleet.activeTask.issueNumber}`)
      formatter.info(`  Duration: ${formatDuration(fleet.activeTask.durationMs)}`)
      formatter.info(`  Remaining: ${formatDuration(fleet.activeTask.remainingMs)}`)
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
    }
  }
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
    const state = JSON.parse(content) as FleetStatusInfo
    return state
  } catch {
    // No state file or invalid - return idle
    return {
      activeTask: null,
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
    claiming: '🔄 Claiming task',
    completed: '✓ Completed',
    executing: '⚙️ Executing',
    failed: '✗ Failed',
    idle: '💤 Idle',
    testing: '🧪 Testing',
  }

  return stateMap[state] ?? state
}

/**
 * State file with task history
 */
interface StateWithHistory {
  taskHistory?: Array<{ durationMs: number }>
}

/**
 * Get average task duration from state file history
 */
async function getAverageDuration(): Promise<null | number> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const stateFile = join(process.cwd(), '.fulcrum', 'state.json')

  try {
    const content = await readFile(stateFile, 'utf8')
    const state = JSON.parse(content) as StateWithHistory

    if (!state.taskHistory || state.taskHistory.length === 0) {
      return null
    }

    const totalMs = state.taskHistory.reduce((sum, task) => sum + task.durationMs, 0)
    return Math.round(totalMs / state.taskHistory.length)
  } catch {
    return null
  }
}
