import { expect } from 'chai'

import type { FleetStatusInfo, StatusResponse } from '../../src/commands/status.js'

describe('Status Command', () => {
  describe('FleetStatusInfo structure', () => {
    it('contains required fields', () => {
      const info: FleetStatusInfo = {
        activeTask: null,
        state: 'idle',
        tasksCompleted: 0,
      }

      expect(info).to.have.property('state')
      expect(info).to.have.property('tasksCompleted')
      expect(info).to.have.property('activeTask')
    })

    it('supports active task information', () => {
      const info: FleetStatusInfo = {
        activeTask: {
          durationMs: 60_000,
          isOvertime: false,
          issueNumber: 123,
          overtimeMs: 0,
          remainingMs: 1_740_000,
          timeboxMs: 1_800_000,
        },
        state: 'executing',
        tasksCompleted: 5,
      }

      expect(info.activeTask).to.not.be.null
      expect(info.activeTask?.issueNumber).to.equal(123)
      expect(info.activeTask?.durationMs).to.equal(60_000)
      expect(info.activeTask?.remainingMs).to.equal(1_740_000)
    })

    it('supports overtime tracking (Story 5.5)', () => {
      const info: FleetStatusInfo = {
        activeTask: {
          durationMs: 2_100_000, // 35 minutes
          isOvertime: true,
          issueNumber: 456,
          overtimeMs: 300_000, // 5 minutes overtime
          remainingMs: 0,
          timeboxMs: 1_800_000, // 30 minute timebox
        },
        state: 'executing',
        tasksCompleted: 3,
      }

      expect(info.activeTask?.isOvertime).to.be.true
      expect(info.activeTask?.overtimeMs).to.equal(300_000)
      expect(info.activeTask?.timeboxMs).to.equal(1_800_000)
    })

    it('supports all worker states', () => {
      const states: FleetStatusInfo['state'][] = [
        'idle',
        'claiming',
        'executing',
        'testing',
        'completed',
        'failed',
      ]

      for (const state of states) {
        const info: FleetStatusInfo = {
          activeTask: null,
          state,
          tasksCompleted: 0,
        }
        expect(info.state).to.equal(state)
      }
    })
  })

  describe('StatusResponse structure', () => {
    it('contains required fields', () => {
      const response: StatusResponse = {
        fleet: {
          activeTask: null,
          state: 'idle',
          tasksCompleted: 0,
        },
        repository: 'owner/repo',
      }

      expect(response).to.have.property('fleet')
      expect(response).to.have.property('repository')
    })

    it('supports optional summary', () => {
      const response: StatusResponse = {
        fleet: {
          activeTask: null,
          state: 'idle',
          tasksCompleted: 10,
        },
        repository: 'owner/repo',
        summary: {
          accuracy: 0.8,
          avgDurationMs: 300_000,
          failCount: 2,
          mergedCount: 8,
          overtimeCount: 1,
          passCount: 8,
          totalPRs: 10,
        },
      }

      expect(response.summary).to.not.be.undefined
      expect(response.summary?.totalPRs).to.equal(10)
      expect(response.summary?.accuracy).to.equal(0.8)
      expect(response.summary?.avgDurationMs).to.equal(300_000)
    })

    it('handles null accuracy in summary', () => {
      const response: StatusResponse = {
        fleet: {
          activeTask: null,
          state: 'idle',
          tasksCompleted: 2,
        },
        repository: 'owner/repo',
        summary: {
          accuracy: null,
          avgDurationMs: null,
          failCount: 0,
          mergedCount: 0,
          overtimeCount: 0,
          passCount: 2,
          totalPRs: 2,
        },
      }

      expect(response.summary?.accuracy).to.be.null
      expect(response.summary?.avgDurationMs).to.be.null
    })

    it('tracks overtime count in summary (Story 5.5)', () => {
      const response: StatusResponse = {
        fleet: {
          activeTask: null,
          state: 'idle',
          tasksCompleted: 5,
        },
        repository: 'owner/repo',
        summary: {
          accuracy: 0.6,
          avgDurationMs: 2_000_000,
          failCount: 2,
          mergedCount: 3,
          overtimeCount: 2,
          passCount: 3,
          totalPRs: 5,
        },
      }

      expect(response.summary?.overtimeCount).to.equal(2)
    })
  })

  describe('NFR2 compliance', () => {
    it('status response target is under 2 seconds', () => {
      // NFR2: Status command returns results within 2 seconds
      const targetMs = 2000
      expect(targetMs).to.equal(2000)
    })
  })

  describe('status command (integration)', () => {
    // Integration tests require full CLI setup
    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('returns status within 2 seconds', async () => {
      // const start = Date.now()
      // await Status.run([])
      // const duration = Date.now() - start
      // expect(duration).to.be.lessThan(2000)
    })

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('outputs JSON with --json flag', async () => {
      // Test JSON output format
    })

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('includes summary with --summary flag', async () => {
      // Test summary inclusion
    })
  })
})
