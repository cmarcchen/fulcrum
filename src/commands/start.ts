import { Command, Flags } from '@oclif/core'

import { loadConfig, validateRepoMatch } from '../core/config.js'
import { getLogger } from '../core/logger.js'
import { createFormatter, formatCount, formatDuration } from '../core/output.js'
import { ensureAuthenticated } from '../github/auth.js'
import { getActionableIssues } from '../github/issues.js'
import { createWorker, type TaskCompletionResult } from '../worker/worker.js'

/**
 * Fleet status information
 */
interface FleetStatus {
  authenticated: boolean
  availableIssues: number
  initialized: boolean
  repository: string
  startupTimeMs: number
}

export default class Start extends Command {
  static description = 'Start fleet operations on the configured repository'
  static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> --once',
    '<%= config.bin %> <%= command.id %> --dry-run',
    '<%= config.bin %> <%= command.id %> --json',
  ]
  static flags = {
    'dry-run': Flags.boolean({
      char: 'd',
      default: false,
      description: 'Preview what would be done without making changes (claims issues but does not execute)',
    }),
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
    'max-budget-usd': Flags.string({
      char: 'b',
      description: 'Maximum budget in USD before stopping (e.g., 5.00)',
    }),
    once: Flags.boolean({
      char: 'o',
      default: false,
      description: 'Process only one task then exit',
    }),
    timebox: Flags.integer({
      char: 't',
      default: 30,
      description: 'Time limit per task in minutes',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { flags } = await this.parse(Start)
    const formatter = createFormatter(this.log.bind(this), flags.json)
    const startTime = Date.now()

    try {
      // Step 1: Load configuration (verifies initialization)
      logger.debug('Loading configuration')
      const config = loadConfig()
      const { host, owner, repo } = config.github

      // Step 1.5: Validate current directory matches configured repo
      logger.debug('Validating repository match')
      await validateRepoMatch(config)

      logger.info({ owner, repo }, 'Starting fleet')

      // Step 2: Verify authentication
      logger.debug({ host }, 'Verifying authentication')
      await ensureAuthenticated(host)

      // Step 3: Discover actionable issues
      logger.debug('Discovering issues')
      const issues = await getActionableIssues(owner, repo, { host })

      const startupTimeMs = Date.now() - startTime
      const status: FleetStatus = {
        authenticated: true,
        availableIssues: issues.length,
        initialized: true,
        repository: `${owner}/${repo}`,
        startupTimeMs,
      }

      logger.info(
        { availableIssues: issues.length, startupTimeMs },
        'Fleet started'
      )

      // Handle no issues case
      if (issues.length === 0) {
        if (flags.json) {
          formatter.data({
            ...status,
            issues: [],
            message: 'No actionable issues found',
          })
        } else {
          formatter.warning('No actionable issues found in repository')
          formatter.info(`Repository: ${owner}/${repo}`)
          formatter.info('Create GitHub issues with clear descriptions to get started')
        }

        return
      }

      // Output startup info
      if (!flags.json) {
        formatter.success(
          `Fleet started with ${formatCount(issues.length, 'available task', 'available tasks')}`
        )
        formatter.info(`Repository: ${owner}/${repo}`)
        formatter.info(`Startup time: ${formatDuration(startupTimeMs)}`)
        formatter.info(`Timebox: ${flags.timebox} minutes per task`)

        formatter.blank()
        formatter.section('Available Tasks')

        // Show first 5 issues
        const displayIssues = issues.slice(0, 5)
        for (const issue of displayIssues) {
          formatter.list([`#${issue.number}: ${issue.title}`])
        }

        if (issues.length > 5) {
          formatter.info(`... and ${issues.length - 5} more`)
        }

        formatter.blank()
        formatter.section('Starting Worker')
      }

      // Step 4: Create and run the worker
      const timeboxMs = flags.timebox * 60 * 1000
      const maxBudgetUsd = flags['max-budget-usd']
        ? Number.parseFloat(flags['max-budget-usd'])
        : undefined

      if (maxBudgetUsd !== undefined && !flags.json) {
        formatter.info(`Budget limit: $${maxBudgetUsd.toFixed(2)}`)
      }

      if (flags['dry-run'] && !flags.json) {
        formatter.warning('DRY RUN MODE - No changes will be made')
      }

      const worker = createWorker({
        cwd: process.cwd(),
        dryRun: flags['dry-run'],
        host,
        maxBudgetUsd,
        maxTasks: flags.once ? 1 : Number.POSITIVE_INFINITY,
        onProgress: flags.json ? undefined : this.log.bind(this),
        owner,
        repo,
        showProgress: !flags.json,
        timeboxMs,
      })

      // Initialize worker
      await worker.initialize()

      if (flags.once) {
        // Process single task
        if (!flags.json) {
          formatter.info('Processing single task (--once mode)')
        }

        const result = await worker.processTask()
        this.outputTaskResult(formatter, result, flags.json)
      } else {
        // Run continuous worker loop
        if (!flags.json) {
          formatter.info('Running continuous worker loop (Ctrl+C to stop)')
        }

        await worker.run()

        if (!flags.json) {
          formatter.success(`Worker completed. Tasks processed: ${worker.getTasksCompleted()}`)
          const totalCost = worker.getTotalCostUsd()
          if (totalCost > 0) {
            formatter.info(`Total cost: $${totalCost.toFixed(4)}`)
          }
        }
      }

      // Final JSON output
      if (flags.json) {
        formatter.data({
          ...status,
          tasksCompleted: worker.getTasksCompleted(),
          totalCostUsd: worker.getTotalCostUsd(),
          totalInputTokens: worker.getTotalInputTokens(),
          totalOutputTokens: worker.getTotalOutputTokens(),
          workerState: worker.getState(),
        })
      }
    } catch (error) {
      formatter.outputError(error)
      this.exit(1)
    }
  }

  /**
   * Output task result to formatter
   */
  private outputTaskResult(
    formatter: ReturnType<typeof createFormatter>,
    result: TaskCompletionResult,
    json: boolean
  ): void {
    if (json) {
      formatter.data({
        branchResult: result.branchResult ? {
          branchName: result.branchResult.branchName,
          created: result.branchResult.created,
          pushed: result.branchResult.pushed,
        } : null,
        claimResult: result.claimResult ? {
          claimed: result.claimResult.claimed,
          issueNumber: result.claimResult.issue.number,
        } : null,
        confidenceResult: result.confidenceResult ? {
          level: result.confidenceResult.level,
          score: result.confidenceResult.score,
        } : null,
        durationMs: result.durationMs,
        executionResult: result.executionResult ? {
          exitCode: result.executionResult.exitCode,
          success: result.executionResult.success,
          timedOut: result.executionResult.timedOut,
        } : null,
        issueNumber: result.issueNumber,
        prResult: result.prResult ? {
          number: result.prResult.number,
          url: result.prResult.htmlUrl,
        } : null,
        state: result.state,
        testResult: result.testResult ? {
          failedCount: result.testResult.failedCount,
          passedCount: result.testResult.passedCount,
          success: result.testResult.success,
          totalCount: result.testResult.totalCount,
        } : null,
      })
      return
    }

    switch (result.state) {
      case 'completed': {
        formatter.success(`Task #${result.issueNumber} completed`)
        formatter.info(`Duration: ${formatDuration(result.durationMs)}`)
        if (result.branchResult) {
          formatter.info(`Branch: ${result.branchResult.branchName}`)
        }

        if (result.testResult) {
          formatter.info(`Tests: ${result.testResult.success ? 'PASSED' : 'FAILED'} (${result.testResult.passedCount}/${result.testResult.totalCount})`)
        }

        if (result.confidenceResult) {
          formatter.info(`Confidence: ${result.confidenceResult.level} (${Math.round(result.confidenceResult.score * 100)}%)`)
        }

        if (result.prResult) {
          formatter.success(`PR created: ${result.prResult.htmlUrl}`)
        }

        break
      }

      case 'failed': {
        formatter.error(`Task #${result.issueNumber} failed`)
        if (result.branchResult) {
          formatter.info(`Branch: ${result.branchResult.branchName}`)
        }

        if (result.executionResult) {
          formatter.info(`Exit code: ${result.executionResult.exitCode}`)
          if (result.executionResult.timedOut) {
            formatter.warning('Task timed out')
          }
        }

        if (result.prResult) {
          formatter.info(`PR created (with failure): ${result.prResult.htmlUrl}`)
        }

        break
      }

      case 'idle': {
        formatter.info('No tasks available to process')
        break
      }

      case 'skipped': {
        formatter.warning(`Task #${result.issueNumber} skipped`)
        if (result.skipReason) {
          formatter.info(`Reason: ${result.skipReason.message}`)
        }

        break
      }

      default: {
        formatter.info(`Task state: ${result.state}`)
      }
    }
  }
}
