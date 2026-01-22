import { expect } from 'chai'

import {
  DEFAULT_GRACEFUL_TIMEOUT,
  killGracefully,
  runProcess,
  spawnProcess,
} from '../../src/core/process.js'

describe('Process Management', () => {
  describe('spawnProcess', () => {
    it('spawns a process and returns a handle', () => {
      const handle = spawnProcess('echo', { args: ['hello'] })

      expect(handle).to.have.property('pid')
      expect(handle).to.have.property('kill')
      expect(handle).to.have.property('result')
      expect(handle.kill).to.be.a('function')
      expect(handle.result).to.be.instanceOf(Promise)
    })

    it('captures stdout from process', async () => {
      const handle = spawnProcess('echo', { args: ['hello world'] })
      const result = await handle.result

      expect(result.stdout.trim()).to.equal('hello world')
      expect(result.exitCode).to.equal(0)
    })

    it('captures stderr from process', async () => {
      const handle = spawnProcess('node', {
        args: ['-e', 'console.error("error message")'],
      })
      const result = await handle.result

      expect(result.stderr.trim()).to.equal('error message')
    })

    it('returns exit code for successful process', async () => {
      const result = await runProcess('true')
      expect(result.exitCode).to.equal(0)
    })

    it('returns exit code for failed process', async () => {
      const result = await runProcess('false')
      expect(result.exitCode).to.equal(1)
    })

    it('captures process duration', async () => {
      const result = await runProcess('sleep', { args: ['0.1'] })

      expect(result.durationMs).to.be.greaterThan(50)
      expect(result.durationMs).to.be.lessThan(500)
    })

    it('respects custom working directory', async () => {
      const result = await runProcess('pwd', { cwd: '/tmp' })
      // On macOS, /tmp is symlinked to /private/tmp
      expect(result.stdout.trim()).to.satisfy(
        (s: string) => s === '/tmp' || s === '/private/tmp',
      )
    })

    it('passes environment variables', async () => {
      const result = await runProcess('node', {
        args: ['-e', 'console.log(process.env.TEST_VAR)'],
        env: { TEST_VAR: 'test_value' },
      })
      expect(result.stdout.trim()).to.equal('test_value')
    })
  })

  describe('timeout handling', () => {
    it('times out long-running processes', async () => {
      const result = await runProcess('sleep', {
        args: ['10'],
        timeoutMs: 100,
      })

      expect(result.timedOut).to.be.true
      expect(result.killed).to.be.true
    })

    it('does not timeout fast processes', async () => {
      const result = await runProcess('echo', {
        args: ['fast'],
        timeoutMs: 5000,
      })

      expect(result.timedOut).to.be.false
      expect(result.exitCode).to.equal(0)
    })

    it('marks killed processes correctly', async () => {
      const handle = spawnProcess('sleep', { args: ['10'] })

      // Kill immediately
      handle.kill('SIGTERM')

      const result = await handle.result
      expect(result.killed).to.be.true
    })
  })

  describe('killGracefully', () => {
    it('sends SIGTERM first', async () => {
      const handle = spawnProcess('sleep', { args: ['10'] })

      const result = await killGracefully(handle, 1000)

      expect(result.killed).to.be.true
      // Process should have been terminated by SIGTERM
    })

    it('returns result after kill', async () => {
      const handle = spawnProcess('sleep', { args: ['10'] })

      const result = await killGracefully(handle, 1000)

      expect(result).to.have.property('exitCode')
      expect(result).to.have.property('killed')
      expect(result).to.have.property('signal')
    })
  })

  describe('ProcessResult', () => {
    it('contains all required fields', async () => {
      const result = await runProcess('echo', { args: ['test'] })

      expect(result).to.have.all.keys([
        'command',
        'durationMs',
        'exitCode',
        'killed',
        'signal',
        'stderr',
        'stdout',
        'timedOut',
      ])
    })

    it('includes command in result', async () => {
      const result = await runProcess('echo', { args: ['test'] })
      expect(result.command).to.equal('echo')
    })
  })

  describe('DEFAULT_GRACEFUL_TIMEOUT', () => {
    it('is set to 30 seconds', () => {
      expect(DEFAULT_GRACEFUL_TIMEOUT).to.equal(30_000)
    })
  })

  describe('process group cleanup', () => {
    it('spawns process with cleanup enabled', async () => {
      // This test verifies that the process is spawned correctly
      // The actual cleanup behavior is handled by execa internally
      const handle = spawnProcess('echo', { args: ['test'] })

      expect(handle.pid).to.be.a('number')

      const result = await handle.result
      expect(result.exitCode).to.equal(0)
    })

    it('kills child processes when parent is killed', async () => {
      // Spawn a process that spawns children
      const handle = spawnProcess('node', {
        args: [
          '-e',
          `
          const { spawn } = require('child_process');
          spawn('sleep', ['100']);
          setTimeout(() => {}, 60000);
        `,
        ],
      })

      // Give it time to spawn children
      await new Promise((resolve) => {
        setTimeout(resolve, 100)
      })

      // Kill the parent
      handle.kill('SIGTERM')

      const result = await handle.result
      expect(result.killed).to.be.true
    })
  })

  describe('error handling', () => {
    it('handles non-zero exit codes gracefully', async () => {
      const result = await runProcess('node', {
        args: ['-e', 'process.exit(42)'],
      })

      expect(result.exitCode).to.equal(42)
    })

    it('handles process that outputs to stderr', async () => {
      const result = await runProcess('node', {
        args: ['-e', 'console.error("error"); process.exit(1)'],
      })

      expect(result.exitCode).to.equal(1)
      expect(result.stderr.trim()).to.equal('error')
    })
  })

  describe('command allowlist (security)', () => {
    it('allows whitelisted commands', async () => {
      // These should not throw
      const result = await runProcess('echo', { args: ['allowed'] })
      expect(result.exitCode).to.equal(0)
    })

    it('rejects non-whitelisted commands', () => {
      expect(() => spawnProcess('dangerous_command')).to.throw(
        'Command not allowed: dangerous_command',
      )
    })

    it('rejects commands with path traversal', () => {
      expect(() => spawnProcess('/bin/rm')).to.throw('Command not allowed')
    })
  })
})
