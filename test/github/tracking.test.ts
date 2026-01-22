import { expect } from 'chai'

import {
  calculateSummary,
  CONFIDENCE_LABELS,
  formatTrackingSummary,
  type TrackedPR,
  type TrackingSummary,
} from '../../src/github/tracking.js'

// Helper to create mock tracked PR
function mockTrackedPR(
  number: number,
  confidence: 'FAIL' | 'PASS',
  state: 'closed' | 'merged' | 'open'
): TrackedPR {
  return {
    confidence,
    merged: state === 'merged',
    number,
    state,
    title: `PR #${number}`,
    url: `https://github.com/owner/repo/pull/${number}`,
  }
}

describe('Confidence Tracking', () => {
  describe('CONFIDENCE_LABELS', () => {
    it('defines pass label', () => {
      expect(CONFIDENCE_LABELS.pass).to.equal('fulcrum:pass')
    })

    it('defines fail label', () => {
      expect(CONFIDENCE_LABELS.fail).to.equal('fulcrum:fail')
    })
  })

  describe('calculateSummary', () => {
    it('calculates correct counts', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'merged'),
        mockTrackedPR(2, 'PASS', 'open'),
        mockTrackedPR(3, 'FAIL', 'closed'),
        mockTrackedPR(4, 'FAIL', 'open'),
      ]

      const summary = calculateSummary(prs)

      expect(summary.totalCount).to.equal(4)
      expect(summary.passCount).to.equal(2)
      expect(summary.failCount).to.equal(2)
      expect(summary.mergedCount).to.equal(1)
    })

    it('calculates accuracy for merged/closed PRs', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'merged'), // Correct: PASS merged
        mockTrackedPR(2, 'PASS', 'closed'), // Wrong: PASS but not merged
        mockTrackedPR(3, 'FAIL', 'closed'), // Correct: FAIL not merged
        mockTrackedPR(4, 'FAIL', 'merged'), // Wrong: FAIL but merged
      ]

      const summary = calculateSummary(prs)

      // 2 correct out of 4 predictions = 50%
      expect(summary.accuracy).to.equal(0.5)
    })

    it('returns null accuracy when no closed PRs', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'open'),
        mockTrackedPR(2, 'FAIL', 'open'),
      ]

      const summary = calculateSummary(prs)

      expect(summary.accuracy).to.be.null
    })

    it('handles empty PR list', () => {
      const summary = calculateSummary([])

      expect(summary.totalCount).to.equal(0)
      expect(summary.passCount).to.equal(0)
      expect(summary.failCount).to.equal(0)
      expect(summary.mergedCount).to.equal(0)
      expect(summary.accuracy).to.be.null
    })

    it('includes PR list in summary', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'merged'),
      ]

      const summary = calculateSummary(prs)

      expect(summary.prs).to.deep.equal(prs)
    })

    it('calculates 100% accuracy when all predictions correct', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'merged'),
        mockTrackedPR(2, 'PASS', 'merged'),
        mockTrackedPR(3, 'FAIL', 'closed'),
      ]

      const summary = calculateSummary(prs)

      expect(summary.accuracy).to.equal(1)
    })

    it('calculates 0% accuracy when all predictions wrong', () => {
      const prs: TrackedPR[] = [
        mockTrackedPR(1, 'PASS', 'closed'), // Wrong
        mockTrackedPR(2, 'FAIL', 'merged'), // Wrong
      ]

      const summary = calculateSummary(prs)

      expect(summary.accuracy).to.equal(0)
    })
  })

  describe('formatTrackingSummary', () => {
    it('formats summary with all fields', () => {
      const summary: TrackingSummary = {
        accuracy: 0.75,
        failCount: 5,
        mergedCount: 8,
        passCount: 10,
        prs: [],
        totalCount: 15,
      }

      const formatted = formatTrackingSummary(summary)

      expect(formatted).to.include('Total PRs:** 15')
      expect(formatted).to.include('PASS:** 10')
      expect(formatted).to.include('FAIL:** 5')
      expect(formatted).to.include('Merged:** 8')
      expect(formatted).to.include('Accuracy:** 75%')
    })

    it('handles null accuracy', () => {
      const summary: TrackingSummary = {
        accuracy: null,
        failCount: 0,
        mergedCount: 0,
        passCount: 2,
        prs: [],
        totalCount: 2,
      }

      const formatted = formatTrackingSummary(summary)

      expect(formatted).to.include('Not enough data')
    })

    it('includes section header', () => {
      const summary: TrackingSummary = {
        accuracy: 0.5,
        failCount: 1,
        mergedCount: 1,
        passCount: 1,
        prs: [],
        totalCount: 2,
      }

      const formatted = formatTrackingSummary(summary)

      expect(formatted).to.include('## Confidence Tracking Summary')
    })
  })

  describe('TrackedPR structure', () => {
    it('contains all required fields', () => {
      const pr: TrackedPR = mockTrackedPR(1, 'PASS', 'merged')

      expect(pr).to.have.property('number')
      expect(pr).to.have.property('title')
      expect(pr).to.have.property('url')
      expect(pr).to.have.property('confidence')
      expect(pr).to.have.property('state')
      expect(pr).to.have.property('merged')
    })
  })

  describe('getTrackedPRs (integration)', () => {
    // Integration tests require GitHub authentication
    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('fetches PRs with confidence labels', async () => {
      // const prs = await getTrackedPRs({ client, owner, repo })
      // expect(prs).to.be.an('array')
    })
  })

  describe('getTrackingSummary (integration)', () => {
    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('returns complete summary', async () => {
      // const summary = await getTrackingSummary({ client, owner, repo })
      // expect(summary.totalCount).to.be.a('number')
    })
  })
})
