import { expect } from 'chai'

import {
  ClaudeError,
  ConfigError,
  formatError,
  formatErrorJson,
  GitHubError,
  isFulcrumError,
  TaskError,
} from '../../src/core/errors.js'

describe('Error Taxonomy', () => {
  describe('GitHubError', () => {
    it('creates an error with correct category', () => {
      const error = new GitHubError('AUTH_FAILED', 'Authentication failed')
      expect(error.category).to.equal('GitHub')
    })

    it('formats error as [Category] CODE: Message', () => {
      const error = new GitHubError('AUTH_FAILED', 'Authentication failed')
      expect(error.format()).to.equal('[GitHub] AUTH_FAILED: Authentication failed')
    })

    it('includes default hint for known codes', () => {
      const error = new GitHubError('AUTH_FAILED', 'Authentication failed')
      expect(error.hint).to.include('gh auth login')
    })

    it('allows custom hint override', () => {
      const error = new GitHubError('AUTH_FAILED', 'Authentication failed', 'Custom hint')
      expect(error.hint).to.equal('Custom hint')
    })

    it('formats with hint', () => {
      const error = new GitHubError('RATE_LIMITED', 'API rate limit exceeded')
      const formatted = error.formatWithHint()
      expect(formatted).to.include('[GitHub] RATE_LIMITED')
      expect(formatted).to.include('Hint:')
    })

    it('converts to JSON', () => {
      const error = new GitHubError('REPO_NOT_FOUND', 'Repository not found')
      const json = error.toJSON()
      expect(json.category).to.equal('GitHub')
      expect(json.code).to.equal('REPO_NOT_FOUND')
      expect(json.message).to.equal('Repository not found')
      expect(json.hint).to.be.a('string')
    })

    it('supports all GitHub error codes', () => {
      const codes = [
        'API_ERROR',
        'AUTH_FAILED',
        'BRANCH_EXISTS',
        'ISSUE_NOT_FOUND',
        'NETWORK_ERROR',
        'NO_ISSUES_AVAILABLE',
        'PERMISSION_DENIED',
        'PR_CREATE_FAILED',
        'RATE_LIMITED',
        'REPO_NOT_FOUND',
      ] as const

      for (const code of codes) {
        const error = new GitHubError(code, `Test ${code}`)
        expect(error.code).to.equal(code)
        expect(error.hint).to.be.a('string').and.not.empty
      }
    })
  })

  describe('ClaudeError', () => {
    it('creates an error with correct category', () => {
      const error = new ClaudeError('TIMEOUT', 'Execution timed out')
      expect(error.category).to.equal('Claude')
    })

    it('formats error correctly', () => {
      const error = new ClaudeError('NOT_INSTALLED', 'Claude Code not found')
      expect(error.format()).to.equal('[Claude] NOT_INSTALLED: Claude Code not found')
    })

    it('supports all Claude error codes', () => {
      const codes = [
        'API_ERROR',
        'BUDGET_EXCEEDED',
        'EXECUTION_FAILED',
        'NOT_INSTALLED',
        'PARSE_ERROR',
        'SESSION_INVALID',
        'TIMEOUT',
      ] as const

      for (const code of codes) {
        const error = new ClaudeError(code, `Test ${code}`)
        expect(error.code).to.equal(code)
        expect(error.hint).to.be.a('string').and.not.empty
      }
    })
  })

  describe('ConfigError', () => {
    it('creates an error with correct category', () => {
      const error = new ConfigError('MISSING_CONFIG', 'Config file not found')
      expect(error.category).to.equal('Config')
    })

    it('formats error correctly', () => {
      const error = new ConfigError('INVALID_REPO_URL', 'Invalid repository URL')
      expect(error.format()).to.equal('[Config] INVALID_REPO_URL: Invalid repository URL')
    })

    it('supports all Config error codes', () => {
      const codes = [
        'ALREADY_INITIALIZED',
        'DIRTY_WORKING_TREE',
        'INVALID_CONFIG',
        'INVALID_REPO_URL',
        'MISSING_CONFIG',
        'MISSING_ENV_VAR',
        'NOT_GIT_REPO',
        'NOT_INITIALIZED',
        'REPO_MISMATCH',
      ] as const

      for (const code of codes) {
        const error = new ConfigError(code, `Test ${code}`)
        expect(error.code).to.equal(code)
        expect(error.hint).to.be.a('string').and.not.empty
      }
    })
  })

  describe('TaskError', () => {
    it('creates an error with correct category', () => {
      const error = new TaskError('TEST_FAILED', 'Tests did not pass')
      expect(error.category).to.equal('Task')
    })

    it('formats error correctly', () => {
      const error = new TaskError('BUILD_FAILED', 'Build failed')
      expect(error.format()).to.equal('[Task] BUILD_FAILED: Build failed')
    })

    it('supports all Task error codes', () => {
      const codes = [
        'ALREADY_CLAIMED',
        'BLOCKED',
        'BRANCH_FAILED',
        'BUILD_FAILED',
        'COMMIT_FAILED',
        'INVALID_STATE',
        'NOT_FOUND',
        'PUSH_FAILED',
        'TEST_FAILED',
      ] as const

      for (const code of codes) {
        const error = new TaskError(code, `Test ${code}`)
        expect(error.code).to.equal(code)
        expect(error.hint).to.be.a('string').and.not.empty
      }
    })
  })

  describe('isFulcrumError', () => {
    it('returns true for FulcrumError instances', () => {
      expect(isFulcrumError(new GitHubError('AUTH_FAILED', 'test'))).to.be.true
      expect(isFulcrumError(new ClaudeError('TIMEOUT', 'test'))).to.be.true
      expect(isFulcrumError(new ConfigError('MISSING_CONFIG', 'test'))).to.be.true
      expect(isFulcrumError(new TaskError('NOT_FOUND', 'test'))).to.be.true
    })

    it('returns false for regular errors', () => {
      expect(isFulcrumError(new Error('test'))).to.be.false
    })

    it('returns false for non-errors', () => {
      expect(isFulcrumError('test')).to.be.false
      expect(isFulcrumError(null)).to.be.false
      expect(isFulcrumError({})).to.be.false
    })
  })

  describe('formatError', () => {
    it('formats FulcrumError with hint', () => {
      const error = new GitHubError('AUTH_FAILED', 'Auth failed')
      const formatted = formatError(error)
      expect(formatted).to.include('[GitHub] AUTH_FAILED')
      expect(formatted).to.include('Hint:')
    })

    it('formats regular Error without stack trace', () => {
      const error = new Error('Something went wrong')
      const formatted = formatError(error)
      expect(formatted).to.include('[Error] UNEXPECTED')
      expect(formatted).to.include('Something went wrong')
      expect(formatted).not.to.include('at ')  // No stack trace
    })

    it('handles unknown error types', () => {
      const formatted = formatError('string error')
      expect(formatted).to.include('[Error] UNEXPECTED')
      expect(formatted).to.include('unknown error')
    })
  })

  describe('formatErrorJson', () => {
    it('converts FulcrumError to JSON', () => {
      const error = new TaskError('TEST_FAILED', 'Tests failed')
      const json = formatErrorJson(error)
      expect(json).to.deep.equal({
        category: 'Task',
        code: 'TEST_FAILED',
        hint: error.hint,
        message: 'Tests failed',
      })
    })

    it('converts regular Error to JSON', () => {
      const error = new Error('Unexpected error')
      const json = formatErrorJson(error)
      expect(json.category).to.equal('Error')
      expect(json.code).to.equal('UNEXPECTED')
      expect(json.message).to.equal('Unexpected error')
    })

    it('converts unknown error to JSON', () => {
      const json = formatErrorJson(null)
      expect(json.category).to.equal('Error')
      expect(json.code).to.equal('UNEXPECTED')
    })
  })

  describe('Error format compliance', () => {
    it('all errors follow [Category] CODE: Message format', () => {
      const errors = [
        new GitHubError('AUTH_FAILED', 'Test message'),
        new ClaudeError('TIMEOUT', 'Test message'),
        new ConfigError('MISSING_CONFIG', 'Test message'),
        new TaskError('NOT_FOUND', 'Test message'),
      ]

      const formatRegex = /^\[(GitHub|Claude|Config|Task)\] [A-Z_]+: .+$/

      for (const error of errors) {
        expect(error.format()).to.match(formatRegex)
      }
    })

    it('no errors expose raw stack traces in formatted output', () => {
      const error = new GitHubError('AUTH_FAILED', 'Test')
      const formatted = error.format()
      const formattedWithHint = error.formatWithHint()

      expect(formatted).not.to.include('at ')
      expect(formatted).not.to.include('Error:')
      expect(formattedWithHint).not.to.include('at ')
    })

    it('all errors have non-empty hints', () => {
      const errors = [
        new GitHubError('AUTH_FAILED', 'Test'),
        new ClaudeError('TIMEOUT', 'Test'),
        new ConfigError('MISSING_CONFIG', 'Test'),
        new TaskError('NOT_FOUND', 'Test'),
      ]

      for (const error of errors) {
        expect(error.hint).to.be.a('string')
        expect(error.hint.length).to.be.greaterThan(10)
      }
    })
  })
})
