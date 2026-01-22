/**
 * Test execution module for worker task validation
 * Runs project tests and captures results
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { TaskError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { type ProcessResult, runProcess } from '../core/process.js'

/**
 * Test execution result
 */
export interface TestResult {
  durationMs: number
  exitCode: number
  failedCount: number
  output: string
  passedCount: number
  success: boolean
  timedOut: boolean
  totalCount: number
}

/**
 * Test framework detection result
 */
export interface TestFramework {
  command: string
  framework: string
}

/**
 * Default test timeout (5 minutes)
 */
export const DEFAULT_TEST_TIMEOUT_MS = 5 * 60 * 1000

/**
 * Detect the test framework and command for a project
 *
 * @param cwd - Working directory
 * @returns Test framework info or null if not detected
 */
export async function detectTestFramework(
  cwd: string = process.cwd()
): Promise<null | TestFramework> {
  const logger = getLogger()

  logger.debug({ cwd }, 'Detecting test framework')

  // Check for package.json
  const packageJsonPath = join(cwd, 'package.json')
  if (!existsSync(packageJsonPath)) {
    logger.debug('No package.json found')
    return null
  }

  // Read package.json to detect test script
  try {
    const { readFile } = await import('node:fs/promises')
    const content = await readFile(packageJsonPath, 'utf8')
    const pkg = JSON.parse(content) as {
      devDependencies?: Record<string, string>
      scripts?: Record<string, string>
    }

    // Check for test script
    if (pkg.scripts?.test) {
      const testScript = pkg.scripts.test

      // Detect framework from test script or devDependencies
      let framework = 'unknown'

      if (testScript.includes('mocha') || pkg.devDependencies?.mocha) {
        framework = 'mocha'
      } else if (testScript.includes('jest') || pkg.devDependencies?.jest) {
        framework = 'jest'
      } else if (testScript.includes('vitest') || pkg.devDependencies?.vitest) {
        framework = 'vitest'
      } else if (testScript.includes('ava') || pkg.devDependencies?.ava) {
        framework = 'ava'
      }

      logger.info({ command: 'npm test', framework }, 'Test framework detected')

      return {
        command: 'npm test',
        framework,
      }
    }

    logger.debug('No test script found in package.json')
    return null
  } catch (error) {
    logger.warn({ error }, 'Failed to read package.json')
    return null
  }
}

/**
 * Parse test output to extract pass/fail counts
 * Handles multiple test framework output formats
 *
 * @param output - Test command output
 * @param framework - Test framework name
 * @returns Parsed counts
 */
export function parseTestOutput(
  output: string,
  framework: string = 'unknown'
): { failed: number; passed: number; total: number } {
  const logger = getLogger()

  // Default values
  let passed = 0
  let failed = 0

  // Mocha format: "X passing" and "Y failing"
  const mochaPassMatch = output.match(/(\d+)\s+passing/i)
  const mochaFailMatch = output.match(/(\d+)\s+failing/i)

  if (mochaPassMatch) {
    passed = Number.parseInt(mochaPassMatch[1], 10)
  }

  if (mochaFailMatch) {
    failed = Number.parseInt(mochaFailMatch[1], 10)
  }

  // Jest format: "Tests: X passed, Y failed, Z total"
  const jestMatch = output.match(
    /Tests:\s*(\d+)\s*passed(?:,\s*(\d+)\s*failed)?/i
  )
  if (jestMatch) {
    passed = Number.parseInt(jestMatch[1], 10)
    failed = jestMatch[2] ? Number.parseInt(jestMatch[2], 10) : 0
  }

  // Vitest format similar to Jest
  const vitestMatch = output.match(/(\d+)\s+passed.*?(\d+)?\s*failed/i)
  if (vitestMatch) {
    passed = Number.parseInt(vitestMatch[1], 10)
    failed = vitestMatch[2] ? Number.parseInt(vitestMatch[2], 10) : 0
  }

  const total = passed + failed

  logger.debug(
    { failed, framework, passed, total },
    'Parsed test output'
  )

  return { failed, passed, total }
}

/**
 * Run tests for the project
 *
 * @param cwd - Working directory
 * @param options - Test options
 * @returns Test result
 */
export async function runTests(
  cwd: string = process.cwd(),
  options: { timeoutMs?: number } = {}
): Promise<TestResult> {
  const logger = getLogger()
  const { timeoutMs = DEFAULT_TEST_TIMEOUT_MS } = options

  logger.info({ cwd, timeoutMs }, 'Running tests')

  // Detect test framework
  const framework = await detectTestFramework(cwd)

  if (!framework) {
    throw new TaskError(
      'TEST_FAILED',
      'No test framework detected',
      'Ensure package.json has a "test" script defined'
    )
  }

  // Run tests using npm
  const result: ProcessResult = await runProcess('npm', {
    args: ['test'],
    cwd,
    timeoutMs,
  })

  // Parse output
  const output = result.stdout + '\n' + result.stderr
  const counts = parseTestOutput(output, framework.framework)

  const testResult: TestResult = {
    durationMs: result.durationMs,
    exitCode: result.exitCode,
    failedCount: counts.failed,
    output,
    passedCount: counts.passed,
    success: result.exitCode === 0,
    timedOut: result.timedOut,
    totalCount: counts.total,
  }

  logger.info(
    {
      durationMs: testResult.durationMs,
      failed: testResult.failedCount,
      passed: testResult.passedCount,
      success: testResult.success,
    },
    'Test execution completed'
  )

  return testResult
}

/**
 * Check if tests pass without running full suite
 * Useful for quick validation
 *
 * @param cwd - Working directory
 * @returns true if tests pass
 */
export async function testsPass(cwd: string = process.cwd()): Promise<boolean> {
  try {
    const result = await runTests(cwd)
    return result.success
  } catch {
    return false
  }
}

/**
 * Get test summary string for logging/display
 *
 * @param result - Test result
 * @returns Summary string
 */
export function formatTestSummary(result: TestResult): string {
  if (result.timedOut) {
    return `Tests timed out after ${Math.round(result.durationMs / 1000)}s`
  }

  if (result.success) {
    return `Tests passed: ${result.passedCount}/${result.totalCount} (${Math.round(result.durationMs / 1000)}s)`
  }

  return `Tests failed: ${result.failedCount}/${result.totalCount} failed (${Math.round(result.durationMs / 1000)}s)`
}
