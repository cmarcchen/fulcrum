/**
 * Output formatting module for CLI output
 * Provides consistent human-readable and JSON output formats
 */

import { formatError, formatErrorJson } from './errors.js'

/**
 * Exit codes for CLI commands (Story 7.3)
 * - 0: Success
 * - 1: Error
 * - 2: Partial success (some tasks failed)
 */
export const ExitCodes = {
  ERROR: 1,
  PARTIAL: 2,
  SUCCESS: 0,
} as const

export type ExitCode = (typeof ExitCodes)[keyof typeof ExitCodes]

/**
 * ANSI color codes for terminal output (Story 7.1)
 */
export const Colors = {
  blue: '\u001B[34m',
  cyan: '\u001B[36m',
  gray: '\u001B[90m',
  green: '\u001B[32m',
  red: '\u001B[31m',
  reset: '\u001B[0m',
  yellow: '\u001B[33m',
} as const

/**
 * Check if the terminal supports colors
 */
export function supportsColor(): boolean {
  // Check common environment variables
  if (process.env.NO_COLOR !== undefined) {
    return false
  }

  if (process.env.FORCE_COLOR !== undefined) {
    return true
  }

  // Check if stdout is a TTY
  return process.stdout?.isTTY ?? false
}

/**
 * Wrap text in color if terminal supports it
 */
export function colorize(text: string, color: keyof typeof Colors): string {
  if (!supportsColor()) {
    return text
  }

  return `${Colors[color]}${text}${Colors.reset}`
}

/**
 * Status indicators for human-readable output
 */
export const Indicators = {
  error: '✗',
  info: '●',
  success: '✓',
  warning: '⚠',
} as const

export type IndicatorType = keyof typeof Indicators

/**
 * Output mode - human readable or JSON
 */
export type OutputMode = 'human' | 'json'

/**
 * Base interface for output data
 */
export interface OutputData {
  [key: string]: unknown
}

/**
 * Status output with message and optional details
 */
export interface StatusOutput {
  details?: OutputData
  message: string
  status: IndicatorType
}

/**
 * Table row for tabular output
 */
export interface TableRow {
  [key: string]: boolean | null | number | string | undefined
}

/**
 * Output formatter class for consistent CLI output
 * Supports both human-readable and JSON modes
 */
export class OutputFormatter {
  constructor(
    private readonly logFn: (message: string) => void,
    private readonly mode: OutputMode = 'human',
  ) {}

  /**
   * Create a human-mode formatter
   */
  static human(logFn: (message: string) => void): OutputFormatter {
    return new OutputFormatter(logFn, 'human')
  }

  /**
   * Create a JSON-mode formatter
   */
  static json(logFn: (message: string) => void): OutputFormatter {
    return new OutputFormatter(logFn, 'json')
  }

  /**
   * Output a blank line (human mode only)
   */
  blank(): void {
    if (this.mode === 'human') {
      this.logFn('')
    }
  }

  /**
   * Output raw data (object or array)
   */
  data(data: OutputData | OutputData[]): void {
    if (this.mode === 'json') {
      this.logFn(JSON.stringify(data))
    } else if (Array.isArray(data)) {
        for (const item of data) {
          this.logFn(formatObject(item))
        }
      } else {
        this.logFn(formatObject(data))
      }
  }

  /**
   * Output an error message
   */
  error(message: string, details?: OutputData): void {
    this.status({ details, message, status: 'error' })
  }

  /**
   * Output an info message
   */
  info(message: string, details?: OutputData): void {
    this.status({ details, message, status: 'info' })
  }

  /**
   * Check if in JSON mode
   */
  isJsonMode(): boolean {
    return this.mode === 'json'
  }

  /**
   * Output a list of items
   */
  list(items: string[], bullet = '•'): void {
    if (this.mode === 'json') {
      this.logFn(JSON.stringify(items))
      return
    }

    for (const item of items) {
      this.logFn(`${bullet} ${item}`)
    }
  }

  /**
   * Output an error from the error taxonomy
   */
  outputError(err: unknown): void {
    if (this.mode === 'json') {
      this.logFn(JSON.stringify(formatErrorJson(err)))
    } else {
      this.logFn(`${Indicators.error} ${formatError(err)}`)
    }
  }

