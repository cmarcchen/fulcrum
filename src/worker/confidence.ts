/**
 * Confidence scoring module
 * Determines PASS/FAIL confidence for completed work
 */

import type { ExecutionResult } from './executor.js'
import type { TestResult } from './testing.js'

import { getLogger } from '../core/logger.js'

/**
 * Confidence level
 */
export type ConfidenceLevel = 'FAIL' | 'PASS'

/**
 * Confidence assessment result
 */
export interface ConfidenceResult {
  factors: ConfidenceFactor[]
  level: ConfidenceLevel
  reasoning: string
  score: number
}

/**
 * Individual factor contributing to confidence
 */
export interface ConfidenceFactor {
  impact: 'negative' | 'neutral' | 'positive'
  name: string
  weight: number
}

/**
 * Input data for confidence assessment
 */
export interface ConfidenceInput {
  changesCommitted: boolean
  executionResult: ExecutionResult | null
  testResult: null | TestResult
  timedOut: boolean
}

/**
 * Confidence thresholds
 */
export const PASS_THRESHOLD = 0.7
export const WEIGHTS = {
  changesCommitted: 0.2,
  executionSuccess: 0.3,
  noTimeout: 0.2,
  testsPass: 0.3,
} as const

const logger = getLogger()

/**
 * Assess confidence for completed work
 *
 * Per FR12:
 * - PASS: tests pass AND changes committed AND no errors
 * - FAIL: tests fail OR timeout occurred OR errors encountered
 */
export function assessConfidence(input: ConfidenceInput): ConfidenceResult {
  const factors: ConfidenceFactor[] = []
  let score = 0
  let hardFail = false

  // Factor 1: Execution success
  if (input.executionResult) {
    if (input.executionResult.success) {
      factors.push({
        impact: 'positive',
        name: 'execution_success',
        weight: WEIGHTS.executionSuccess,
      })
      score += WEIGHTS.executionSuccess
    } else {
      factors.push({
        impact: 'negative',
        name: 'execution_failed',
        weight: WEIGHTS.executionSuccess,
      })
      hardFail = true // Execution failure forces FAIL
    }
  } else {
    factors.push({
      impact: 'negative',
      name: 'no_execution',
      weight: WEIGHTS.executionSuccess,
    })
    hardFail = true // No execution forces FAIL
  }

  // Factor 2: Tests pass
  if (input.testResult) {
    if (input.testResult.success && input.testResult.failedCount === 0) {
      factors.push({
        impact: 'positive',
        name: 'tests_pass',
        weight: WEIGHTS.testsPass,
      })
      score += WEIGHTS.testsPass
    } else if (input.testResult.failedCount > 0) {
      factors.push({
        impact: 'negative',
        name: 'tests_failed',
        weight: WEIGHTS.testsPass,
      })
      hardFail = true // Test failure forces FAIL
    } else {
      // Tests ran but result unclear
      factors.push({
        impact: 'neutral',
        name: 'tests_inconclusive',
        weight: WEIGHTS.testsPass,
      })
      score += WEIGHTS.testsPass * 0.5
    }
  } else {
    // No test result - neutral impact (not a hard fail)
    factors.push({
      impact: 'neutral',
      name: 'no_tests',
      weight: WEIGHTS.testsPass,
    })
    score += WEIGHTS.testsPass * 0.5
  }

  // Factor 3: Changes committed
  if (input.changesCommitted) {
    factors.push({
      impact: 'positive',
      name: 'changes_committed',
      weight: WEIGHTS.changesCommitted,
    })
    score += WEIGHTS.changesCommitted
  } else {
    factors.push({
      impact: 'negative',
      name: 'no_commits',
      weight: WEIGHTS.changesCommitted,
    })
  }

  // Factor 4: No timeout
  if (input.timedOut) {
    factors.push({
      impact: 'negative',
      name: 'timed_out',
      weight: WEIGHTS.noTimeout,
    })
    hardFail = true // Timeout forces FAIL
  } else {
    factors.push({
      impact: 'positive',
      name: 'completed_in_time',
      weight: WEIGHTS.noTimeout,
    })
    score += WEIGHTS.noTimeout
  }

  // Determine level: hard failures override score-based assessment
  const level: ConfidenceLevel = hardFail ? 'FAIL' : (score >= PASS_THRESHOLD ? 'PASS' : 'FAIL')

  // Generate reasoning
  const reasoning = generateReasoning(factors, score, level)

  logger.info(
    {
      factors: factors.map((f) => `${f.name}:${f.impact}`),
      level,
      score: Math.round(score * 100),
    },
    'Confidence assessed'
  )

  return {
    factors,
    level,
    reasoning,
    score,
  }
}

/**
 * Generate human-readable reasoning for confidence level
 */
function generateReasoning(
  factors: ConfidenceFactor[],
  score: number,
  level: ConfidenceLevel
): string {
  const positive = factors.filter((f) => f.impact === 'positive')
  const negative = factors.filter((f) => f.impact === 'negative')

  const parts: string[] = []

  if (level === 'PASS') {
    parts.push(`Confidence: PASS (${Math.round(score * 100)}%)`)

    if (positive.length > 0) {
      const names = positive.map((f) => formatFactorName(f.name))
      parts.push(`Positive factors: ${names.join(', ')}`)
    }

    if (negative.length > 0) {
      const names = negative.map((f) => formatFactorName(f.name))
      parts.push(`Concerns: ${names.join(', ')}`)
    }
  } else {
    parts.push(`Confidence: FAIL (${Math.round(score * 100)}%)`)

    if (negative.length > 0) {
      const names = negative.map((f) => formatFactorName(f.name))
      parts.push(`Issues: ${names.join(', ')}`)
    }

    if (positive.length > 0) {
      const names = positive.map((f) => formatFactorName(f.name))
      parts.push(`Partial success: ${names.join(', ')}`)
    }
  }

  return parts.join('. ')
}

/**
 * Format factor name for display
 */
function formatFactorName(name: string): string {
  return name
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/**
 * Check if there are any commits on the branch
 */
export async function hasCommits(cwd?: string): Promise<boolean> {
  const { runProcess } = await import('../core/process.js')

  try {
    // Get current branch
    const branchResult = await runProcess('git', {
      args: ['rev-parse', '--abbrev-ref', 'HEAD'],
      cwd,
      timeoutMs: 5000,
    })

    if (branchResult.exitCode !== 0) {
      return false
    }

    const branch = branchResult.stdout.trim()

    // Check if branch has commits ahead of main
    const result = await runProcess('git', {
      args: ['rev-list', '--count', `main..${branch}`],
      cwd,
      timeoutMs: 5000,
    })

    if (result.exitCode !== 0) {
      // Try master instead
      const masterResult = await runProcess('git', {
        args: ['rev-list', '--count', `master..${branch}`],
        cwd,
        timeoutMs: 5000,
      })

      if (masterResult.exitCode === 0) {
        const count = Number.parseInt(masterResult.stdout.trim(), 10)
        return count > 0
      }

      return false
    }

    const count = Number.parseInt(result.stdout.trim(), 10)
    return count > 0
  } catch {
    logger.warn('Failed to check for commits')
    return false
  }
}

/**
 * Get confidence label for GitHub
 */
export function getConfidenceLabel(level: ConfidenceLevel): string {
  return level === 'PASS' ? 'fulcrum:pass' : 'fulcrum:fail'
}
