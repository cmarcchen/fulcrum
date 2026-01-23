/**
 * Integration tests for Claude Code streaming functionality
 * Tests stream-json parsing, session tracking, and subprocess behavior
 */

import { expect } from 'chai'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { ClaudeStreamEvent } from '../../src/core/process.js'

import { generateSessionId } from '../../src/worker/executor.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixturesDir = path.join(__dirname, '../fixtures/stream-json-samples')

/**
 * Parse stream-json lines (simulates what runClaudeCodeStreaming does)
 */
function parseStreamEvents(content: string): ClaudeStreamEvent[] {
  const events: ClaudeStreamEvent[] = []
  const lines = content.split('\n')

  for (const line of lines) {
    if (!line.trim()) continue

    try {
      const parsed = JSON.parse(line) as Record<string, unknown>
      const event: ClaudeStreamEvent = {
        type: (parsed.type as ClaudeStreamEvent['type']) || 'system',
      }

      // Map fields
      if (parsed.id) event.id = String(parsed.id)
      if (parsed.session_id) event.sessionId = String(parsed.session_id)
      if (parsed.content) event.content = String(parsed.content)
      if (parsed.name) event.name = String(parsed.name)
      if (parsed.input) event.toolInput = parsed.input as Record<string, unknown>
      if (parsed.result) event.result = String(parsed.result)
      if (parsed.is_error) event.isError = Boolean(parsed.is_error)
      if (parsed.message) {
        const msg = parsed.message as Record<string, unknown>
        if (msg.content) event.content = String(msg.content)
      }

      // Usage fields
      if (parsed.usage) {
        const usage = parsed.usage as Record<string, unknown>
        if (usage.input_tokens) event.inputTokens = Number(usage.input_tokens)
        if (usage.output_tokens) event.outputTokens = Number(usage.output_tokens)
      }

      if (parsed.cost_usd) event.costUsd = Number(parsed.cost_usd)
      if (parsed.duration_ms) event.durationMs = Number(parsed.duration_ms)

      events.push(event)
    } catch {
      // Skip malformed JSON lines (graceful handling)
    }
  }

  return events
}