  /**
   * Output a section header
   */
  section(title: string): void {
    if (this.mode === 'human') {
      this.logFn('')
      this.logFn(title)
      this.logFn('─'.repeat(title.length))
    }
  }

  /**
   * Output a status message with indicator
   */
  status(output: StatusOutput): void {
    if (this.mode === 'json') {
      this.logFn(JSON.stringify({
        ...output.details,
        message: output.message,
        status: output.status,
      }))
    } else {
      const indicator = Indicators[output.status]
      const coloredIndicator = this.colorizeIndicator(indicator, output.status)
      this.logFn(`${coloredIndicator} ${output.message}`)

      if (output.details) {
        for (const [key, value] of Object.entries(output.details)) {
          this.logFn(`  ${colorize(key, 'gray')}: ${String(value)}`)
        }
      }
    }
  }

  /**
   * Output a success message
   */
  success(message: string, details?: OutputData): void {
    this.status({ details, message, status: 'success' })
  }

  /**
   * Output a table of data
   */
  table(rows: TableRow[], columns?: string[]): void {
    if (rows.length === 0) {
      return
    }

    if (this.mode === 'json') {
      this.logFn(JSON.stringify(rows))
      return
    }

    // Determine columns from first row if not provided
    const cols = columns ?? Object.keys(rows[0])

    // Calculate column widths
    const widths = cols.map((col) => {
      const values = rows.map((row) => String(row[col] ?? ''))
      return Math.max(col.length, ...values.map((v) => v.length))
    })

    // Output header
    const header = cols.map((col, i) => col.padEnd(widths[i])).join('  ')
    this.logFn(header)
    this.logFn('-'.repeat(header.length))

    // Output rows
    for (const row of rows) {
      const line = cols
        .map((col, i) => String(row[col] ?? '').padEnd(widths[i]))
        .join('  ')
      this.logFn(line)
    }
  }

  /**
   * Output a warning message
   */
  warning(message: string, details?: OutputData): void {
    this.status({ details, message, status: 'warning' })
  }

  /**
   * Colorize an indicator based on its type
   */
  private colorizeIndicator(indicator: string, type: IndicatorType): string {
    const colorMap: Record<IndicatorType, keyof typeof Colors> = {
      error: 'red',
      info: 'blue',
      success: 'green',
      warning: 'yellow',
    }

    return colorize(indicator, colorMap[type])
  }
}

/**
 * Format an object for human-readable output
 */
function formatObject(obj: OutputData, indent = 0): string {
  const prefix = '  '.repeat(indent)
  const lines: string[] = []

  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) {
      lines.push(`${prefix}${key}: -`)
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      lines.push(`${prefix}${key}:`, formatObject(value as OutputData, indent + 1))
    } else if (Array.isArray(value)) {
      lines.push(`${prefix}${key}: [${value.join(', ')}]`)
    } else {
      lines.push(`${prefix}${key}: ${String(value)}`)
    }
  }

  return lines.join('\n')
}

/**
 * Create an output formatter based on the --json flag
 */
export function createFormatter(
  logFn: (message: string) => void,
  jsonMode: boolean,
): OutputFormatter {
  return new OutputFormatter(logFn, jsonMode ? 'json' : 'human')
}

/**
 * Format a duration in milliseconds to human-readable string
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`
  }

  if (ms < 60_000) {
    const seconds = Math.floor(ms / 1000)
    const remainingMs = ms % 1000
    return remainingMs > 0 ? `${seconds}.${Math.floor(remainingMs / 100)}s` : `${seconds}s`
  }

  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.floor((ms % 60_000) / 1000)
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

/**
 * Format a count with singular/plural label
 */
export function formatCount(count: number, singular: string, plural?: string): string {
  const label = count === 1 ? singular : (plural ?? `${singular}s`)
  return `${count} ${label}`
}

/**
 * Progress event from Claude Code streaming
 */
export interface ProgressEvent {
  content?: string
  elapsedMs: number
  isError?: boolean
  name?: string
  target?: string
  type: 'assistant' | 'complete' | 'error' | 'start' | 'tool'
}

