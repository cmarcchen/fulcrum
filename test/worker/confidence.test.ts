import { expect } from 'chai'

import type { ExecutionResult } from '../../src/worker/executor.js'
import type { TestResult } from '../../src/worker/testing.js'

import {
  assessConfidence,
  type ConfidenceInput,
  type ConfidenceLevel,
  type ConfidenceResult,
  getConfidenceLabel,
  PASS_THRESHOLD,
  WEIGHTS,
} from '../../src/worker/confidence.js'

// Helper to create mock execution result
function mockExecution(success: boolean): ExecutionResult {
  return {
    durationMs: 1000,
    exitCode: success ? 0 : 1,
    issueNumber: 123,
    output: success ? 'done' : 'error',
    success,
    timedOut: false,
  }
}

// Helper to create mock test result
function mockTestResult(passed: number, failed: number): TestResult {
  return {
    durationMs: 500,
    exitCode: failed > 0 ? 1 : 0,
    failedCount: failed,
    output: `${passed} passing, ${failed} failing`,
    passedCount: passed,
    success: failed === 0,
    timedOut: false,
    totalCount: passed + failed,
  }
}

describe('Confidence Scoring', () => {
  describe('PASS_THRESHOLD', () => {
    it('is set to 0.7 (70%)', () => {
      expect(PASS_THRESHOLD).to.equal(0.7)
    })
  })

  describe('WEIGHTS', () => {
    it('has weights for all factors', () => {
      expect(WEIGHTS).to.have.property('executionSuccess')
      expect(WEIGHTS).to.have.property('testsPass')
      expect(WEIGHTS).to.have.property('changesCommitted')
      expect(WEIGHTS).to.have.property('noTimeout')
    })

    it('weights sum to 1', () => {
      const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0)
      expect(sum).to.equal(1)
    })
  })

  describe('assessConfidence', () => {
    it('returns PASS when all factors positive', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: mockTestResult(5, 0),
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('PASS')
      expect(result.score).to.equal(1)
      expect(result.factors).to.have.lengthOf(4)
    })

    it('returns FAIL when execution fails', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(false),
        testResult: null,
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('FAIL')
      expect(result.factors.some((f) => f.name === 'execution_failed')).to.be.true
    })

    it('returns FAIL when tests fail', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: mockTestResult(2, 3),
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('FAIL')
      expect(result.factors.some((f) => f.name === 'tests_failed')).to.be.true
    })

    it('returns FAIL when timed out', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: null,
        timedOut: true,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('FAIL')
      expect(result.factors.some((f) => f.name === 'timed_out')).to.be.true
    })

    it('tracks no_commits factor when no commits', () => {
      const input: ConfidenceInput = {
        changesCommitted: false,
        executionResult: mockExecution(true),
        testResult: mockTestResult(5, 0),
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.factors.some((f) => f.name === 'no_commits')).to.be.true
    })

    it('handles no execution result', () => {
      const input: ConfidenceInput = {
        changesCommitted: false,
        executionResult: null,
        testResult: null,
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('FAIL')
      expect(result.factors.some((f) => f.name === 'no_execution')).to.be.true
    })

    it('handles neutral test result (no tests)', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: {
          durationMs: 100,
          exitCode: 0,
          failedCount: 0,
          output: 'no tests found',
          passedCount: 0,
          success: false,
          timedOut: false,
          totalCount: 0,
        },
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.factors.some((f) => f.name === 'tests_inconclusive')).to.be.true
    })

    it('includes reasoning in result', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: null,
        timedOut: false,
      }

      const result = assessConfidence(input)

      expect(result.reasoning).to.be.a('string')
      expect(result.reasoning.length).to.be.greaterThan(0)
    })

    it('score is between 0 and 1', () => {
      const inputs: ConfidenceInput[] = [
        {
          changesCommitted: true,
          executionResult: mockExecution(true),
          testResult: null,
          timedOut: false,
        },
        {
          changesCommitted: false,
          executionResult: null,
          testResult: null,
          timedOut: true,
        },
      ]

      for (const input of inputs) {
        const result = assessConfidence(input)
        expect(result.score).to.be.at.least(0)
        expect(result.score).to.be.at.most(1)
      }
    })
  })

  describe('getConfidenceLabel', () => {
    it('returns fulcrum:pass for PASS', () => {
      expect(getConfidenceLabel('PASS')).to.equal('fulcrum:pass')
    })

    it('returns fulcrum:fail for FAIL', () => {
      expect(getConfidenceLabel('FAIL')).to.equal('fulcrum:fail')
    })
  })

  describe('ConfidenceResult structure', () => {
    it('contains all required fields', () => {
      const input: ConfidenceInput = {
        changesCommitted: true,
        executionResult: mockExecution(true),
        testResult: null,
        timedOut: false,
      }

      const result: ConfidenceResult = assessConfidence(input)

      expect(result).to.have.property('level')
      expect(result).to.have.property('score')
      expect(result).to.have.property('factors')
      expect(result).to.have.property('reasoning')
    })
  })

  describe('ConfidenceLevel type', () => {
    it('accepts PASS and FAIL', () => {
      const levels: ConfidenceLevel[] = ['PASS', 'FAIL']

      for (const level of levels) {
        expect(level).to.be.oneOf(['PASS', 'FAIL'])
      }
    })
  })

  describe('edge cases', () => {
    it('handles all negative factors', () => {
      const input: ConfidenceInput = {
        changesCommitted: false,
        executionResult: mockExecution(false),
        testResult: mockTestResult(0, 5),
        timedOut: true,
      }

      const result = assessConfidence(input)

      expect(result.level).to.equal('FAIL')
      expect(result.score).to.equal(0)
    })

    it('correctly calculates borderline score', () => {
      // Score of 0.65 should be FAIL (< 0.7)
      const input: ConfidenceInput = {
        changesCommitted: true, // +0.2
        executionResult: mockExecution(true), // +0.3
        testResult: null, // +0.15 (neutral, no tests)
        timedOut: true, // 0 (negative)
      }

      const result = assessConfidence(input)
      // 0.2 + 0.3 + 0.15 + 0 = 0.65, which is < 0.7
      expect(result.level).to.equal('FAIL')
    })
  })
})
