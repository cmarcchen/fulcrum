/**
 * Process management module using execa
 * Provides subprocess spawning with process groups and graceful timeouts
 */

import { execa, type Result, type ResultPromise } from 'execa'
import path from 'node:path'

import { ClaudeError, ConfigError } from './errors.js'
import { createContextLogger, getLogger, type LogContext } from './logger.js'

/**
 * Default graceful shutdown timeout in milliseconds (30 seconds)
 */
export const DEFAULT_GRACEFUL_TIMEOUT = 30_000

/**
 * Allowlist of commands that can be executed
 * This prevents arbitrary command execution
 */
const ALLOWED_COMMANDS = new Set([
  // Core Fulcrum commands
  'claude', // Claude Code CLI
  // Safe Unix utilities (used in tests and scripts)
  'echo', // Output text
  'false', // Exit failure

  'gh', // GitHub CLI
  'git', // Git operations
  // Package management
  'node', // Node.js runtime

  'npm', // Package management
  'npx', // Package runner
  'pwd', // Print working directory
  'sleep', // Wait (for timeouts in tests)
  'true', // Exit success
])

/**
 * Validate that a command is in the allowlist
 * @throws ConfigError if command is not allowed
 */
function validateCommand(command: string): void {
  const baseCommand = path.basename(command)
  if (!ALLOWED_COMMANDS.has(baseCommand)) {
    throw new ConfigError(
      'INVALID_CONFIG',
      `Command not allowed: ${command}. Allowed commands: ${[...ALLOWED_COMMANDS].join(', ')}`,
    )
  }
}

/**
 * Result of a spawned process
 */
export interface ProcessResult {
  command: string
  durationMs: number
  exitCode: number
  killed: boolean
  signal?: string
  stderr: string
  stdout: string
  timedOut: boolean
}

/**
 * Claude Code stream event types
 * Based on --output-format stream-json documentation
 */
export type ClaudeStreamEventType =
  | 'assistant'
  | 'error'
  | 'result'
  | 'system'
  | 'tool_result'
  | 'tool_use'
  | 'user'

/**
 * Claude Code stream event
 */
export interface ClaudeStreamEvent {
  content?: string
  costUsd?: number
  durationMs?: number
  id?: string
  inputTokens?: number
  isError?: boolean
  name?: string
  outputTokens?: number
  result?: string
  sessionId?: string
  toolInput?: Record<string, unknown>
  type: ClaudeStreamEventType
}

/**
 * Callback for Claude stream events
 */
export type ClaudeStreamCallback = (event: ClaudeStreamEvent) => void

/**
 * Extended result with streaming data
 */
export interface StreamingProcessResult extends ProcessResult {
  events: ClaudeStreamEvent[]
  sessionId?: string
  totalCostUsd?: number
  totalInputTokens?: number
  totalOutputTokens?: number
}

/**
 * Options for spawning a process
 */
export interface SpawnOptions {
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  gracefulTimeoutMs?: number
  logContext?: LogContext
  timeoutMs?: number
}

/**
 * Active process handle for management
 */
export interface ProcessHandle {
  kill: (signal?: NodeJS.Signals) => void
  pid: number | undefined
  result: Promise<ProcessResult>
}

/**
 * Convert execa result to ProcessResult
 */
function toProcessResult(
  command: string,
  result: {
    durationMs?: number
    exitCode: number
    killed: boolean
    signal?: string
    stderr: string
    stdout: string
    timedOut: boolean
  },
): ProcessResult {
  return {
    command,
    durationMs: result.durationMs ?? 0,
    exitCode: result.exitCode,
    killed: result.killed,
    signal: result.signal,
    stderr: result.stderr,
    stdout: result.stdout,
    timedOut: result.timedOut,
  }
}

/**
 * Spawn a subprocess with process group management and graceful timeout
 *
 * Features:
 * - Process groups: Child processes are killed when parent is killed
 * - Graceful timeout: SIGTERM first, then SIGKILL after grace period
 * - Exit code capture: Returns process exit code and signal
 *
 * @param command - The command to execute
 * @param options - Spawn options including timeout and environment
 * @returns ProcessHandle with kill method and result promise
 */
