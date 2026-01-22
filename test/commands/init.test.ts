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

describe('init command', () => {
  before(() => {
    cleanupCwdConfig()
  })

  afterEach(() => {
    cleanupCwdConfig()
  })

  describe('successful initialization', () => {
    it('creates .fulcrum directory and config', async () => {
      const { stdout } = await runCommand(['init', 'owner/repo'])

      expect(stdout).to.include('Connected to repository owner/repo')

      const configDir = path.join(process.cwd(), '.fulcrum')
      expect(fs.existsSync(configDir)).to.be.true

      const configPath = path.join(configDir, 'config.json')
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))

      expect(config.github.owner).to.equal('owner')
      expect(config.github.repo).to.equal('repo')
      expect(config.github.host).to.equal('github.com')
      expect(config.initialized).to.be.true
    })

    it('parses HTTPS URL correctly', async () => {
      await runCommand(['init', 'https://github.com/test/project'])

      const configPath = path.join(process.cwd(), '.fulcrum', 'config.json')
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))

      expect(config.github.owner).to.equal('test')
      expect(config.github.repo).to.equal('project')
    })
  })

  describe('JSON output', () => {
    it('outputs JSON when --json flag is used', async () => {
      const { stdout } = await runCommand(['init', 'owner/repo', '--json'])

      // Extract just the JSON part (first line)
      const jsonLine = stdout.split('\n')[0]
      const result = JSON.parse(jsonLine)

      expect(result.owner).to.equal('owner')
      expect(result.repo).to.equal('repo')
      expect(result.initialized).to.be.true
    })
  })

  describe('already initialized', () => {
    it('fails when already initialized without --force', async () => {
      // First init
      await runCommand(['init', 'owner/repo'])

      // Second init should fail
      const { stdout } = await runCommand(['init', 'another/repo'])

      expect(stdout).to.include('ALREADY_INITIALIZED')
    })

    it('succeeds when reinitializing with --force', async () => {
      // First init
      await runCommand(['init', 'owner/repo'])

      // Second init with --force
      const { stdout } = await runCommand(['init', 'another/repo', '--force'])

      expect(stdout).to.include('Connected to repository another/repo')

      // Verify config was updated
      const configPath = path.join(process.cwd(), '.fulcrum', 'config.json')
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
      expect(config.github.owner).to.equal('another')
    })
  })

  describe('invalid URL', () => {
    it('fails with invalid URL and shows hint', async () => {
      const { stdout } = await runCommand(['init', 'invalid-no-slash'])

      expect(stdout).to.include('INVALID_CONFIG')
      expect(stdout).to.include('owner/repo')
    })
  })
})
