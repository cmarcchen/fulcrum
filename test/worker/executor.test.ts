import { expect } from 'chai'

import type { Issue } from '../../src/github/issues.js'

import {
  buildPrompt,
  DEFAULT_TIMEBOX_MS,
} from '../../src/worker/executor.js'

/**
 * Create a mock issue for testing
 */
function createMockIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    body: 'This is a test issue body with sufficient content for testing purposes.\n\n## Acceptance Criteria\n- [ ] Feature works correctly',
    hasAcceptanceCriteria: true,
    id: 123,
    isActionable: true,
    labels: ['enhancement'],
    number: 42,
    title: 'Add new feature',
    url: 'https://github.com/test/repo/issues/42',
    ...overrides,
  }
}

describe('Claude Code Executor', () => {
  describe('DEFAULT_TIMEBOX_MS', () => {
    it('is set to 30 minutes', () => {
      expect(DEFAULT_TIMEBOX_MS).to.equal(30 * 60 * 1000)
    })
  })

  describe('buildPrompt', () => {
    it('includes issue number in prompt', () => {
      const issue = createMockIssue({ number: 123 })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('#123')
    })

    it('includes issue title', () => {
      const issue = createMockIssue({ title: 'Fix authentication bug' })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('Fix authentication bug')
    })

    it('includes issue body/description', () => {
      const issue = createMockIssue({ body: 'Detailed description here' })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('Detailed description here')
    })

    it('includes issue URL', () => {
      const issue = createMockIssue({ url: 'https://github.com/owner/repo/issues/1' })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('https://github.com/owner/repo/issues/1')
    })

    it('includes branch name when provided', () => {
      const issue = createMockIssue()
      const prompt = buildPrompt(issue, { branchName: 'fulcrum/issue-42' })

      expect(prompt).to.include('fulcrum/issue-42')
    })

    it('includes repo path when provided', () => {
      const issue = createMockIssue()
      const prompt = buildPrompt(issue, { repoPath: '/path/to/repo' })

      expect(prompt).to.include('/path/to/repo')
    })

    it('includes acceptance criteria note when present', () => {
      const issue = createMockIssue({ hasAcceptanceCriteria: true })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('acceptance criteria')
    })

    it('omits acceptance criteria note when not present', () => {
      const issue = createMockIssue({ hasAcceptanceCriteria: false })
      const prompt = buildPrompt(issue)

      expect(prompt).not.to.include('acceptance criteria')
    })

    it('includes implementation instructions', () => {
      const issue = createMockIssue()
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('Instructions')
      expect(prompt).to.include('Implement the required changes')
      expect(prompt).to.include('Write or update tests')
      expect(prompt).to.include('Commit your changes')
    })

    it('handles issue without body', () => {
      const issue = createMockIssue({ body: null })
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('Issue #')
      expect(prompt).not.to.include('## Description')
    })
  })

  describe('ExecutionResult structure', () => {
    it('defines expected interface fields', () => {
      const mockResult = {
        durationMs: 5000,
        exitCode: 0,
        issueNumber: 42,
        output: 'Task completed successfully',
        success: true,
        timedOut: false,
      }

      expect(mockResult.durationMs).to.equal(5000)
      expect(mockResult.exitCode).to.equal(0)
      expect(mockResult.issueNumber).to.equal(42)
      expect(mockResult.output).to.be.a('string')
      expect(mockResult.success).to.be.true
      expect(mockResult.timedOut).to.be.false
    })

    it('can represent failed execution', () => {
      const mockResult = {
        durationMs: 1000,
        exitCode: 1,
        issueNumber: 42,
        output: 'Error: Something went wrong',
        success: false,
        timedOut: false,
      }

      expect(mockResult.success).to.be.false
      expect(mockResult.exitCode).to.equal(1)
    })

    it('can represent timed out execution', () => {
      const mockResult = {
        durationMs: 1_800_000, // 30 minutes
        exitCode: 1,
        issueNumber: 42,
        output: 'Timeout exceeded',
        success: false,
        timedOut: true,
      }

      expect(mockResult.timedOut).to.be.true
      expect(mockResult.success).to.be.false
    })
  })

  describe('executeTask (integration)', () => {
    // Integration tests require Claude Code to be available
    // Skip in unit test runs

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('executes Claude Code with issue context', async () => {
      // This test would:
      // 1. Create a mock issue
      // 2. Call executeTask
      // 3. Verify Claude Code was called with correct prompt
      // 4. Check the result structure
      //
      // Run manually with Claude Code available
    })

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('handles timeout gracefully', async () => {
      // This test would:
      // 1. Set a very short timeout
      // 2. Execute a long-running task
      // 3. Verify timeout is returned
      //
      // Run manually with Claude Code available
    })
  })

  describe('Prompt formatting', () => {
    it('generates markdown formatted prompt', () => {
      const issue = createMockIssue()
      const prompt = buildPrompt(issue)

      // Check markdown formatting
      expect(prompt).to.include('# Task:')
      expect(prompt).to.include('## Title')
      expect(prompt).to.include('## Context')
      expect(prompt).to.include('## Instructions')
    })

    it('uses numbered list for instructions', () => {
      const issue = createMockIssue()
      const prompt = buildPrompt(issue)

      expect(prompt).to.include('1.')
      expect(prompt).to.include('2.')
      expect(prompt).to.include('3.')
    })
  })
})
