import { Command, Flags } from '@oclif/core'

import { ConfigError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter } from '../core/output.js'

/**
 * Log entry structure
 */
export interface LogEntry {
  level: string
  message: string
  taskId?: string
  timestamp: string
}

/**
 * Default number of lines to show
 */
export const DEFAULT_LINES = 100

/**
 * Maximum lines for NFR3 compliance (5 seconds for 1000 lines)
 */
export const MAX_LINES_NFR3 = 1000

export default class Logs extends Command {
  static description = 'View worker logs for debugging and monitoring'
static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> -n 50',
    '<%= config.bin %> <%= command.id %> --task 123',
    '<%= config.bin %> <%= command.id %> --json',
  ]
static flags = {
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
    lines: Flags.integer({
      char: 'n',
      default: DEFAULT_LINES,
      description: 'Number of lines to display',
    }),
    tail: Flags.integer({
      description: 'Alias for --lines',
    }),
    task: Flags.string({
      char: 't',
      description: 'Filter logs by task/issue number',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { flags } = await this.parse(Logs)
    const formatter = createFormatter(this.log.bind(this), flags.json)
    const startTime = Date.now()

    // Use tail as alias for lines
    const numLines = flags.tail ?? flags.lines

    try {
      // Load configuration
      const { loadConfig } = await import('../core/config.js')
      loadConfig() // Verify initialized

      logger.debug({ numLines, taskFilter: flags.task }, 'Reading logs')

      // Read log file
      const logs = await readLogs(numLines, flags.task)

      const responseTimeMs = Date.now() - startTime

      // Verify response time requirement (NFR3: < 5 seconds for 1000 lines)
      if (numLines <= MAX_LINES_NFR3 && responseTimeMs > 5000) {
        logger.warn({ numLines, responseTimeMs }, 'Log retrieval exceeded 5 second target')
      }

      // Output results
      if (flags.json) {
        formatter.data({
          count: logs.length,
          logs,
          responseTimeMs,
        })
      } else {
        this.outputHumanReadable(logs, formatter)
      }
    } catch (error) {
      if (error instanceof ConfigError) {
        formatter.error(error.message, { hint: error.hint })
      } else {
        const message = error instanceof Error ? error.message : 'Unknown error'
        formatter.error(`Failed to read logs: ${message}`)
      }

      this.exit(1)
    }
  }

  private outputHumanReadable(
    logs: LogEntry[],
    formatter: ReturnType<typeof createFormatter>
  ): void {
    if (logs.length === 0) {
      formatter.info('No logs found')
      return
    }

    for (const log of logs) {
      const prefix = formatLogLevel(log.level)
      const taskInfo = log.taskId ? ` [#${log.taskId}]` : ''
      formatter.info(`${log.timestamp} ${prefix}${taskInfo} ${log.message}`)
    }
  }
}

/**
 * Read logs from log file
 */
async function readLogs(numLines: number, taskFilter?: string): Promise<LogEntry[]> {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')

  const logFile = join(process.cwd(), 'logs', 'fulcrum.log')

  try {
    const content = await readFile(logFile, 'utf8')
    const lines = content.trim().split('\n')

    // Parse and filter logs
    let logs: LogEntry[] = []

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>
        const entry: LogEntry = {
          level: String(parsed.level ?? 'info'),
          message: String(parsed.msg ?? parsed.message ?? ''),
          taskId: parsed.issueNumber ? String(parsed.issueNumber) : undefined,
          timestamp: String(parsed.time ?? new Date().toISOString()),
        }

        // Apply task filter if specified
        if (taskFilter) {
          if (entry.taskId === taskFilter) {
            logs.push(entry)
          }
        } else {
          logs.push(entry)
        }
      } catch {
        // Skip non-JSON lines
      }
    }

    // Return last N lines
    if (logs.length > numLines) {
      logs = logs.slice(-numLines)
    }

    return logs
  } catch {
    // No log file - return empty
    return []
  }
}

/**
 * Format log level for display
 */
function formatLogLevel(level: string): string {
  const levelMap: Record<string, string> = {
    debug: '🔍',
    error: '✗',
    info: 'ℹ',
    warn: '⚠',
  }

  return levelMap[level.toLowerCase()] ?? level
}
