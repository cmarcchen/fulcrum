import { expect } from 'chai'

import { ClaudeError, GitHubError, TaskError } from '../../src/core/errors.js'
import {
  calculateDelay,
  DEFAULT_RETRY_CONFIG,
  isTransientError,
  MAX_RECOVERY_TIME_MS,
  PERMANENT_CLAUDE_ERRORS,
  PERMANENT_GITHUB_ERRORS,
  TRANSIENT_CLAUDE_ERRORS,
  TRANSIENT_GITHUB_ERRORS,
  withRetry,
} from '../../src/core/retry.js'

describe('Retry Module', () => {
  describe('DEFAULT_RETRY_CONFIG', () => {
    it('has correct defaults', () => {
      expect(DEFAULT_RETRY_CONFIG.baseDelayMs).to.equal(1000)
      expect(DEFAULT_RETRY_CONFIG.maxAttempts).to.equal(5)
      expect(DEFAULT_RETRY_CONFIG.multiplier).to.equal(2)
      expect(DEFAULT_RETRY_CONFIG.maxDelayMs).to.equal(60_000)
    })
  })

  describe('MAX_RECOVERY_TIME_MS', () => {
    it('is 5 minutes per NFR12', () => {
      expect(MAX_RECOVERY_TIME_MS).to.equal(5 * 60 * 1000)
    })
  })

  describe('TRANSIENT_GITHUB_ERRORS', () => {
    it('includes API_ERROR', () => {
      expect(TRANSIENT_GITHUB_ERRORS).to.include('API_ERROR')
    })

    it('includes NETWORK_ERROR', () => {
      expect(TRANSIENT_GITHUB_ERRORS).to.include('NETWORK_ERROR')
    })

    it('includes RATE_LIMITED', () => {
      expect(TRANSIENT_GITHUB_ERRORS).to.include('RATE_LIMITED')
    })
  })

  describe('PERMANENT_GITHUB_ERRORS', () => {
    it('includes AUTH_FAILED', () => {
      expect(PERMANENT_GITHUB_ERRORS).to.include('AUTH_FAILED')
    })

    it('includes PERMISSION_DENIED', () => {
      expect(PERMANENT_GITHUB_ERRORS).to.include('PERMISSION_DENIED')
    })

    it('includes BRANCH_EXISTS', () => {
      expect(PERMANENT_GITHUB_ERRORS).to.include('BRANCH_EXISTS')
    })

    it('includes NO_ISSUES_AVAILABLE', () => {
      expect(PERMANENT_GITHUB_ERRORS).to.include('NO_ISSUES_AVAILABLE')
    })
  })

  describe('TRANSIENT_CLAUDE_ERRORS', () => {
    it('includes API_ERROR', () => {
      expect(TRANSIENT_CLAUDE_ERRORS).to.include('API_ERROR')
    })

    it('includes TIMEOUT', () => {
      expect(TRANSIENT_CLAUDE_ERRORS).to.include('TIMEOUT')
    })

    it('includes SESSION_INVALID', () => {
      expect(TRANSIENT_CLAUDE_ERRORS).to.include('SESSION_INVALID')
    })
  })

  describe('PERMANENT_CLAUDE_ERRORS', () => {
    it('includes NOT_INSTALLED', () => {
      expect(PERMANENT_CLAUDE_ERRORS).to.include('NOT_INSTALLED')
    })

    it('includes BUDGET_EXCEEDED', () => {
      expect(PERMANENT_CLAUDE_ERRORS).to.include('BUDGET_EXCEEDED')
    })

    it('includes EXECUTION_FAILED', () => {
      expect(PERMANENT_CLAUDE_ERRORS).to.include('EXECUTION_FAILED')
    })
  })

  describe('isTransientError', () => {
    it('returns true for transient GitHub errors', () => {
      const error = new GitHubError('API_ERROR', 'API request failed')
      expect(isTransientError(error)).to.be.true
    })

    it('returns false for permanent GitHub errors', () => {
      const error = new GitHubError('AUTH_FAILED', 'Authentication failed')
      expect(isTransientError(error)).to.be.false
    })

    it('returns true for transient Claude errors', () => {
      const error = new ClaudeError('TIMEOUT', 'Request timed out')
      expect(isTransientError(error)).to.be.true
    })

    it('returns false for permanent Claude errors', () => {
      const error = new ClaudeError('NOT_INSTALLED', 'Claude not installed')
      expect(isTransientError(error)).to.be.false
    })

    it('returns false for TaskError', () => {
      const error = new TaskError('BLOCKED', 'Task is blocked')
      expect(isTransientError(error)).to.be.false
    })

    it('returns true for unknown errors (might be network)', () => {
      const error = new Error('Network error')
      expect(isTransientError(error)).to.be.true
    })
  })

  describe('calculateDelay', () => {
    const config = {
      baseDelayMs: 1000,
      maxAttempts: 5,
      maxDelayMs: 60_000,
      multiplier: 2,
    }

    it('returns base delay for first attempt', () => {
      expect(calculateDelay(1, config)).to.equal(1000)
    })

    it('doubles delay for second attempt', () => {
      expect(calculateDelay(2, config)).to.equal(2000)
    })

    it('continues exponential growth', () => {
      expect(calculateDelay(3, config)).to.equal(4000)
      expect(calculateDelay(4, config)).to.equal(8000)
      expect(calculateDelay(5, config)).to.equal(16_000)
    })

    it('caps at maxDelayMs', () => {
      const smallMaxConfig = { ...config, maxDelayMs: 5000 }
      expect(calculateDelay(5, smallMaxConfig)).to.equal(5000)
    })
  })

  describe('withRetry', () => {
    it('returns value on first success', async () => {
      const result = await withRetry(async () => 'success', { maxAttempts: 3 })

      expect(result.success).to.be.true
      expect(result.value).to.equal('success')
      expect(result.attempts).to.equal(1)
      expect(result.error).to.be.null
    })

    it('retries transient errors', async () => {
      let attempts = 0

      const result = await withRetry(async () => {
        attempts++
        if (attempts < 3) {
          throw new GitHubError('API_ERROR', 'API failed')
        }

        return 'success'
      }, { baseDelayMs: 10, maxAttempts: 5 })

      expect(result.success).to.be.true
      expect(result.value).to.equal('success')
      expect(result.attempts).to.equal(3)
    })

    it('does not retry permanent errors', async () => {
      let attempts = 0

      const result = await withRetry(async () => {
        attempts++
        throw new GitHubError('AUTH_FAILED', 'Authentication failed')
      }, { baseDelayMs: 10, maxAttempts: 5 })

      expect(result.success).to.be.false
      expect(result.attempts).to.equal(1)
      expect(attempts).to.equal(1)
    })

    it('stops after maxAttempts', async () => {
      let attempts = 0

      const result = await withRetry(async () => {
        attempts++
        throw new GitHubError('API_ERROR', 'API failed')
      }, { baseDelayMs: 10, maxAttempts: 3 })

      expect(result.success).to.be.false
      expect(result.attempts).to.equal(3)
      expect(attempts).to.equal(3)
    })

    it('returns error on failure', async () => {
      const result = await withRetry(async () => {
        throw new Error('Test error')
      }, { baseDelayMs: 10, maxAttempts: 2 })

      expect(result.success).to.be.false
      expect(result.error).to.not.be.null
      expect(result.error?.message).to.equal('Test error')
    })
  })

  describe('NFR12 compliance', () => {
    it('recovery time limit is 5 minutes', () => {
      expect(MAX_RECOVERY_TIME_MS).to.equal(300_000)
    })

    it('default config allows recovery within 5 minutes', () => {
      const config = DEFAULT_RETRY_CONFIG
      // Calculate worst case total delay: 1 + 2 + 4 + 8 + 16 = 31 seconds
      let totalDelay = 0
      for (let attempt = 1; attempt < config.maxAttempts; attempt++) {
        totalDelay += calculateDelay(attempt, config)
      }

      // Total delay should be well under 5 minutes
      expect(totalDelay).to.be.lessThan(MAX_RECOVERY_TIME_MS)
    })
  })
})
