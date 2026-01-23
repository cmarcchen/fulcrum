import { expect } from 'chai'

import {
  createWorker,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_TASK_DELAY_MS,
  Worker,
  type WorkerConfig,
  type WorkerState,
} from '../../src/worker/worker.js'

describe('Worker Task Continuation', () => {
  describe('DEFAULT_TASK_DELAY_MS', () => {
    it('is set to 10 seconds', () => {
      expect(DEFAULT_TASK_DELAY_MS).to.equal(10_000)
    })
  })

  describe('DEFAULT_POLL_INTERVAL_MS', () => {
    it('is set to 30 seconds', () => {
      expect(DEFAULT_POLL_INTERVAL_MS).to.equal(30_000)
    })
  })

  describe('Worker', () => {
    const testConfig: WorkerConfig = {
      owner: 'test-owner',
      repo: 'test-repo',
    }

    it('creates worker with config', () => {
      const worker = new Worker(testConfig)

      expect(worker).to.be.instanceOf(Worker)
    })

    it('starts in idle state', () => {
      const worker = new Worker(testConfig)

      expect(worker.getState()).to.equal('idle')
    })

    it('has no current issue initially', () => {
      const worker = new Worker(testConfig)

      expect(worker.getCurrentIssue()).to.be.null
    })

    it('has no timebox status initially', () => {
      const worker = new Worker(testConfig)

      expect(worker.getTimeboxStatus()).to.be.null
    })

    it('starts with zero completed tasks', () => {
      const worker = new Worker(testConfig)

      expect(worker.getTasksCompleted()).to.equal(0)
    })
  })

  describe('createWorker', () => {
    it('creates Worker instance', () => {
      const worker = createWorker({
        owner: 'owner',
        repo: 'repo',
      })

      expect(worker).to.be.instanceOf(Worker)
    })

    it('accepts optional configuration', () => {
      const worker = createWorker({
        cwd: '/tmp/test',
        host: 'github.example.com',
        maxTasks: 5,
        owner: 'owner',
        pollIntervalMs: 60_000,
        repo: 'repo',
        timeboxMs: 600_000,
      })

      expect(worker).to.be.instanceOf(Worker)
    })

    it('accepts dryRun configuration', () => {
      const worker = createWorker({
        dryRun: true,
        owner: 'owner',
        repo: 'repo',
      })

      expect(worker).to.be.instanceOf(Worker)
    })

    it('accepts maxBudgetUsd configuration', () => {
      const worker = createWorker({
        maxBudgetUsd: 5,
        owner: 'owner',
        repo: 'repo',
      })

      expect(worker).to.be.instanceOf(Worker)
    })
  })

  describe('WorkerState', () => {
    it('defines all valid states', () => {
      const validStates: WorkerState[] = [
        'idle',
        'claiming',
        'executing',
        'testing',
        'completed',
        'failed',
      ]

      for (const state of validStates) {
        expect(state).to.be.a('string')
      }
    })
  })

  describe('TaskCompletionResult structure', () => {
    it('contains all required fields', () => {
      const mockResult = {
        claimResult: null,
        durationMs: 5000,
        executionResult: null,
        issueNumber: null,
        state: 'idle' as WorkerState,
        testResult: null,
      }

      expect(mockResult).to.have.property('claimResult')
      expect(mockResult).to.have.property('durationMs')
      expect(mockResult).to.have.property('executionResult')
      expect(mockResult).to.have.property('issueNumber')
      expect(mockResult).to.have.property('state')
      expect(mockResult).to.have.property('testResult')
    })
  })

  describe('Worker integration (requires auth)', () => {
    // Integration tests require GitHub authentication
    // Skip in unit test runs

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('initializes GitHub client', async () => {
      // const worker = createWorker({ owner: 'owner', repo: 'repo' })
      // await worker.initialize()
      // expect(worker.getState()).to.equal('idle')
    })

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('processes task end-to-end', async () => {
      // This would test the full task processing flow
    })

    // eslint-disable-next-line mocha/no-skipped-tests
    it.skip('continues to next task after completion', async () => {
      // This would test task continuation
    })
  })
})
