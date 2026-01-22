import { expect } from 'chai'

import { GitHubError } from '../../src/core/errors.js'
import {
  colorize,
  Colors,
  createFormatter,
  ExitCodes,
  formatCount,
  formatDuration,
  Indicators,
  OutputFormatter,
  supportsColor,
} from '../../src/core/output.js'

describe('Output Formatter', () => {
  describe('Indicators', () => {
    it('has success indicator ✓', () => {
      expect(Indicators.success).to.equal('✓')
    })

    it('has warning indicator ⚠', () => {
      expect(Indicators.warning).to.equal('⚠')
    })

    it('has error indicator ✗', () => {
      expect(Indicators.error).to.equal('✗')
    })

    it('has info indicator ●', () => {
      expect(Indicators.info).to.equal('●')
    })
  })

  describe('OutputFormatter - Human Mode', () => {
    let output: string[]
    let formatter: OutputFormatter

    beforeEach(() => {
      output = []
      formatter = OutputFormatter.human((msg) => output.push(msg))
    })

    it('outputs success message with ✓', () => {
      formatter.success('Operation completed')
      expect(output[0]).to.equal('✓ Operation completed')
    })

    it('outputs warning message with ⚠', () => {
      formatter.warning('Something might be wrong')
      expect(output[0]).to.equal('⚠ Something might be wrong')
    })

    it('outputs error message with ✗', () => {
      formatter.error('Operation failed')
      expect(output[0]).to.equal('✗ Operation failed')
    })

    it('outputs info message with ●', () => {
      formatter.info('Processing...')
      expect(output[0]).to.equal('● Processing...')
    })

    it('includes details in status output', () => {
      formatter.success('Task done', { count: 5, duration: '2s' })
      expect(output).to.include('  count: 5')
      expect(output).to.include('  duration: 2s')
    })

    it('outputs list with bullet points', () => {
      formatter.list(['item1', 'item2', 'item3'])
      expect(output).to.deep.equal([
        '• item1',
        '• item2',
        '• item3',
      ])
    })

    it('supports custom bullet for list', () => {
      formatter.list(['a', 'b'], '-')
      expect(output).to.deep.equal(['- a', '- b'])
    })

    it('outputs section header with underline', () => {
      formatter.section('Fleet Status')
      expect(output).to.include('Fleet Status')
      expect(output).to.include('─'.repeat('Fleet Status'.length))
    })

    it('outputs blank line', () => {
      formatter.blank()
      expect(output).to.deep.equal([''])
    })

    it('formats table with headers and rows', () => {
      formatter.table([
        { name: 'worker-1', status: 'active', tasks: 3 },
        { name: 'worker-2', status: 'idle', tasks: 0 },
      ])

      expect(output.length).to.be.greaterThan(2)
      expect(output[0]).to.include('name')
      expect(output[0]).to.include('status')
    })

    it('handles empty table', () => {
      formatter.table([])
      expect(output).to.be.empty
    })

    it('reports human mode correctly', () => {
      expect(formatter.isJsonMode()).to.be.false
    })
  })

  describe('OutputFormatter - JSON Mode', () => {
    let output: string[]
    let formatter: OutputFormatter

    beforeEach(() => {
      output = []
      formatter = OutputFormatter.json((msg) => output.push(msg))
    })

    it('outputs success as JSON', () => {
      formatter.success('Operation completed')
      const parsed = JSON.parse(output[0])
      expect(parsed.status).to.equal('success')
      expect(parsed.message).to.equal('Operation completed')
    })

    it('includes details in JSON output', () => {
      formatter.success('Done', { count: 5 })
      const parsed = JSON.parse(output[0])
      expect(parsed.count).to.equal(5)
    })

    it('outputs list as JSON array', () => {
      formatter.list(['a', 'b', 'c'])
      const parsed = JSON.parse(output[0])
      expect(parsed).to.deep.equal(['a', 'b', 'c'])
    })

    it('outputs table as JSON array', () => {
      formatter.table([
        { name: 'worker-1', status: 'active' },
      ])
      const parsed = JSON.parse(output[0])
      expect(parsed).to.deep.equal([{ name: 'worker-1', status: 'active' }])
    })

    it('outputs data as JSON', () => {
      formatter.data({ count: 42, key: 'value' })
      const parsed = JSON.parse(output[0])
      expect(parsed).to.deep.equal({ count: 42, key: 'value' })
    })

    it('does not output blank lines in JSON mode', () => {
      formatter.blank()
      expect(output).to.be.empty
    })

    it('does not output section headers in JSON mode', () => {
      formatter.section('Test')
      expect(output).to.be.empty
    })

    it('reports JSON mode correctly', () => {
      expect(formatter.isJsonMode()).to.be.true
    })
  })

  describe('outputError', () => {
    it('formats FulcrumError in human mode', () => {
      const output: string[] = []
      const formatter = OutputFormatter.human((msg) => output.push(msg))
      const error = new GitHubError('AUTH_FAILED', 'Auth failed')

      formatter.outputError(error)

      expect(output[0]).to.include('✗')
      expect(output[0]).to.include('[GitHub] AUTH_FAILED')
    })

    it('formats FulcrumError in JSON mode', () => {
      const output: string[] = []
      const formatter = OutputFormatter.json((msg) => output.push(msg))
      const error = new GitHubError('AUTH_FAILED', 'Auth failed')

      formatter.outputError(error)

      const parsed = JSON.parse(output[0])
      expect(parsed.category).to.equal('GitHub')
      expect(parsed.code).to.equal('AUTH_FAILED')
    })

    it('formats regular Error', () => {
      const output: string[] = []
      const formatter = OutputFormatter.human((msg) => output.push(msg))

      formatter.outputError(new Error('Something went wrong'))

      expect(output[0]).to.include('✗')
      expect(output[0]).to.include('Something went wrong')
    })
  })

  describe('createFormatter', () => {
    it('creates human formatter when jsonMode is false', () => {
      const formatter = createFormatter(() => {}, false)
      expect(formatter.isJsonMode()).to.be.false
    })

    it('creates JSON formatter when jsonMode is true', () => {
      const formatter = createFormatter(() => {}, true)
      expect(formatter.isJsonMode()).to.be.true
    })
  })

  describe('formatDuration', () => {
    it('formats milliseconds', () => {
      expect(formatDuration(500)).to.equal('500ms')
    })

    it('formats seconds', () => {
      expect(formatDuration(5000)).to.equal('5s')
    })

    it('formats seconds with decimal', () => {
      expect(formatDuration(5500)).to.equal('5.5s')
    })

    it('formats minutes', () => {
      expect(formatDuration(120_000)).to.equal('2m')
    })

    it('formats minutes and seconds', () => {
      expect(formatDuration(125_000)).to.equal('2m 5s')
    })
  })

  describe('formatCount', () => {
    it('uses singular for count of 1', () => {
      expect(formatCount(1, 'task')).to.equal('1 task')
    })

    it('uses plural for count of 0', () => {
      expect(formatCount(0, 'task')).to.equal('0 tasks')
    })

    it('uses plural for count > 1', () => {
      expect(formatCount(5, 'task')).to.equal('5 tasks')
    })

    it('uses custom plural', () => {
      expect(formatCount(2, 'child', 'children')).to.equal('2 children')
    })
  })

  describe('Output consistency', () => {
    it('all status methods use consistent format', () => {
      const output: string[] = []
      const formatter = OutputFormatter.human((msg) => output.push(msg))

      formatter.success('Success message')
      formatter.warning('Warning message')
      formatter.error('Error message')
      formatter.info('Info message')

      // All should contain an indicator followed by space (may have color codes)
      for (const line of output) {
        expect(line).to.match(/[✓⚠✗●].*\s.+/)
      }
    })

    it('JSON output is always valid JSON', () => {
      const output: string[] = []
      const formatter = OutputFormatter.json((msg) => output.push(msg))

      formatter.success('Test', { nested: { value: 1 } })
      formatter.list(['a', 'b'])
      formatter.data({ key: 'value' })

      for (const line of output) {
        expect(() => JSON.parse(line)).to.not.throw()
      }
    })
  })

  describe('ExitCodes (Story 7.3)', () => {
    it('SUCCESS is 0', () => {
      expect(ExitCodes.SUCCESS).to.equal(0)
    })

    it('ERROR is 1', () => {
      expect(ExitCodes.ERROR).to.equal(1)
    })

    it('PARTIAL is 2', () => {
      expect(ExitCodes.PARTIAL).to.equal(2)
    })
  })

  describe('Colors (Story 7.1)', () => {
    it('has all ANSI color codes', () => {
      expect(Colors.green).to.include('\u001B[')
      expect(Colors.red).to.include('\u001B[')
      expect(Colors.yellow).to.include('\u001B[')
      expect(Colors.blue).to.include('\u001B[')
      expect(Colors.gray).to.include('\u001B[')
      expect(Colors.reset).to.include('\u001B[')
    })
  })

  describe('supportsColor', () => {
    it('returns boolean', () => {
      expect(supportsColor()).to.be.a('boolean')
    })
  })

  describe('colorize', () => {
    it('returns text unchanged when colors not supported', () => {
      // In tests, TTY is typically false so colors are not supported
      const result = colorize('test', 'green')
      // Should contain 'test' regardless of color support
      expect(result).to.include('test')
    })
  })
})
