import { Command, Flags } from '@oclif/core'

import { loadConfig } from '../core/config.js'
import { getLogger } from '../core/logger.js'
import { createFormatter, formatCount } from '../core/output.js'
import { discoverIssues } from '../github/issues.js'

export default class Issues extends Command {
  static description = 'List open issues from the configured repository'
  static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> --actionable',
    '<%= config.bin %> <%= command.id %> --json',
  ]
  static flags = {
    actionable: Flags.boolean({
      char: 'a',
      default: false,
      description: 'Show only actionable issues',
    }),
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
    warnings: Flags.boolean({
      char: 'w',
      default: false,
      description: 'Show warnings for non-actionable issues',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { flags } = await this.parse(Issues)
    const formatter = createFormatter(this.log.bind(this), flags.json)

    try {
      // Load configuration
      const config = loadConfig()
      const { host, owner, repo } = config.github

      logger.debug({ host, owner, repo }, 'Fetching issues')

      // Discover issues
      const result = await discoverIssues(owner, repo, { host })

      // Filter to actionable if requested
      const issuesToShow = flags.actionable
        ? result.issues.filter((i) => i.isActionable)
        : result.issues

      if (flags.json) {
        formatter.data({
          actionableCount: result.actionableCount,
          issues: issuesToShow.map((i) => ({
            hasAcceptanceCriteria: i.hasAcceptanceCriteria,
            isActionable: i.isActionable,
            labels: i.labels,
            number: i.number,
            title: i.title,
            url: i.url,
          })),
          repository: `${owner}/${repo}`,
          skippedCount: result.skippedCount,
          totalCount: result.totalCount,
          warnings: flags.warnings ? result.warnings : undefined,
        })
      } else {
        // Human-readable output
        formatter.success(
          `Found ${formatCount(result.totalCount, 'issue', 'issues')}`
        )

        if (result.actionableCount < result.totalCount) {
          formatter.info(
            `${result.actionableCount} actionable, ${result.skippedCount} skipped`
          )
        }

        formatter.blank()

        if (issuesToShow.length === 0) {
          formatter.info('No issues to display')
        } else {
          // Show issues as a table
          const tableData = issuesToShow.map((issue) => ({
            '#': `#${issue.number}`,
            AC: issue.hasAcceptanceCriteria ? '✓' : '-',
            Labels: issue.labels.slice(0, 2).join(', ') || '-',
            Status: issue.isActionable ? 'Ready' : 'Skip',
            Title: issue.title.slice(0, 50) + (issue.title.length > 50 ? '...' : ''),
          }))

          formatter.table(tableData, ['#', 'Title', 'Status', 'AC', 'Labels'])
        }

        // Show warnings if requested
        if (flags.warnings && result.warnings.length > 0) {
          formatter.blank()
          formatter.section('Warnings')
          for (const warning of result.warnings.slice(0, 10)) {
            formatter.warning(warning)
          }

          if (result.warnings.length > 10) {
            formatter.info(`... and ${result.warnings.length - 10} more warnings`)
          }
        }
      }
    } catch (error) {
      formatter.outputError(error)
      this.exit(1)
    }
  }
}
