/**
 * Worker module - main task execution loop
 * Orchestrates claiming, execution, and continuation of tasks
 */

import type { Octokit } from '@octokit/rest'

import type { Issue } from '../github/issues.js'

import { getLogger } from '../core/logger.js'
import { createGitHubClient } from '../github/client.js'
import { getActionableIssues } from '../github/issues.js'
import { claimNextAvailableIssue, type ClaimResult, releaseClaim } from './claim.js'
import { executeTask, type ExecutionResult } from './executor.js'
import { runTests, type TestResult } from './testing.js'
import { createTimebox, type TimeboxManager, type TimeboxStatus } from './timebox.js'

/**
 * Worker state
 */
export type WorkerState = 'claiming' | 'completed' | 'executing' | 'failed' | 'idle' | 'skipped' | 'testing'

/**
 * Skip reason for blocked tasks
 */
export interface SkipReason {
  category: string
  code: string
  message: string
}

/**
 * Task completion result
 */
export interface TaskCompletionResult {
  claimResult: ClaimResult | null
  durationMs: number
  executionResult: ExecutionResult | null
  issueNumber: null | number
  skipReason: null | SkipReason
  state: WorkerState
  testResult: null | TestResult
}

/**
 * Worker configuration
 */
export interface WorkerConfig {
  cwd?: string
  host?: string
  maxTasks?: number
  owner: string
  pollIntervalMs?: number
  repo: string
  timeboxMs?: number
}

/**
 * Default delay between tasks (10 seconds)
 */
export const DEFAULT_TASK_DELAY_MS = 10_000

/**
 * Default poll interval when idle (30 seconds)
 */
export const DEFAULT_POLL_INTERVAL_MS = 30_000

/**
 * Worker class for autonomous task execution
 */
export class Worker {
  private client: null | Octokit = null
  private currentIssue: Issue | null = null
  private readonly logger = getLogger()
  private state: WorkerState = 'idle'
  private tasksCompleted = 0
  private timebox: null | TimeboxManager = null

  constructor(private readonly config: WorkerConfig) {
    this.logger.info(
      { owner: config.owner, repo: config.repo },
      'Worker initialized'
    )
  }

  /**
   * Get current issue being worked on
   */
  getCurrentIssue(): Issue | null {
    return this.currentIssue
  }

  /**
   * Get current worker state
   */
  getState(): WorkerState {
    return this.state
  }

  /**
   * Get number of completed tasks
   */
  getTasksCompleted(): number {
    return this.tasksCompleted
  }

  /**
   * Get time-box status if active
   */
  getTimeboxStatus(): null | TimeboxStatus {
    return this.timebox?.getStatus() ?? null
  }

  /**
   * Initialize the worker (create GitHub client)
   */
  async initialize(): Promise<void> {
    const { host = 'github.com' } = this.config

    this.logger.debug({ host }, 'Initializing worker')

    this.client = await createGitHubClient(host)

    this.logger.info('Worker initialized successfully')
  }

