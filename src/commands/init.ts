import { Args, Command, Flags } from '@oclif/core'

import { createConfig, isInitialized, saveConfig } from '../core/config.js'
import { ConfigError } from '../core/errors.js'
import { getLogger } from '../core/logger.js'
import { createFormatter } from '../core/output.js'
import {
  formatRepoDisplay,
  formatRepoUrl,
  parseGitHubUrl,
} from '../github/url-parser.js'

export default class Init extends Command {
  static args = {
    repository: Args.string({
      description: 'GitHub repository URL (e.g., https://github.com/owner/repo or owner/repo)',
      required: true,
    }),
  }
static description = 'Initialize Fulcrum for a GitHub repository'
static examples = [
    '<%= config.bin %> <%= command.id %> https://github.com/owner/repo',
    '<%= config.bin %> <%= command.id %> owner/repo',
    '<%= config.bin %> <%= command.id %> git@github.com:owner/repo.git',
  ]
static flags = {
    force: Flags.boolean({
      char: 'f',
      default: false,
      description: 'Overwrite existing configuration',
    }),
    json: Flags.boolean({
      default: false,
      description: 'Output in JSON format',
    }),
  }

  async run(): Promise<void> {
    const logger = getLogger()
    const { args, flags } = await this.parse(Init)
    const formatter = createFormatter(this.log.bind(this), flags.json)

    try {
      // Check if already initialized
      if (isInitialized() && !flags.force) {
        throw new ConfigError(
          'ALREADY_INITIALIZED',
          'Fulcrum is already initialized in this directory',
          "Use 'fulcrum init --force' to reinitialize"
        )
      }

      // Parse the GitHub URL
      logger.debug({ url: args.repository }, 'Parsing repository URL')
      const repo = parseGitHubUrl(args.repository)

      logger.info(
        { host: repo.host, owner: repo.owner, repo: repo.repo },
        'Initializing repository'
      )

      // Create and save configuration
      const config = createConfig(repo)
      saveConfig(config)

      // Output success
      const repoDisplay = formatRepoDisplay(repo)
      const repoUrl = formatRepoUrl(repo)

      if (flags.json) {
        formatter.data({
          host: repo.host,
          initialized: true,
          owner: repo.owner,
          repo: repo.repo,
          url: repoUrl,
        })
      } else {
        formatter.success(`Connected to repository ${repoDisplay}`)
        formatter.info(`Repository URL: ${repoUrl}`)
        formatter.info('Configuration saved to .fulcrum/config.json')
      }
    } catch (error) {
      formatter.outputError(error)
      this.exit(1)
    }
  }
}
