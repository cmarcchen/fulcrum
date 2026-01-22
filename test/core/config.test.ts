import { expect } from 'chai'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  createConfig,
  getConfigDir,
  getConfigPath,
  getRepoDisplay,
  isInitialized,
  loadConfig,
  saveConfig,
} from '../../src/core/config.js'
import { ConfigError } from '../../src/core/errors.js'

describe('Config Module', () => {
  let testDir: string

  beforeEach(() => {
    // Create a unique temp directory for each test
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fulcrum-test-'))
  })

  afterEach(() => {
    // Clean up temp directory
    fs.rmSync(testDir, { force: true, recursive: true })
  })

  describe('getConfigDir', () => {
    it('returns .fulcrum directory path', () => {
      const result = getConfigDir(testDir)
      expect(result).to.equal(path.join(testDir, '.fulcrum'))
    })
  })

  describe('getConfigPath', () => {
    it('returns config.json path', () => {
      const result = getConfigPath(testDir)
      expect(result).to.equal(path.join(testDir, '.fulcrum', 'config.json'))
    })
  })

  describe('isInitialized', () => {
    it('returns false when config does not exist', () => {
      expect(isInitialized(testDir)).to.be.false
    })

    it('returns true when config exists', () => {
      const configDir = path.join(testDir, '.fulcrum')
      fs.mkdirSync(configDir, { recursive: true })
      fs.writeFileSync(
        path.join(configDir, 'config.json'),
        JSON.stringify({ initialized: true })
      )
      expect(isInitialized(testDir)).to.be.true
    })
  })

  describe('createConfig', () => {
    it('creates config with repository info', () => {
      const config = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })

      expect(config.github.host).to.equal('github.com')
      expect(config.github.owner).to.equal('test-owner')
      expect(config.github.repo).to.equal('test-repo')
      expect(config.initialized).to.be.true
      expect(config.version).to.equal('1.0')
    })
  })

  describe('saveConfig', () => {
    it('creates .fulcrum directory if not exists', () => {
      const config = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })

      saveConfig(config, testDir)

      const configDir = path.join(testDir, '.fulcrum')
      expect(fs.existsSync(configDir)).to.be.true
    })

    it('writes config to config.json', () => {
      const config = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })

      saveConfig(config, testDir)

      const configPath = path.join(testDir, '.fulcrum', 'config.json')
      expect(fs.existsSync(configPath)).to.be.true

      const content = JSON.parse(fs.readFileSync(configPath, 'utf8'))
      expect(content.github.owner).to.equal('test-owner')
    })

    it('creates directory with restrictive permissions', () => {
      const config = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })

      saveConfig(config, testDir)

      const configDir = path.join(testDir, '.fulcrum')
      const stats = fs.statSync(configDir)
      // Check owner-only permissions (0o700 = 448 in decimal)
      // eslint-disable-next-line no-bitwise
      expect(stats.mode & 0o777).to.equal(0o700)
    })
  })

  describe('loadConfig', () => {
    it('loads existing configuration', () => {
      const originalConfig = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })
      saveConfig(originalConfig, testDir)

      const loadedConfig = loadConfig(testDir)

      expect(loadedConfig.github.owner).to.equal('test-owner')
      expect(loadedConfig.github.repo).to.equal('test-repo')
    })

    it('throws ConfigError when not initialized', () => {
      expect(() => loadConfig(testDir)).to.throw(ConfigError)
    })

    it('throws ConfigError with NOT_INITIALIZED code', () => {
      try {
        loadConfig(testDir)
      } catch (error) {
        expect(error).to.be.instanceOf(ConfigError)
        expect((error as ConfigError).code).to.equal('NOT_INITIALIZED')
      }
    })

    it('throws ConfigError for corrupted config', () => {
      const configDir = path.join(testDir, '.fulcrum')
      fs.mkdirSync(configDir, { recursive: true })
      fs.writeFileSync(
        path.join(configDir, 'config.json'),
        'not valid json {'
      )

      try {
        loadConfig(testDir)
      } catch (error) {
        expect(error).to.be.instanceOf(ConfigError)
        expect((error as ConfigError).code).to.equal('INVALID_CONFIG')
      }
    })
  })

  describe('getRepoDisplay', () => {
    it('returns owner/repo format', () => {
      const config = createConfig({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })

      expect(getRepoDisplay(config)).to.equal('test-owner/test-repo')
    })
  })
})
