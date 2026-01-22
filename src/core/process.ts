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
