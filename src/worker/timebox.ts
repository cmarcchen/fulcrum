/**
 * Time-box enforcement module
 * Manages task execution time limits and graceful shutdown
 */

import { getLogger } from '../core/logger.js'

/**
 * Default time-box duration (30 minutes)
 */
export const DEFAULT_TIMEBOX_MS = 30 * 60 * 1000

/**
 * Warning threshold - warn when 80% of time-box has elapsed
 */
export const WARNING_THRESHOLD = 0.8

/**
 * Environment variable for custom time-box
 */
export const TIMEBOX_ENV_VAR = 'FULCRUM_TIMEBOX_MS'

/**
 * Time-box status
 */
export interface TimeboxStatus {
  elapsedMs: number
  isExpired: boolean
  isWarning: boolean
  remainingMs: number
  startedAt: number
  timeboxMs: number
}

/**
 * Time-box manager for tracking task execution time
 */
export class TimeboxManager {
  private readonly logger = getLogger()
  private readonly startedAt: number
  private readonly timeboxMs: number
  private warningEmitted = false

  constructor(timeboxMs?: number) {
    this.startedAt = Date.now()
    this.timeboxMs = timeboxMs ?? getTimeboxFromEnv()

    this.logger.info(
      { timeboxMs: this.timeboxMs },
      'Time-box started'
    )
  }

  /**
   * Emit warning log if threshold reached
   */
  checkAndWarn(): void {
    if (this.shouldWarn()) {
      const status = this.getStatus()
      this.logger.warn(
        {
          elapsedMs: status.elapsedMs,
          remainingMs: status.remainingMs,
          timeboxMs: this.timeboxMs,
        },
        'Time-box warning: approaching limit'
      )
    }
  }

  /**
   * Get elapsed time in milliseconds
   */
  getElapsedMs(): number {
    return Date.now() - this.startedAt
  }

  /**
   * Get remaining time in milliseconds
   */
  getRemainingMs(): number {
    return Math.max(0, this.timeboxMs - this.getElapsedMs())
  }

  /**
   * Get current time-box status
   */
  getStatus(): TimeboxStatus {
    const now = Date.now()
    const elapsedMs = now - this.startedAt
    const remainingMs = Math.max(0, this.timeboxMs - elapsedMs)
    const isExpired = remainingMs === 0
    const isWarning = elapsedMs >= this.timeboxMs * WARNING_THRESHOLD

    return {
      elapsedMs,
      isExpired,
      isWarning,
      remainingMs,
      startedAt: this.startedAt,
      timeboxMs: this.timeboxMs,
    }
  }

  /**
   * Check if time-box has expired
   */
  isExpired(): boolean {
    return this.getStatus().isExpired
  }

  /**
   * Log time-box expiration
   */
  logExpired(): void {
    const status = this.getStatus()
    this.logger.warn(
      {
        elapsedMs: status.elapsedMs,
        timeboxMs: this.timeboxMs,
      },
      'Time-box expired: task exceeded time limit'
    )
  }

  /**
   * Check if warning threshold has been reached
   * Only returns true once per manager instance
   */
  shouldWarn(): boolean {
    const status = this.getStatus()

    if (status.isWarning && !this.warningEmitted) {
      this.warningEmitted = true
      return true
    }

    return false
  }
}

/**
 * Get time-box duration from environment variable or default
 */
export function getTimeboxFromEnv(): number {
  const envValue = process.env[TIMEBOX_ENV_VAR]

  if (envValue) {
    const parsed = Number.parseInt(envValue, 10)

    if (!Number.isNaN(parsed) && parsed > 0) {
      return parsed
    }

    getLogger().warn(
      { envValue, envVar: TIMEBOX_ENV_VAR },
      'Invalid time-box value in environment, using default'
    )
  }

  return DEFAULT_TIMEBOX_MS
}

/**
 * Format duration for display
 */
export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60

  if (minutes === 0) {
    return `${seconds}s`
  }

  if (remainingSeconds === 0) {
    return `${minutes}m`
  }

  return `${minutes}m ${remainingSeconds}s`
}

/**
 * Calculate overtime duration
 */
export function calculateOvertime(
  elapsedMs: number,
  timeboxMs: number
): number {
  return Math.max(0, elapsedMs - timeboxMs)
}

/**
 * Check if a duration exceeds the time-box
 */
export function isOvertime(
  elapsedMs: number,
  timeboxMs: number = DEFAULT_TIMEBOX_MS
): boolean {
  return elapsedMs > timeboxMs
}

/**
 * Create a time-box manager with optional custom duration
 */
export function createTimebox(timeboxMs?: number): TimeboxManager {
  return new TimeboxManager(timeboxMs)
}