export function spawnProcess(
  command: string,
  options: SpawnOptions = {},
): ProcessHandle {
  const {
    args = [],
    cwd,
    env,
    gracefulTimeoutMs = DEFAULT_GRACEFUL_TIMEOUT,
    logContext,
    timeoutMs,
  } = options

  const logger = logContext
    ? createContextLogger(getLogger(), logContext)
    : getLogger()

  // Security: Validate command is in allowlist
  validateCommand(command)

  const startTime = Date.now()

  logger.debug({ args, command, cwd, timeoutMs }, 'Spawning process')

  // Spawn with process group (detached: false keeps it in same group)
  // killSignal and forceKillAfterDelay handle graceful shutdown
  const subprocess: ResultPromise = execa(command, args, {
    cleanup: true, // Clean up on parent exit
    cwd,
    env: env ? { ...process.env, ...env } : undefined,
    forceKillAfterDelay: gracefulTimeoutMs, // SIGKILL after grace period
    killSignal: 'SIGTERM', // Start with SIGTERM
    reject: false, // Don't throw on non-zero exit
    stdin: 'ignore', // Prevents subprocess from waiting for stdin
    timeout: timeoutMs,
  })

  const resultPromise = subprocess.then(
    (result: Result) => {
      const durationMs = result.durationMs ?? Date.now() - startTime

      logger.debug(
        {
          durationMs,
          exitCode: result.exitCode,
          isTerminated: result.isTerminated,
          timedOut: result.timedOut,
        },
        'Process completed',
      )

      return toProcessResult(command, {
        durationMs,
        exitCode: result.exitCode ?? 0,
        killed: result.isTerminated,
        signal: result.isTerminated ? 'SIGTERM' : undefined,
        stderr: String(result.stderr ?? ''),
        stdout: String(result.stdout ?? ''),
        timedOut: result.timedOut,
      })
    },
    (error: Result) => {
      const durationMs = error.durationMs ?? Date.now() - startTime

      logger.warn(
        {
          durationMs,
          exitCode: error.exitCode,
          isTerminated: error.isTerminated,
          timedOut: error.timedOut,
        },
        'Process failed',
      )

      return toProcessResult(command, {
        durationMs,
        exitCode: error.exitCode ?? 1,
        killed: error.isTerminated ?? false,
        signal: error.isTerminated ? 'SIGTERM' : undefined,
        stderr: String(error.stderr ?? ''),
        stdout: String(error.stdout ?? ''),
        timedOut: error.timedOut ?? false,
      })
    },
  )

  return {
    kill(signal: NodeJS.Signals = 'SIGTERM') {
      logger.debug({ pid: subprocess.pid, signal }, 'Killing process')
      subprocess.kill(signal)
    },
    pid: subprocess.pid,
    result: resultPromise,
  }
}

/**
 * Spawn a process and wait for completion
 * Convenience wrapper around spawnProcess
 */
export async function runProcess(
  command: string,
  options: SpawnOptions = {},
): Promise<ProcessResult> {
  const handle = spawnProcess(command, options)
  return handle.result
}

/**
 * Spawn Claude Code CLI in non-interactive mode
 *
 * @param prompt - The prompt to send to Claude
 * @param options - Spawn options
 * @returns ProcessHandle for the Claude process
 */
export function spawnClaudeCode(
  prompt: string,
  options: SpawnOptions = {},
): ProcessHandle {
  const { args = [], ...rest } = options

  // Claude Code uses --print flag for non-interactive mode
  const claudeArgs = ['--print', prompt, ...args]

  return spawnProcess('claude', {
    ...rest,
    args: claudeArgs,
  })
}

/**
 * Run Claude Code and wait for completion
 *
 * @param prompt - The prompt to send to Claude
 * @param options - Spawn options including timeout
 * @returns ProcessResult from Claude execution
 * @throws ClaudeError if execution fails
 */