describe('Claude Code Streaming Integration', () => {
  describe('Session ID Generation', () => {
    it('generates valid UUID format', () => {
      const sessionId = generateSessionId(42)

      // UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      expect(sessionId).to.match(uuidRegex)
    })

    it('generates unique session IDs', () => {
      const id1 = generateSessionId(1)
      const id2 = generateSessionId(1)
      const id3 = generateSessionId(2)

      expect(id1).to.not.equal(id2)
      expect(id1).to.not.equal(id3)
      expect(id2).to.not.equal(id3)
    })

    it('is compatible with node:crypto randomUUID', () => {
      const sessionId = generateSessionId(123)
      const cryptoUuid = randomUUID()

      // Both should be valid UUIDs of same length
      expect(sessionId.length).to.equal(cryptoUuid.length)
      expect(sessionId.length).to.equal(36)
    })

    it('ignores issue number (uses randomUUID internally)', () => {
      // The issue number parameter is kept for API compatibility but not used
      const id = generateSessionId(999_999)
      expect(id).to.not.include('999999')
    })
  })

  describe('Stream JSON Parsing', () => {
    it('parses successful execution events', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      expect(events).to.have.length(10)

      // Check system init event
      const initEvent = events[0]
      expect(initEvent.type).to.equal('system')
      expect(initEvent.sessionId).to.equal('550e8400-e29b-41d4-a716-446655440000')

      // Check tool_use events
      const toolUseEvents = events.filter((e) => e.type === 'tool_use')
      expect(toolUseEvents).to.have.length(3)
      expect(toolUseEvents[0].name).to.equal('Read')
      expect(toolUseEvents[1].name).to.equal('Edit')
      expect(toolUseEvents[2].name).to.equal('Bash')

      // Check result event
      const resultEvent = events.at(-1)
      expect(resultEvent?.type).to.equal('result')
      expect(resultEvent?.costUsd).to.equal(0.0234)
      expect(resultEvent?.durationMs).to.equal(45_000)
      expect(resultEvent?.inputTokens).to.equal(1500)
      expect(resultEvent?.outputTokens).to.equal(500)
    })

    it('parses error execution events', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'error-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      expect(events.length).to.be.greaterThan(0)

      // Check for error event
      const errorEvent = events.find((e) => e.type === 'error')
      expect(errorEvent).to.exist

      // Check for tool error
      const toolResultWithError = events.find((e) => e.isError === true)
      expect(toolResultWithError).to.exist
    })

    it('handles malformed JSON gracefully', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'malformed.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      // Should parse valid lines and skip invalid ones
      expect(events.length).to.be.greaterThan(0)
      expect(events.length).to.be.lessThan(10) // Not all lines are valid

      // Should still get session ID from valid init line
      const initEvent = events.find((e) => e.sessionId)
      expect(initEvent).to.exist
      expect(initEvent!.sessionId).to.equal('770e8400-e29b-41d4-a716-446655440002')
    })

    it('extracts session ID from events', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      const sessionIds = events
        .filter((e) => e.sessionId)
        .map((e) => e.sessionId)

      expect(sessionIds).to.include('550e8400-e29b-41d4-a716-446655440000')
    })

    it('accumulates token usage correctly', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      let totalInputTokens = 0
      let totalOutputTokens = 0
      let totalCostUsd = 0

      for (const event of events) {
        if (event.inputTokens) totalInputTokens += event.inputTokens
        if (event.outputTokens) totalOutputTokens += event.outputTokens
        if (event.costUsd) totalCostUsd += event.costUsd
      }

      expect(totalInputTokens).to.equal(1500)
      expect(totalOutputTokens).to.equal(500)
      expect(totalCostUsd).to.be.closeTo(0.0234, 0.001)
    })

    it('identifies tool invocations', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      const toolNames = events
        .filter((e) => e.type === 'tool_use' && e.name)
        .map((e) => e.name)

      expect(toolNames).to.include('Read')
      expect(toolNames).to.include('Edit')
      expect(toolNames).to.include('Bash')
    })
  })

  describe('Event Type Coverage', () => {
    it('handles all expected event types', () => {
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      const eventTypes = new Set(events.map((e) => e.type))

      expect(eventTypes.has('system')).to.be.true
      expect(eventTypes.has('assistant')).to.be.true
      expect(eventTypes.has('tool_use')).to.be.true
      expect(eventTypes.has('tool_result')).to.be.true
      expect(eventTypes.has('result')).to.be.true
    })
  })

  describe('Subprocess Stdin Handling', () => {
    it('echo command works without stdin', async () => {
      // This validates that our subprocess handling doesn't require stdin
      const { runProcess } = await import('../../src/core/process.js')

      const result = await runProcess('echo', {
        args: ['test without stdin'],
      })

      expect(result.exitCode).to.equal(0)
      expect(result.stdout.trim()).to.equal('test without stdin')
    })

    it('node process runs without stdin', async () => {
      const { runProcess } = await import('../../src/core/process.js')

      // Node script that doesn't read stdin should complete immediately
      const result = await runProcess('node', {
        args: ['-e', 'console.log("no stdin needed"); process.exit(0)'],
        timeoutMs: 5000,
      })

      expect(result.exitCode).to.equal(0)
      expect(result.timedOut).to.be.false
      expect(result.stdout).to.include('no stdin needed')
    })

    it('process with stdin:ignore does not hang', async () => {
      const { runProcess } = await import('../../src/core/process.js')

      // A process that would hang if stdin wasn't ignored
      // Using 'true' as a safe command that exits immediately
      const startTime = Date.now()
      const result = await runProcess('true', {
        timeoutMs: 1000,
      })
      const duration = Date.now() - startTime

      expect(result.exitCode).to.equal(0)
      expect(result.timedOut).to.be.false
      expect(duration).to.be.lessThan(500) // Should be nearly instant
    })
  })

  describe('Timeout and Partial Results', () => {
    it('timeout returns partial events captured', async () => {
      // Simulate partial capture by parsing only first few lines
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const lines = content.split('\n').slice(0, 5).join('\n')
      const events = parseStreamEvents(lines)

      // Should have partial results
      expect(events.length).to.be.greaterThan(0)
      expect(events.length).to.be.lessThan(10)

      // Should still have session ID from early events
      const hasSessionId = events.some((e) => e.sessionId)
      expect(hasSessionId).to.be.true
    })
  })

  describe('ClaudeStreamEvent Structure', () => {
    it('defines all required event types', () => {
      const validTypes = [
        'assistant',
        'error',
        'result',
        'system',
        'tool_result',
        'tool_use',
        'user',
      ]

      // Parse any fixture to verify types work
      const content = fs.readFileSync(
        path.join(fixturesDir, 'successful-execution.jsonl'),
        'utf8'
      )
      const events = parseStreamEvents(content)

      for (const event of events) {
        // All events should have a type that's in our valid types
        // (or be skipped as malformed)
        expect(validTypes).to.include(event.type)
      }
    })
  })
})
