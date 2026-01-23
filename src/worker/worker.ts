/**
 * Worker module - main task execution loop
 * Orchestrates claiming, branch creation, execution, testing, and PR creation
 */

import type { Octokit } from '@octokit/rest'

import type { Issue } from '../github/issues.js'
import type { PullRequestResult } from '../github/pull-request.js'

import { getLogger } from '../core/logger.js'
import { createProgressCallback, ProgressDisplay } from '../core/output.js'
import { createGitHubClient } from '../github/client.js'
import { getActionableIssues } from '../github/issues.js'
import { createPullRequest } from '../github/pull-request.js'
import { type BranchResult, createFeatureBranch, pushBranch } from './branch.js'
import { claimNextAvailableIssue, type ClaimResult, releaseClaim } from './claim.js'
import { assessConfidence, type ConfidenceResult } from './confidence.js'
import { executeTask, type ExecutionResult } from './executor.js'
import { runTests, type TestResult } from './testing.js'
import { createTimebox, type TimeboxManager, type TimeboxStatus } from './timebox.js'

/**
 * Worker state
 */
export type WorkerState = 'branching' | 'claiming' | 'completed' | 'creating-pr' | 'executing' | 'failed' | 'idle' | 'skipped' | 'testing'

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
  branchResult: BranchResult | null
  claimResult: ClaimResult | null
  confidenceResult: ConfidenceResult | null
  durationMs: number
  executionResult: ExecutionResult | null
  issueNumber: null | number
  prResult: null | PullRequestResult
  skipReason: null | SkipReason
  state: WorkerState
  testResult: null | TestResult
}

/**
 * Progress log function type
 */
export type ProgressLogFn = (message: string) => void

/**
 * Worker configuration
 */
export interface WorkerConfig {
  cwd?: string
  dryRun?: boolean
  host?: string
  maxBudgetUsd?: number
  maxTasks?: number
  onProgress?: ProgressLogFn
  owner: string
  pollIntervalMs?: number
  repo: string
  showProgress?: boolean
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
  private currentBranch: null | string = null
  private currentIssue: Issue | null = null
  private readonly logger = getLogger()
  private state: WorkerState = 'idle'
  private tasksCompleted = 0
  private timebox: null | TimeboxManager = null
  private totalCostUsd = 0
  private totalInputTokens = 0
  private totalOutputTokens = 0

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
   * Get total cost in USD
   */
  getTotalCostUsd(): number {
    return this.totalCostUsd
  }

  /**
   * Get total input tokens used
   */
  getTotalInputTokens(): number {
    return this.totalInputTokens
  }