export async function runClaudeCode(
  prompt: string,
  options: SpawnOptions = {},
): Promise<ProcessResult> {
  const handle = spawnClaudeCode(prompt, options)
  const result = await handle.result

  if (result.timedOut) {
    throw new ClaudeError(
      'TIMEOUT',
      `Claude Code execution timed out after ${options.timeoutMs ?? 'unknown'}ms`,
    )
  }

  if (result.exitCode !== 0 && !result.killed) {
    throw new ClaudeError(
      'EXECUTION_FAILED',
      `Claude Code exited with code ${result.exitCode}: ${result.stderr || result.stdout}`,
    )
  }

  return result
}

/**
 * Options for streaming Claude Code execution
 */
export interface StreamingClaudeOptions extends SpawnOptions {
  onEvent?: ClaudeStreamCallback
  sessionId?: string
}

/**
 * Parse a line of stream-json output into a ClaudeStreamEvent
 */
function parseStreamEvent(line: string): ClaudeStreamEvent | null {
  if (!line.trim()) return null

  try {
    const parsed = JSON.parse(line) as Record<string, unknown>

    // Map the parsed JSON to our event structure
    const event: ClaudeStreamEvent = {
      type: (parsed.type as ClaudeStreamEventType) || 'system',
    }

    // Common fields
    if (parsed.id) event.id = String(parsed.id)
    if (parsed.session_id) event.sessionId = String(parsed.session_id)
    if (parsed.content) event.content = String(parsed.content)

    // Tool-specific fields
    if (parsed.name) event.name = String(parsed.name)
    if (parsed.input) event.toolInput = parsed.input as Record<string, unknown>
    if (parsed.result) event.result = String(parsed.result)
    if (parsed.is_error) event.isError = Boolean(parsed.is_error)

    // Usage fields
    if (parsed.usage) {
      const usage = parsed.usage as Record<string, unknown>
      if (usage.input_tokens) event.inputTokens = Number(usage.input_tokens)
      if (usage.output_tokens) event.outputTokens = Number(usage.output_tokens)
      if (usage.total_cost_usd) event.costUsd = Number(usage.total_cost_usd)
    }

    // Duration
    if (parsed.duration_ms) event.durationMs = Number(parsed.duration_ms)

    return event
  } catch {
    // Not valid JSON, ignore
    return null
  }
}

/**
 * Run Claude Code with streaming JSON output
 * Provides real-time visibility into execution progress
 *
 * @param prompt - The prompt to send to Claude
 * @param options - Streaming options including event callback
 * @returns StreamingProcessResult with captured events
 */
