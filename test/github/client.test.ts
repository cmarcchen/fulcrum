import { expect } from 'chai'

import {
  calculateBackoffDelay,
  DEFAULT_RETRY_CONFIG,
} from '../../src/github/client.js'

describe('GitHub Client', () => {
  describe('calculateBackoffDelay', () => {
    it('calculates exponential backoff correctly', () => {
      const config = { ...DEFAULT_RETRY_CONFIG, baseDelayMs: 1000, maxDelayMs: 30_000 }

      // First attempt: 1000ms * 2^0 = 1000ms
      const delay0 = calculateBackoffDelay(0, config)
      expect(delay0).to.be.within(900, 1100) // ±10% jitter

      // Second attempt: 1000ms * 2^1 = 2000ms
      const delay1 = calculateBackoffDelay(1, config)
      expect(delay1).to.be.within(1800, 2200)

      // Third attempt: 1000ms * 2^2 = 4000ms
      const delay2 = calculateBackoffDelay(2, config)
      expect(delay2).to.be.within(3600, 4400)

      // Fourth attempt: 1000ms * 2^3 = 8000ms
      const delay3 = calculateBackoffDelay(3, config)
      expect(delay3).to.be.within(7200, 8800)
    })

    it('caps delay at maxDelayMs', () => {
      const config = { baseDelayMs: 1000, maxAttempts: 10, maxDelayMs: 5000 }

      // Should be capped at 5000ms ±10%
      const delay5 = calculateBackoffDelay(5, config)
      expect(delay5).to.be.within(4500, 5500)

      const delay10 = calculateBackoffDelay(10, config)
      expect(delay10).to.be.within(4500, 5500)
    })

    it('adds jitter to prevent thundering herd', () => {
      const config = DEFAULT_RETRY_CONFIG
      const delays = Array.from({ length: 10 }, () => calculateBackoffDelay(0, config))

      // Not all delays should be exactly the same
      const uniqueDelays = new Set(delays)
      expect(uniqueDelays.size).to.be.greaterThan(1)
    })

    it('uses default config when not provided', () => {
      const delay = calculateBackoffDelay(0)
      expect(delay).to.be.a('number')
      expect(delay).to.be.greaterThan(0)
    })
  })

  describe('DEFAULT_RETRY_CONFIG', () => {
    it('has sensible default values', () => {
      expect(DEFAULT_RETRY_CONFIG.baseDelayMs).to.equal(1000)
      expect(DEFAULT_RETRY_CONFIG.maxAttempts).to.equal(5)
      expect(DEFAULT_RETRY_CONFIG.maxDelayMs).to.equal(30_000)
    })
  })
})