/**
 * Progress display for real-time Claude Code execution feedback
 */
export class ProgressDisplay {
  private readonly logFn: (message: string) => void
  private readonly startTime: number
  private toolCount = 0

  constructor(logFn: (message: string) => void) {
    this.logFn = logFn
    this.startTime = Date.now()
  }

  /**
   * Display an assistant message (thinking/reasoning)
   */
  assistant(content: string): void {
    const truncated = this.truncate(content, 60)
    this.logFn(`  ${this.formatElapsed()} ${colorize('Thinking', 'blue')}: ${truncated}`)
  }

  /**
   * Display completion summary
   */
  complete(success: boolean, details?: { costUsd?: number; sessionId?: string }): void {
    const elapsed = formatDuration(this.getElapsedMs())
    const icon = success ? colorize(Indicators.success, 'green') : colorize(Indicators.error, 'red')
    const status = success ? 'completed' : 'failed'

    let message = `${icon} Execution ${status} in ${elapsed}`
    if (this.toolCount > 0) {
      message += ` (${this.toolCount} tool calls)`
    }

    this.logFn(message)

    if (details?.costUsd) {
      this.logFn(`  ${colorize('Cost', 'gray')}: $${details.costUsd.toFixed(4)}`)
    }

    if (details?.sessionId) {
      this.logFn(`  ${colorize('Session', 'gray')}: ${details.sessionId}`)
    }
  }

  /**
   * Display an error
   */
  error(message: string): void {
    this.logFn(`  ${this.formatElapsed()} ${colorize(Indicators.error, 'red')} ${message}`)
  }

  /**
   * Get elapsed time since display was created
   */
  getElapsedMs(): number {
    return Date.now() - this.startTime
  }

  /**
   * Display start message
   */
  start(issueNumber: number): void {
    this.logFn(`${colorize(Indicators.info, 'blue')} Executing task #${issueNumber}...`)
  }

  /**
   * Display timeout warning
   */
  timeout(sessionId?: string): void {
    this.logFn(`  ${this.formatElapsed()} ${colorize(Indicators.warning, 'yellow')} Execution timed out`)
    if (sessionId) {
      this.logFn(`  ${colorize('Session', 'gray')}: ${sessionId} (use --continue to resume)`)
    }
  }

  /**
   * Display a tool invocation
   */
  tool(name: string, target?: string): void {
    this.toolCount++
    const targetStr = target ? `: ${this.truncate(target, 50)}` : ''
    this.logFn(`  ${this.formatElapsed()} ${colorize(name, 'cyan')}${targetStr}`)
  }

  /**
   * Format elapsed time for display
   */
  private formatElapsed(): string {
    const elapsed = this.getElapsedMs()
    const seconds = Math.floor(elapsed / 1000)
    return colorize(`[${seconds}s]`, 'gray')
  }

  /**
   * Truncate string with ellipsis
   */
  private truncate(str: string, maxLength: number): string {
    // Remove newlines and extra whitespace
    const cleaned = str.replaceAll(/\s+/g, ' ').trim()
    if (cleaned.length <= maxLength) {
      return cleaned
    }

    return cleaned.slice(0, maxLength - 3) + '...'
  }
}

/**
 * Create a callback for streaming events that updates progress display
 */
export function createProgressCallback(
  display: ProgressDisplay,
): (event: { content?: string; isError?: boolean; name?: string; toolInput?: Record<string, unknown>; type: string }) => void {
  return (event) => {
    switch (event.type) {
      case 'error': {
        display.error(event.content || 'Unknown error')
        break
      }

      case 'tool_use': {
        // Extract target from tool input
        let target: string | undefined
        if (event.toolInput) {
          // Common patterns for file targets
          target = (event.toolInput.file_path as string)
            || (event.toolInput.path as string)
            || (event.toolInput.command as string)
            || (event.toolInput.pattern as string)
        }

        display.tool(event.name || 'Unknown', target)
        break
      }

      // Skip assistant messages by default (too verbose)
      // case 'assistant':
      //   if (event.content) {
      //     display.assistant(event.content)
      //   }
      //   break
    }
  }
}
