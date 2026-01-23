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

/**
 * Validate that the current directory's git remote matches the configured repository.
 * This prevents accidentally running Fulcrum in the wrong directory.
 *
 * @param config - The loaded Fulcrum configuration
 * @param cwd - Working directory to check
 * @throws ConfigError if the directory doesn't match the configured repo
 */
export async function validateRepoMatch(
  config: FulcrumConfig,
  cwd: string = process.cwd()
): Promise<void> {
  const logger = getLogger()
  const { execSync } = await import('node:child_process')

  try {
    // Get the git remote URL
    const remoteUrl = execSync('git remote get-url origin', {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim()

    logger.debug({ remoteUrl }, 'Checking git remote')

    // Extract owner/repo from remote URL
    // Handles: git@github.com:owner/repo.git, https://github.com/owner/repo.git, https://github.com/owner/repo
    const patterns = [
      /github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/,
      /github\.com[:/]([^/]+)\/([^/.]+)$/,
    ]

    let matchedOwner: null | string = null
    let matchedRepo: null | string = null

    for (const pattern of patterns) {
      const match = remoteUrl.match(pattern)
      if (match) {
        matchedOwner = match[1]
        matchedRepo = match[2]
        break
      }
    }

    if (!matchedOwner || !matchedRepo) {
      throw new ConfigError(
        'REPO_MISMATCH',
        `Could not parse git remote URL: ${remoteUrl}`,
        'Ensure you are in a valid git repository with a GitHub remote'
      )
    }

    // Compare with configured repo
    const configOwner = config.github.owner.toLowerCase()
    const configRepo = config.github.repo.toLowerCase()
    const actualOwner = matchedOwner.toLowerCase()
    const actualRepo = matchedRepo.toLowerCase()

    if (actualOwner !== configOwner || actualRepo !== configRepo) {
      throw new ConfigError(
        'REPO_MISMATCH',
        `Current directory is ${matchedOwner}/${matchedRepo} but Fulcrum is configured for ${config.github.owner}/${config.github.repo}`,
        `Either run 'fulcrum init' in the correct repository, or cd to a clone of ${config.github.owner}/${config.github.repo}`
      )
    }

    logger.debug(
      { actualOwner, actualRepo, configOwner, configRepo },
      'Repository match validated'
    )
  } catch (error) {
    if (error instanceof ConfigError) {
      throw error
    }

    // Git command failed - likely not a git repo
    throw new ConfigError(
      'NOT_GIT_REPO',
      'Current directory is not a git repository',
      'Run fulcrum from inside a cloned GitHub repository'
    )
  }
}
