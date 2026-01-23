/**
 * Claude Code executor module
 * Spawns Claude Code to implement changes based on issue requirements
 */

import type { Issue } from '../github/issues.js'

import { ClaudeError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import {
  type ClaudeStreamCallback,
  type ClaudeStreamEvent,
  type ProcessResult,
  runClaudeCode,
  runClaudeCodeStreaming,
  type SpawnOptions,
} from '../core/process.js'

/**
 * Default time-box for task execution (30 minutes)
 */
export const DEFAULT_TIMEBOX_MS = 30 * 60 * 1000

/**
 * Generate a unique session ID for task execution
 * Format: fulcrum-{issueNumber}-{timestamp}
 */
export function generateSessionId(issueNumber: number): string {
  const timestamp = Date.now().toString(36) // Base36 for compact representation
  return `fulcrum-${issueNumber}-${timestamp}`
}

/**
 * Result of task execution
 */
export interface ExecutionResult {
  durationMs: number
  events?: ClaudeStreamEvent[]
  exitCode: number
  issueNumber: number
  output: string
  sessionId?: string
  success: boolean
  timedOut: boolean
  totalCostUsd?: number
  totalInputTokens?: number
  totalOutputTokens?: number
}

/**
 * Re-export stream event type for consumers
 */
export type { ClaudeStreamCallback, ClaudeStreamEvent } from '../core/process.js'

/**
 * Options for task execution
 */
export interface ExecutionOptions {
  cwd?: string
  onEvent?: ClaudeStreamCallback
  sessionId?: string
  streaming?: boolean
  timeoutMs?: number
}

/**
 * Build a structured prompt for Claude Code
 *
 * @param issue - Issue to implement
 * @param context - Additional context
 * @returns Formatted prompt string
 */
export function buildPrompt(
  issue: Issue,
  context: { branchName?: string; repoPath?: string } = {}
): string {
  const { branchName, repoPath } = context

  const lines: string[] = [
    `# Task: Implement Issue #${issue.number}`,
    '',
    `## Title`,
    issue.title,
    '',
  ]

  // Add issue body/description
  if (issue.body) {
    lines.push('## Description', issue.body, '')
  }

  // Add context information
  const contextLines = ['## Context']
  if (branchName) {
    contextLines.push(`- Working on branch: ${branchName}`)
  }

  if (repoPath) {
    contextLines.push(`- Repository path: ${repoPath}`)
  }

  contextLines.push(`- Issue URL: ${issue.url}`, '')
  lines.push(...contextLines)

  // Add instructions
  const instructions = [
    '## Instructions',
    '1. Read the issue description carefully',
    '2. Implement the required changes',
    '3. Write or update tests as needed',
    '4. Ensure the code follows existing patterns and style',
    '5. Commit your changes with a descriptive message',
    '',
  ]
  lines.push(...instructions)

  // Add acceptance criteria notice if present
  if (issue.hasAcceptanceCriteria) {
    const acNote = [
      '## Note',
      'This issue has acceptance criteria - ensure all criteria are met.',
      '',
    ]
    lines.push(...acNote)
  }

  return lines.join('\n')
}

/**
 * Execute a task using Claude Code
 *
 * @param issue - Issue to implement
 * @param options - Execution options
 * @returns Execution result
 */
export async function executeTask(
  issue: Issue,
  options: ExecutionOptions = {}
): Promise<ExecutionResult> {
  const logger = getLogger()
  const {
    cwd,
    onEvent,
    sessionId: providedSessionId,
    streaming = true, // Default to streaming for observability
    timeoutMs = DEFAULT_TIMEBOX_MS,
  } = options

  // Generate session ID if not provided (enables resume on timeout)
  const sessionId = providedSessionId || generateSessionId(issue.number)

  logger.info(
    { cwd, issueNumber: issue.number, sessionId, streaming, timeoutMs },
    'Starting task execution'
  )

  // Build the prompt
  const prompt = buildPrompt(issue, { repoPath: cwd })

  logger.debug(
    { issueNumber: issue.number, promptLength: prompt.length },
    'Prompt built for Claude Code'
  )

  const logContext = { issueNumber: issue.number.toString() }

  // Use streaming mode for real-time visibility
  if (streaming) {
    const streamResult = await runClaudeCodeStreaming(prompt, {
      cwd,
      logContext,
      onEvent,
      sessionId,
      timeoutMs,
    })

    logger.info(
      {
        durationMs: streamResult.durationMs,
        eventCount: streamResult.events.length,
        exitCode: streamResult.exitCode,
        issueNumber: issue.number,
        sessionId: streamResult.sessionId,
        timedOut: streamResult.timedOut,
      },
      'Claude Code streaming execution completed'
    )

    return {
      durationMs: streamResult.durationMs,
      events: streamResult.events,
      exitCode: streamResult.exitCode,
      issueNumber: issue.number,
      output: streamResult.stdout || streamResult.stderr,
      sessionId: streamResult.sessionId,
      success: streamResult.exitCode === 0 && !streamResult.timedOut,
      timedOut: streamResult.timedOut,
      totalCostUsd: streamResult.totalCostUsd,
      totalInputTokens: streamResult.totalInputTokens,
      totalOutputTokens: streamResult.totalOutputTokens,
    }
  }

  // Non-streaming mode (legacy)
  const spawnOptions: SpawnOptions = {
    cwd,
    logContext,
    timeoutMs,
  }

  let result: ProcessResult

  try {
    result = await runClaudeCode(prompt, spawnOptions)

    logger.info(
      {
        durationMs: result.durationMs,
        exitCode: result.exitCode,
        issueNumber: issue.number,
      },
      'Claude Code execution completed'
    )

    return {
      durationMs: result.durationMs,
      exitCode: result.exitCode,
      issueNumber: issue.number,
      output: result.stdout || result.stderr,
      success: result.exitCode === 0,
      timedOut: result.timedOut,
    }
  } catch (error) {
    // Handle ClaudeError from runClaudeCode
    if (error instanceof ClaudeError) {
      logger.warn(
        { code: error.code, issueNumber: issue.number, message: error.message },
        'Claude Code execution failed'
      )

      return {
        durationMs: 0,
        exitCode: 1,
        issueNumber: issue.number,
        output: error.message,
        success: false,
        timedOut: error.code === 'TIMEOUT',
      }
    }

    // Re-throw unexpected errors
    throw error
  }
}

/**
 * Execute a task with a custom prompt
 * Useful for follow-up operations or specific instructions
 *
 * @param prompt - Custom prompt to send to Claude
 * @param options - Execution options
 * @returns Process result
 */
export async function executeCustomPrompt(
  prompt: string,
  options: ExecutionOptions = {}
): Promise<ProcessResult> {
  const logger = getLogger()
  const { cwd, timeoutMs = DEFAULT_TIMEBOX_MS } = options

  logger.info(
    { cwd, promptLength: prompt.length, timeoutMs },
    'Executing custom prompt'
  )

  return runClaudeCode(prompt, {
    cwd,
    timeoutMs,
  })
}

/**
 * Run tests after implementation
 * Asks Claude to run and verify tests
 *
 * @param issueNumber - Issue number for context
 * @param options - Execution options
 * @returns Process result
 */
export async function runTestsViaClaudeCode(
  issueNumber: number,
  options: ExecutionOptions = {}
): Promise<ProcessResult> {
  const logger = getLogger()

  logger.info({ issueNumber }, 'Running tests via Claude Code')

  const testPrompt = `
# Run Tests

Please run the test suite for this project and report the results.

1. Identify the test command (npm test, yarn test, etc.)
2. Run the tests
3. Report the results (pass/fail count)
4. If tests fail, provide a summary of the failures

Focus on test results - do not make any code changes.
`

  return executeCustomPrompt(testPrompt, options)
}

/**
 * Commit changes via Claude Code
 * Asks Claude to stage and commit changes
 *
 * @param issueNumber - Issue number for commit message
 * @param options - Execution options
 * @returns Process result
 */
export async function commitViaClaudeCode(
  issueNumber: number,
  options: ExecutionOptions = {}
): Promise<ProcessResult> {
  const logger = getLogger()

  logger.info({ issueNumber }, 'Committing changes via Claude Code')

  const commitPrompt = `
# Commit Changes

Please commit the changes made for issue #${issueNumber}.

1. Stage all relevant changed files
2. Write a descriptive commit message that:
   - References issue #${issueNumber}
   - Summarizes what was implemented
   - Follows conventional commit format if the project uses it
3. Create the commit

Do not push - just create a local commit.
`

  return executeCustomPrompt(commitPrompt, options)
}
