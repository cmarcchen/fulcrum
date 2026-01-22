/**
 * Configuration management module
 * Stores and retrieves Fulcrum configuration from .fulcrum/config.json
 */

import fs from 'node:fs'
import path from 'node:path'

import { ConfigError } from './errors.js'
import { getLogger } from './logger.js'

/**
 * Fulcrum configuration structure
 */
export interface FulcrumConfig {
  github: {
    host: string
    owner: string
    repo: string
  }
  initialized: boolean
  version: string
}

/**
 * Configuration file name
 */
const CONFIG_DIR = '.fulcrum'
const CONFIG_FILE = 'config.json'
const CONFIG_VERSION = '1.0'

/**
 * Get the configuration directory path
 */
export function getConfigDir(cwd: string = process.cwd()): string {
  return path.join(cwd, CONFIG_DIR)
}

/**
 * Get the configuration file path
 */
export function getConfigPath(cwd: string = process.cwd()): string {
  return path.join(getConfigDir(cwd), CONFIG_FILE)
}

/**
 * Check if Fulcrum is initialized in the current directory
 */
export function isInitialized(cwd: string = process.cwd()): boolean {
  const configPath = getConfigPath(cwd)
  return fs.existsSync(configPath)
}

/**
 * Load configuration from disk
 *
 * @param cwd - Working directory (defaults to process.cwd())
 * @returns Loaded configuration
 * @throws ConfigError if not initialized or config is invalid
 */
export function loadConfig(cwd: string = process.cwd()): FulcrumConfig {
  const logger = getLogger()
  const configPath = getConfigPath(cwd)

  if (!fs.existsSync(configPath)) {
    throw new ConfigError(
      'NOT_INITIALIZED',
      'Fulcrum is not initialized in this directory',
      "Run 'fulcrum init <repo-url>' to initialize"
    )
  }

  try {
    const content = fs.readFileSync(configPath, 'utf8')
    const config = JSON.parse(content) as FulcrumConfig

    logger.debug({ configPath }, 'Loaded configuration')

    return config
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new ConfigError(
        'INVALID_CONFIG',
        'Configuration file is corrupted',
        "Delete .fulcrum/config.json and run 'fulcrum init' again"
      )
    }

    throw error
  }
}

/**
 * Save configuration to disk
 *
 * @param config - Configuration to save
 * @param cwd - Working directory (defaults to process.cwd())
 */
export function saveConfig(
  config: FulcrumConfig,
  cwd: string = process.cwd()
): void {
  const logger = getLogger()
  const configDir = getConfigDir(cwd)
  const configPath = getConfigPath(cwd)

  // Ensure config directory exists with restrictive permissions
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { mode: 0o700, recursive: true })
  }

  // Write config file with restrictive permissions
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  })

  logger.debug({ configPath }, 'Saved configuration')
}

/**
 * Create initial configuration for a repository
 */
export function createConfig(repo: {
  host: string
  owner: string
  repo: string
}): FulcrumConfig {
  return {
    github: {
      host: repo.host,
      owner: repo.owner,
      repo: repo.repo,
    },
    initialized: true,
    version: CONFIG_VERSION,
  }
}

/**
 * Get repository display string from config
 */
export function getRepoDisplay(config: FulcrumConfig): string {
  return `${config.github.owner}/${config.github.repo}`
}
