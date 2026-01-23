import { runCommand } from '@oclif/test'
import { expect } from 'chai'
import fs from 'node:fs'
import path from 'node:path'

// Clean up any .fulcrum directory in current cwd
function cleanupCwdConfig(): void {
  const cwdConfig = path.join(process.cwd(), '.fulcrum')
  if (fs.existsSync(cwdConfig)) {
    fs.rmSync(cwdConfig, { force: true, recursive: true })
  }
}

describe('start command', () => {
  before(() => {
    cleanupCwdConfig()
  })

  afterEach(() => {
    cleanupCwdConfig()
  })

  describe('when not initialized', () => {
    it('fails with NOT_INITIALIZED error', async () => {
      const { stdout } = await runCommand(['start'])

      expect(stdout).to.include('NOT_INITIALIZED')
      expect(stdout).to.include('fulcrum init')
    })
  })

  describe('when initialized', () => {
    beforeEach(() => {
      // Create a mock config
      const configDir = path.join(process.cwd(), '.fulcrum')
      fs.mkdirSync(configDir, { recursive: true })
      fs.writeFileSync(
        path.join(configDir, 'config.json'),
        JSON.stringify({
          github: {
            host: 'github.com',
            owner: 'test-owner',
            repo: 'test-repo',
          },
          initialized: true,
          version: '1.0',
        })
      )
    })

    // Note: These tests require GitHub authentication
    // Skip if not authenticated
    it('checks authentication before starting', async () => {
      // This test will either succeed (if authenticated) or fail with AUTH_FAILED
      // or REPO_MISMATCH if the current directory doesn't match the config
      const { stdout } = await runCommand(['start'])

      // Either we get auth error, repo not found (fake repo), repo mismatch, or success
      const hasAuthError = stdout.includes('AUTH_FAILED')
      const hasRepoError = stdout.includes('REPO_NOT_FOUND') || stdout.includes('404')
      const hasRepoMismatch = stdout.includes('REPO_MISMATCH')
      const hasSuccess = stdout.includes('Fleet started') || stdout.includes('No actionable issues')

      // Test passes if we got past initialization check (or hit repo mismatch which is expected)
      expect(hasAuthError || hasRepoError || hasRepoMismatch || hasSuccess).to.be.true
    })
  })

  describe('help', () => {
    it('shows help message', async () => {
      const { stdout } = await runCommand(['start', '--help'])

      expect(stdout).to.include('Start fleet operations')
      expect(stdout).to.include('--json')
    })
  })
})
