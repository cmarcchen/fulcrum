import { expect } from 'chai'

import {
  calculateOvertime,
  createTimebox,
  DEFAULT_TIMEBOX_MS,
  formatDuration,
  getTimeboxFromEnv,
  isOvertime,
  TIMEBOX_ENV_VAR,
  TimeboxManager,
  WARNING_THRESHOLD,
} from '../../src/worker/timebox.js'

describe('Time-box Enforcement', () => {
  describe('DEFAULT_TIMEBOX_MS', () => {
    it('is set to 30 minutes', () => {
      expect(DEFAULT_TIMEBOX_MS).to.equal(30 * 60 * 1000)
    })
  })

  describe('WARNING_THRESHOLD', () => {
    it('is set to 80%', () => {
      expect(WARNING_THRESHOLD).to.equal(0.8)
    })
  })

  describe('TIMEBOX_ENV_VAR', () => {
    it('is set to FULCRUM_TIMEBOX_MS', () => {
      expect(TIMEBOX_ENV_VAR).to.equal('FULCRUM_TIMEBOX_MS')
    })
  })

  describe('TimeboxManager', () => {
    it('creates manager with default time-box', () => {
      const manager = new TimeboxManager()
      const status = manager.getStatus()

      expect(status.timeboxMs).to.equal(DEFAULT_TIMEBOX_MS)
      expect(status.startedAt).to.be.a('number')
    })

    it('creates manager with custom time-box', () => {
      const customMs = 60_000 // 1 minute
      const manager = new TimeboxManager(customMs)
      const status = manager.getStatus()

      expect(status.timeboxMs).to.equal(customMs)
    })

    it('tracks elapsed time', async () => {
      const manager = new TimeboxManager(1000)

      // Wait a bit
      await new Promise((resolve) => {
        setTimeout(resolve, 50)
      })

      const elapsed = manager.getElapsedMs()
      expect(elapsed).to.be.greaterThan(0)
      expect(elapsed).to.be.lessThan(200)
    })

    it('calculates remaining time', () => {
      const manager = new TimeboxManager(10_000)
      const remaining = manager.getRemainingMs()

      expect(remaining).to.be.lessThanOrEqual(10_000)
      expect(remaining).to.be.greaterThan(9000)
    })

    it('isExpired returns false when time remains', () => {
      const manager = new TimeboxManager(60_000)

      expect(manager.isExpired()).to.be.false
    })

    it('shouldWarn returns true only once when threshold reached', async () => {
      // Use short time-box where we can reach warning threshold
      const manager = new TimeboxManager(100) // 100ms time-box

      // Wait until we're past 80% of the time-box
      await new Promise((resolve) => {
        setTimeout(resolve, 85)
      })

      // First call should return true (we're past 80%)
      const firstCall = manager.shouldWarn()
      // Second call should return false (already warned)
      const secondCall = manager.shouldWarn()

      expect(firstCall).to.be.true
      expect(secondCall).to.be.false
    })
  })

  describe('getTimeboxFromEnv', () => {
    const originalEnv = process.env[TIMEBOX_ENV_VAR]

    afterEach(() => {
      if (originalEnv === undefined) {
        delete process.env[TIMEBOX_ENV_VAR]
      } else {
        process.env[TIMEBOX_ENV_VAR] = originalEnv
      }
    })

    it('returns default when env not set', () => {
      delete process.env[TIMEBOX_ENV_VAR]
      const result = getTimeboxFromEnv()

      expect(result).to.equal(DEFAULT_TIMEBOX_MS)
    })

    it('returns value from environment', () => {
      process.env[TIMEBOX_ENV_VAR] = '60000'
      const result = getTimeboxFromEnv()

      expect(result).to.equal(60_000)
    })

    it('returns default for invalid env value', () => {
      process.env[TIMEBOX_ENV_VAR] = 'invalid'
      const result = getTimeboxFromEnv()

      expect(result).to.equal(DEFAULT_TIMEBOX_MS)
    })

    it('returns default for negative value', () => {
      process.env[TIMEBOX_ENV_VAR] = '-1000'
      const result = getTimeboxFromEnv()

      expect(result).to.equal(DEFAULT_TIMEBOX_MS)
    })
  })

  describe('formatDuration', () => {
    it('formats seconds only', () => {
      expect(formatDuration(5000)).to.equal('5s')
      expect(formatDuration(45_000)).to.equal('45s')
    })

    it('formats minutes only', () => {
      expect(formatDuration(60_000)).to.equal('1m')
      expect(formatDuration(300_000)).to.equal('5m')
    })

    it('formats minutes and seconds', () => {
      expect(formatDuration(90_000)).to.equal('1m 30s')
      expect(formatDuration(125_000)).to.equal('2m 5s')
    })
  })

  describe('calculateOvertime', () => {
    it('returns 0 when within time-box', () => {
      const overtime = calculateOvertime(1000, 2000)

      expect(overtime).to.equal(0)
    })

    it('returns overtime duration when exceeded', () => {
      const overtime = calculateOvertime(3000, 2000)

      expect(overtime).to.equal(1000)
    })

    it('returns 0 when exactly at limit', () => {
      const overtime = calculateOvertime(2000, 2000)

      expect(overtime).to.equal(0)
    })
  })

  describe('isOvertime', () => {
    it('returns false when within time-box', () => {
      expect(isOvertime(1000, 2000)).to.be.false
    })

    it('returns true when exceeded', () => {
      expect(isOvertime(3000, 2000)).to.be.true
    })

    it('returns false when exactly at limit', () => {
      expect(isOvertime(2000, 2000)).to.be.false
    })

    it('uses default time-box when not specified', () => {
      expect(isOvertime(1000)).to.be.false
      expect(isOvertime(DEFAULT_TIMEBOX_MS + 1000)).to.be.true
    })
  })

  describe('createTimebox', () => {
    it('creates TimeboxManager with default duration', () => {
      const manager = createTimebox()

      expect(manager).to.be.instanceOf(TimeboxManager)
      expect(manager.getStatus().timeboxMs).to.equal(DEFAULT_TIMEBOX_MS)
    })

    it('creates TimeboxManager with custom duration', () => {
      const manager = createTimebox(5000)

      expect(manager.getStatus().timeboxMs).to.equal(5000)
    })
  })

  describe('TimeboxStatus structure', () => {
    it('contains all required fields', () => {
      const manager = new TimeboxManager(10_000)
      const status = manager.getStatus()

      expect(status).to.have.property('elapsedMs')
      expect(status).to.have.property('isExpired')
      expect(status).to.have.property('isWarning')
      expect(status).to.have.property('remainingMs')
      expect(status).to.have.property('startedAt')
      expect(status).to.have.property('timeboxMs')

      expect(status.elapsedMs).to.be.a('number')
      expect(status.isExpired).to.be.a('boolean')
      expect(status.isWarning).to.be.a('boolean')
      expect(status.remainingMs).to.be.a('number')
      expect(status.startedAt).to.be.a('number')
      expect(status.timeboxMs).to.equal(10_000)
    })
  })
})