  /**
   * Get total output tokens used
   */
  getTotalOutputTokens(): number {
    return this.totalOutputTokens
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
   * Process a single task through the full workflow:
   * 1. Claim issue
   * 2. Create feature branch
   * 3. Execute task with Claude Code
   * 4. Run tests
   * 5. Assess confidence
   * 6. Create PR
   */
  async processTask(): Promise<TaskCompletionResult> {
    const startTime = Date.now()
    const { cwd, host, maxBudgetUsd, owner, repo, timeboxMs } = this.config

    // Check budget before starting
    if (maxBudgetUsd !== undefined && this.totalCostUsd >= maxBudgetUsd) {
      this.logger.warn(
        { maxBudgetUsd, totalCostUsd: this.totalCostUsd },
        'Budget limit reached, stopping worker'
      )
      return {
        branchResult: null,
        claimResult: null,
        confidenceResult: null,
        durationMs: Date.now() - startTime,
        executionResult: null,
        issueNumber: null,
        prResult: null,
        skipReason: {
          category: 'budget',
          code: 'BUDGET_EXCEEDED',
          message: `Budget limit of $${maxBudgetUsd.toFixed(2)} reached (spent: $${this.totalCostUsd.toFixed(4)})`,
        },
        state: 'skipped',
        testResult: null,
      }
    }

    // Initialize client if needed
    if (!this.client) {
      await this.initialize()
    }

    // Reset state
    this.currentIssue = null
    this.currentBranch = null
    this.timebox = createTimebox(timeboxMs)

    const result: TaskCompletionResult = {
      branchResult: null,
      claimResult: null,
      confidenceResult: null,
      durationMs: 0,
      executionResult: null,
      issueNumber: null,
      prResult: null,
      skipReason: null,
      state: 'idle',
      testResult: null,
    }

    try {
      // ═══════════════════════════════════════════════════════════════
      // Phase 1: CLAIM - Find and claim an available issue
      // ═══════════════════════════════════════════════════════════════
      this.state = 'claiming'
      this.logger.info('Phase 1: Claiming next available task')

      const issues = await getActionableIssues(owner, repo, {
        client: this.client!,
        host,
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
        host,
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
        { issueNumber: claimResult.issue.number, title: claimResult.issue.title },
        'Task claimed successfully'
      )

      // ═══════════════════════════════════════════════════════════════
      // DRY-RUN: Preview mode - show what would be done without executing
      // ═══════════════════════════════════════════════════════════════
      if (this.config.dryRun) {
        this.logger.info(
          { issueNumber: claimResult.issue.number, title: claimResult.issue.title },
          'DRY-RUN: Would process this task'
        )

        // Release the claim since we're not actually doing work
        await releaseClaim(
          this.client!,
          owner,
          repo,
          claimResult.issue.number
        )

        this.logger.info(
          { issueNumber: claimResult.issue.number },
          'DRY-RUN: Claim released'
        )

        result.state = 'completed'
        result.durationMs = Date.now() - startTime
        result.skipReason = {
          category: 'dry-run',
          code: 'DRY_RUN',
          message: `Dry-run mode: Would have processed issue #${claimResult.issue.number}: ${claimResult.issue.title}`,
        }
        this.state = 'idle'
        return result
      }

      // ═══════════════════════════════════════════════════════════════
      // Phase 2: BRANCH - Create a feature branch for the issue
      // ═══════════════════════════════════════════════════════════════
      this.state = 'branching'
      this.timebox.checkAndWarn()
      this.logger.info({ issueNumber: claimResult.issue.number }, 'Phase 2: Creating feature branch')

      const branchResult = await createFeatureBranch(claimResult.issue.number, {
        cwd,
        push: true,
      })

      result.branchResult = branchResult
      this.currentBranch = branchResult.branchName

      this.logger.info(
        { branchName: branchResult.branchName, issueNumber: claimResult.issue.number },
        'Feature branch created'
      )

      // ═══════════════════════════════════════════════════════════════
      // Phase 3: EXECUTE - Run Claude Code to implement the task
      // ═══════════════════════════════════════════════════════════════
      this.state = 'executing'
      this.timebox.checkAndWarn()
      this.logger.info({ issueNumber: claimResult.issue.number }, 'Phase 3: Executing task with Claude Code')

      // Set up progress display if enabled
      const { onProgress, showProgress = true } = this.config
      let progressDisplay: ProgressDisplay | undefined
      let onEvent: ((event: { content?: string; isError?: boolean; name?: string; toolInput?: Record<string, unknown>; type: string }) => void) | undefined

      if (showProgress && onProgress) {
        progressDisplay = new ProgressDisplay(onProgress)
        progressDisplay.start(claimResult.issue.number)
        onEvent = createProgressCallback(progressDisplay)
      }

      const executionResult = await executeTask(claimResult.issue, {
        cwd,
        onEvent,
        timeoutMs: this.timebox.getRemainingMs(),
      })

      // Show completion in progress display
      if (progressDisplay) {
        if (executionResult.timedOut) {
          progressDisplay.timeout(executionResult.sessionId)
        } else {
          progressDisplay.complete(executionResult.success, {
            costUsd: executionResult.totalCostUsd,
            sessionId: executionResult.sessionId,
          })
        }
      }

      result.executionResult = executionResult

      // Accumulate cost tracking
      if (executionResult.totalCostUsd) {
        this.totalCostUsd += executionResult.totalCostUsd
      }

      if (executionResult.totalInputTokens) {
        this.totalInputTokens += executionResult.totalInputTokens
      }

      if (executionResult.totalOutputTokens) {
        this.totalOutputTokens += executionResult.totalOutputTokens
      }

      this.logger.info(
        {
          sessionCost: executionResult.totalCostUsd,
          totalCost: this.totalCostUsd,
          totalInputTokens: this.totalInputTokens,
          totalOutputTokens: this.totalOutputTokens,
        },
        'Cost tracking updated'
      )

      if (!executionResult.success) {
        this.logger.warn(
          { exitCode: executionResult.exitCode, issueNumber: claimResult.issue.number },
          'Task execution failed'
        )
        // Continue to create PR even on failure (shows attempt was made)
      }

      // ═══════════════════════════════════════════════════════════════
      // Phase 4: TEST - Run test suite to validate implementation
      // ═══════════════════════════════════════════════════════════════
      this.state = 'testing'
      this.timebox.checkAndWarn()

      if (this.timebox.isExpired()) {
        this.logger.warn(
          { issueNumber: claimResult.issue.number },
          'Skipping tests - timebox expired'
        )
      } else {
        this.logger.info({ issueNumber: claimResult.issue.number }, 'Phase 4: Running tests')

        try {
          const testResult = await runTests(cwd, {
            timeoutMs: Math.min(this.timebox.getRemainingMs(), 5 * 60 * 1000),
          })
          result.testResult = testResult

          this.logger.info(
            {
              failed: testResult.failedCount,
              issueNumber: claimResult.issue.number,
              passed: testResult.passedCount,
              success: testResult.success,
            },
            'Tests completed'
          )
        } catch (error) {
          this.logger.warn(
            { error, issueNumber: claimResult.issue.number },
            'Test execution failed'
          )
        }
      }

      // ═══════════════════════════════════════════════════════════════
      // Phase 5: CONFIDENCE - Assess confidence level
      // ═══════════════════════════════════════════════════════════════
      this.logger.info({ issueNumber: claimResult.issue.number }, 'Phase 5: Assessing confidence')

      const confidenceResult = assessConfidence({
        changesCommitted: executionResult.success, // Assume success means changes were made
        executionResult,
        testResult: result.testResult,
        timedOut: executionResult.timedOut,
      })

      result.confidenceResult = confidenceResult

      this.logger.info(
        {
          confidence: confidenceResult.level,
          issueNumber: claimResult.issue.number,
          score: confidenceResult.score,
        },
        'Confidence assessed'
      )

      // ═══════════════════════════════════════════════════════════════
      // Phase 5.5: PUSH - Push any commits made by Claude Code
      // ═══════════════════════════════════════════════════════════════
      this.logger.info({ branchName: branchResult.branchName }, 'Phase 5.5: Pushing commits to remote')

      const pushSuccess = await pushBranch(branchResult.branchName, cwd)
      if (!pushSuccess) {
        this.logger.warn(
          { branchName: branchResult.branchName },
          'Failed to push commits - PR may show no changes'
        )
      }

      // ═══════════════════════════════════════════════════════════════
      // Phase 6: PR - Create pull request with results
      // ═══════════════════════════════════════════════════════════════
      this.state = 'creating-pr'
      this.logger.info({ issueNumber: claimResult.issue.number }, 'Phase 6: Creating pull request')

      try {
        const prResult = await createPullRequest({
          client: this.client!,
          confidence: confidenceResult,
          headBranch: branchResult.branchName,
          issue: claimResult.issue,
          owner,
          repo,
        })

        result.prResult = prResult

        this.logger.info(
          {
            issueNumber: claimResult.issue.number,
            prNumber: prResult.number,
            prUrl: prResult.htmlUrl,
          },
          'Pull request created'
        )
      } catch (error) {
        this.logger.error(
          { error, issueNumber: claimResult.issue.number },
          'Failed to create pull request'
        )
        // Don't fail the whole task if PR creation fails
        // The work is still preserved in the branch
      }

      // ═══════════════════════════════════════════════════════════════
      // COMPLETE - Task processing finished
      // ═══════════════════════════════════════════════════════════════
      const finalState = executionResult.success ? 'completed' : 'failed'
      this.state = finalState
      result.state = finalState

      if (executionResult.success) {
        this.tasksCompleted++
      }

      this.logger.info(
        {
          branchName: branchResult.branchName,
          confidence: confidenceResult.level,
          durationMs: Date.now() - startTime,
          issueNumber: claimResult.issue.number,
          prCreated: result.prResult !== null,
          state: finalState,
          tasksCompleted: this.tasksCompleted,
        },
        'Task processing complete'
      )
    } catch (error) {
      this.logger.error(
        { branchName: this.currentBranch, error, issueNumber: this.currentIssue?.number },
        'Task processing failed with error'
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
