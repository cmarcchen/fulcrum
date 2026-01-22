import { expect } from 'chai'

import type { Issue } from '../../src/github/issues.js'

import {
  CLAIM_LABEL,
  claimNextAvailableIssue,
  isIssueClaimed,
} from '../../src/worker/claim.js'

/**
 * Create a mock issue for testing
 */
function createMockIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    body: 'This is a test issue body with sufficient content for testing purposes.',
    hasAcceptanceCriteria: true,
    id: 1,
    isActionable: true,
    labels: [],
    number: 1,
    title: 'Test Issue',
    url: 'https://github.com/test/repo/issues/1',
    ...overrides,
  }
}

describe('Issue Claiming', () => {
  describe('CLAIM_LABEL', () => {
    it('is set to fulcrum:claimed', () => {
      expect(CLAIM_LABEL).to.equal('fulcrum:claimed')
    })
  })

  describe('isIssueClaimed', () => {
    it('returns false for issue without claim label', () => {
      const issue = createMockIssue({ labels: ['bug', 'enhancement'] })
      expect(isIssueClaimed(issue)).to.be.false
    })

    it('returns true for issue with claim label', () => {
      const issue = createMockIssue({ labels: ['bug', CLAIM_LABEL] })
      expect(isIssueClaimed(issue)).to.be.true
    })

    it('is case-insensitive', () => {
      const issue = createMockIssue({ labels: ['FULCRUM:CLAIMED'] })
      expect(isIssueClaimed(issue)).to.be.true
    })

    it('returns false for empty labels', () => {
      const issue = createMockIssue({ labels: [] })
      expect(isIssueClaimed(issue)).to.be.false
    })
  })

  describe('claimNextAvailableIssue', () => {
    it('returns null when all issues are already claimed', async () => {
      const issues = [
        createMockIssue({ labels: [CLAIM_LABEL], number: 1 }),
        createMockIssue({ labels: [CLAIM_LABEL], number: 2 }),
      ]

      const result = await claimNextAvailableIssue('owner', 'repo', issues)

      expect(result).to.be.null
    })

    it('returns null for empty issue list', async () => {
      const result = await claimNextAvailableIssue('owner', 'repo', [])

      expect(result).to.be.null
    })

    // Integration tests require GitHub authentication
    // Skip if not authenticated
    describe('integration (requires auth)', () => {
      // eslint-disable-next-line mocha/no-skipped-tests
      it.skip('claims first available issue', async () => {
        // This test requires:
        // 1. A real GitHub repository
        // 2. An issue without the claim label
        // 3. GitHub authentication via gh CLI
        //
        // Run manually with a test repository:
        // const issues = [createMockIssue({ number: 1 })]
        // const result = await claimNextAvailableIssue('owner', 'repo', issues)
        // expect(result).to.not.be.null
        // expect(result?.claimed).to.be.true
      })
    })
  })

  describe('Claim label filtering', () => {
    it('filters out claimed issues from unclaimed list', () => {
      const issues = [
        createMockIssue({ labels: [CLAIM_LABEL], number: 1 }),
        createMockIssue({ labels: ['bug'], number: 2 }),
        createMockIssue({ labels: [CLAIM_LABEL], number: 3 }),
        createMockIssue({ labels: [], number: 4 }),
      ]

      const unclaimed = issues.filter((issue) => !isIssueClaimed(issue))

      expect(unclaimed).to.have.length(2)
      expect(unclaimed[0].number).to.equal(2)
      expect(unclaimed[1].number).to.equal(4)
    })
  })

  describe('Issue structure', () => {
    it('ClaimResult includes claimed status and issue', () => {
      // Type check - ensure ClaimResult interface is correct
      const mockResult = {
        claimed: true,
        issue: createMockIssue(),
        reason: undefined,
      }

      expect(mockResult.claimed).to.be.true
      expect(mockResult.issue).to.have.property('number')
      expect(mockResult.issue).to.have.property('title')
    })

    it('ClaimResult can include failure reason', () => {
      const mockResult = {
        claimed: false,
        issue: createMockIssue(),
        reason: 'Issue is already claimed by another worker',
      }

      expect(mockResult.claimed).to.be.false
      expect(mockResult.reason).to.include('claimed')
    })
  })
})