  /**
   * Process a single task
   */
  async processTask(): Promise<TaskCompletionResult> {
    const startTime = Date.now()
    const { cwd, owner, repo, timeboxMs } = this.config

    // Initialize client if needed
    if (!this.client) {
      await this.initialize()
    }

    // Reset state
    this.currentIssue = null
    this.timebox = createTimebox(timeboxMs)

    const result: TaskCompletionResult = {
      claimResult: null,
      durationMs: 0,
      executionResult: null,
      issueNumber: null,
      skipReason: null,
      state: 'idle',
      testResult: null,
    }

    try {
      // Phase 1: Claim
      this.state = 'claiming'
      this.logger.info('Claiming next available task')

      const issues = await getActionableIssues(owner, repo, {
        client: this.client!,
        host: this.config.host,
      })

      if (issues.length === 0) {
        this.logger.info('No actionable issues available')
        this.state = 'idle'
        result.state = 'idle'
        result.durationMs = Date.now() - startTime
        return result
      }

      const claimResult = await claimNextAvailableIssue(owner, repo, issues, {
        client: this.client!,
        host: this.config.host,
      })

      if (!claimResult?.claimed) {
        this.logger.info('Could not claim any issues')
        this.state = 'idle'
        result.state = 'idle'
        result.durationMs = Date.now() - startTime
        return result
      }

      result.claimResult = claimResult
      result.issueNumber = claimResult.issue.number
      this.currentIssue = claimResult.issue

      this.logger.info(
        { issueNumber: claimResult.issue.number },
        'Task claimed successfully'
      )

      // Phase 2: Execute
      this.state = 'executing'
      this.timebox.checkAndWarn()

      const executionResult = await executeTask(claimResult.issue, {
        cwd,
        timeoutMs: this.timebox.getRemainingMs(),
      })

      result.executionResult = executionResult

      if (!executionResult.success) {
        this.logger.warn(
          { issueNumber: claimResult.issue.number },
          'Task execution failed'
        )
        this.state = 'failed'
        result.state = 'failed'
        result.durationMs = Date.now() - startTime
        return result
      }

      // Phase 3: Test
      this.state = 'testing'
      this.timebox.checkAndWarn()

      if (!this.timebox.isExpired()) {
        try {
          const testResult = await runTests(cwd, {
            timeoutMs: Math.min(this.timebox.getRemainingMs(), 5 * 60 * 1000),
          })
          result.testResult = testResult
        } catch (error) {
          this.logger.warn(
            { error, issueNumber: claimResult.issue.number },
            'Test execution failed'
          )
        }
      }

      // Complete
      this.state = 'completed'
      result.state = 'completed'
      this.tasksCompleted++

      this.logger.info(
        {
          durationMs: Date.now() - startTime,
          issueNumber: claimResult.issue.number,
          tasksCompleted: this.tasksCompleted,
        },
        'Task completed successfully'
      )
    } catch (error) {
      this.logger.error(
        { error, issueNumber: this.currentIssue?.number },
        'Task processing failed'
      )
      this.state = 'failed'
      result.state = 'failed'

      // Release claim on failure
      if (this.currentIssue && this.client) {
        try {
          await releaseClaim(
            this.client,
            owner,
            repo,
            this.currentIssue.number
          )
        } catch {
          this.logger.warn('Failed to release claim after error')
        }
      }
    }

    result.durationMs = Date.now() - startTime
    return result
  }

  /**
   * Run the worker loop
   * Processes tasks until maxTasks reached or no more tasks available
   */
  async run(): Promise<void> {
    const { maxTasks = Number.POSITIVE_INFINITY, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS } = this.config

    this.logger.info(
      { maxTasks, pollIntervalMs },
      'Starting worker loop'
    )

    // Sequential task processing is intentional - worker must complete each task before starting next
    while (this.tasksCompleted < maxTasks) {
      // eslint-disable-next-line no-await-in-loop
      const result = await this.processTask()

      if (result.state === 'idle') {
        this.logger.info(
          { pollIntervalMs },
          'No tasks available, entering idle state'
        )

        // Wait before polling again
        // eslint-disable-next-line no-await-in-loop
        await sleep(pollIntervalMs)
        continue
      }

      if (result.state === 'completed' || result.state === 'failed') {
        // Brief delay between tasks
        this.logger.debug(
          { delayMs: DEFAULT_TASK_DELAY_MS },
          'Waiting before next task'
        )
        // eslint-disable-next-line no-await-in-loop
        await sleep(DEFAULT_TASK_DELAY_MS)
      }
    }

    this.logger.info(
      { tasksCompleted: this.tasksCompleted },
      'Worker loop completed'
    )
  }

  /**
   * Stop the worker gracefully
   */
  stop(): void {
    this.logger.info('Worker stop requested')
    this.state = 'idle'
  }
}

/**
 * Sleep helper
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * Create a new worker
 */
export function createWorker(config: WorkerConfig): Worker {
  return new Worker(config)
}