export async function runClaudeCodeStreaming(
  prompt: string,
  options: StreamingClaudeOptions = {},
): Promise<StreamingProcessResult> {
  const { args = [], onEvent, sessionId, ...spawnOpts } = options
  const logger = spawnOpts.logContext
    ? createContextLogger(getLogger(), spawnOpts.logContext)
    : getLogger()

  // Build args with stream-json format
  // Note: prompt must be at the end as a positional argument
  const claudeArgs = [
    '--print',
    '--output-format', 'stream-json',
    '--verbose',
    ...args,
  ]

  // Add session ID if provided
  if (sessionId) {
    claudeArgs.push('--session-id', sessionId)
  }

  // Add prompt as the final positional argument
  claudeArgs.push(prompt)

  logger.debug({ sessionId }, 'Starting Claude Code with streaming output')

  const events: ClaudeStreamEvent[] = []
  let capturedSessionId: string | undefined
  let totalInputTokens = 0
  let totalOutputTokens = 0
  let totalCostUsd = 0
  let stdoutBuffer = ''

  // Security: Validate command is in allowlist
  validateCommand('claude')

  const startTime = Date.now()

  // Spawn with streaming - must enable stdio pipes and ignore stdin
  const subprocess = execa('claude', claudeArgs, {
    cleanup: true,
    cwd: spawnOpts.cwd,
    env: spawnOpts.env ? { ...process.env, ...spawnOpts.env } : undefined,
    forceKillAfterDelay: spawnOpts.gracefulTimeoutMs ?? DEFAULT_GRACEFUL_TIMEOUT,
    killSignal: 'SIGTERM',
    reject: false,
    stderr: 'pipe',
    stdin: 'ignore', // Critical: prevents Claude from waiting for stdin
    stdout: 'pipe',
    timeout: spawnOpts.timeoutMs,
  })

  // Process stdout line by line
  if (subprocess.stdout) {
    subprocess.stdout.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString()

      // Process complete lines
      const lines = stdoutBuffer.split('\n')
      stdoutBuffer = lines.pop() || '' // Keep incomplete line in buffer

      for (const line of lines) {
        const event = parseStreamEvent(line)
        if (event) {
          events.push(event)

          // Track session ID
          if (event.sessionId && !capturedSessionId) {
            capturedSessionId = event.sessionId
            logger.debug({ sessionId: capturedSessionId }, 'Session ID captured')
          }

          // Accumulate usage stats
          if (event.inputTokens) totalInputTokens += event.inputTokens
          if (event.outputTokens) totalOutputTokens += event.outputTokens
          if (event.costUsd) totalCostUsd += event.costUsd

          // Log tool usage for visibility
          if (event.type === 'tool_use' && event.name) {
            logger.debug({ tool: event.name }, 'Tool invoked')
          }

          // Call event callback if provided
          if (onEvent) {
            try {
              onEvent(event)
            } catch (callbackError) {
              logger.warn({ error: callbackError }, 'Event callback error')
            }
          }
        }
      }
    })
  }

  // Wait for process to complete
  const result = await subprocess

  const durationMs = result.durationMs ?? Date.now() - startTime

  // Process any remaining buffered content
  if (stdoutBuffer.trim()) {
    const event = parseStreamEvent(stdoutBuffer)
    if (event) {
      events.push(event)
      if (onEvent) {
        try {
          onEvent(event)
        } catch {
          // Ignore callback errors
        }
      }
    }
  }

  logger.info(
    {
      durationMs,
      eventCount: events.length,
      exitCode: result.exitCode,
      sessionId: capturedSessionId,
      timedOut: result.timedOut,
      totalCostUsd,
    },
    'Claude Code streaming execution completed',
  )

  const streamingResult: StreamingProcessResult = {
    command: 'claude',
    durationMs,
    events,
    exitCode: result.exitCode ?? 0,
    killed: result.isTerminated ?? false,
    sessionId: capturedSessionId,
    signal: result.isTerminated ? 'SIGTERM' : undefined,
    stderr: String(result.stderr ?? ''),
    stdout: String(result.stdout ?? ''),
    timedOut: result.timedOut ?? false,
    totalCostUsd: totalCostUsd > 0 ? totalCostUsd : undefined,
    totalInputTokens: totalInputTokens > 0 ? totalInputTokens : undefined,
    totalOutputTokens: totalOutputTokens > 0 ? totalOutputTokens : undefined,
  }

  // Don't throw on timeout - return partial results for debugging
  if (result.timedOut) {
    logger.warn(
      { eventCount: events.length, sessionId: capturedSessionId },
      'Claude Code timed out - partial results available',
    )
  }

  return streamingResult
}

/**
 * Kill a process gracefully with timeout fallback
 *
 * @param handle - The process handle to kill
 * @param gracefulTimeoutMs - Time to wait before SIGKILL (default 30s)
 * @returns Promise that resolves when process is terminated
 */
export async function killGracefully(
  handle: ProcessHandle,
  gracefulTimeoutMs: number = DEFAULT_GRACEFUL_TIMEOUT,
): Promise<ProcessResult> {
  const logger = getLogger()

  logger.debug({ gracefulTimeoutMs, pid: handle.pid }, 'Initiating graceful kill')

  // Send SIGTERM first
  handle.kill('SIGTERM')

  // Set up SIGKILL fallback
  const killTimeout = setTimeout(() => {
    logger.warn({ pid: handle.pid }, 'Graceful timeout exceeded, sending SIGKILL')
    handle.kill('SIGKILL')
  }, gracefulTimeoutMs)

  try {
    const result = await handle.result

    clearTimeout(killTimeout)

    logger.debug(
      { exitCode: result.exitCode, pid: handle.pid, signal: result.signal },
      'Process terminated',
    )

    return result
  } catch {
    clearTimeout(killTimeout)
    throw new ClaudeError('EXECUTION_FAILED', 'Failed to kill process gracefully')
  }
}
