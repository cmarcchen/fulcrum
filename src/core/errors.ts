/**
 * Error taxonomy for Fulcrum
 * All errors follow format: [Category] CODE: Message
 * Each error includes an actionable recovery hint
 */

/**
 * Error categories in Fulcrum
 */
export type ErrorCategory = 'Claude' | 'Config' | 'GitHub' | 'Task'

/**
 * Base error class for all Fulcrum errors
 * Provides consistent formatting and recovery hints
 */
export abstract class FulcrumError extends Error {
  abstract readonly category: ErrorCategory
  abstract readonly code: string
  abstract readonly hint: string

  constructor(message: string) {
    super(message)
    this.name = this.constructor.name

    // Maintains proper stack trace for V8 engines
    Error.captureStackTrace(this, this.constructor)
  }

  /**
   * Format error for user display (no stack trace)
   * Format: [Category] CODE: Message
   */
  format(): string {
    return `[${this.category}] ${this.code}: ${this.message}`
  }

  /**
   * Format error with recovery hint
   */
  formatWithHint(): string {
    return `${this.format()}\nHint: ${this.hint}`
  }

  /**
   * Convert to JSON for --json output
   */
  toJSON(): Record<string, string> {
    return {
      category: this.category,
      code: this.code,
      hint: this.hint,
      message: this.message,
    }
  }
}

// =============================================================================
// GitHub Errors
// =============================================================================

export type GitHubErrorCode =
  | 'API_ERROR'
  | 'AUTH_FAILED'
  | 'BRANCH_EXISTS'
  | 'ISSUE_NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'NO_ISSUES_AVAILABLE'
  | 'PERMISSION_DENIED'
  | 'PR_CREATE_FAILED'
  | 'RATE_LIMITED'
  | 'REPO_NOT_FOUND'

const GITHUB_HINTS: Record<GitHubErrorCode, string> = {
  API_ERROR: 'Check your network connection and GitHub status (https://githubstatus.com)',
  AUTH_FAILED: "Run 'gh auth login' to authenticate with GitHub",
  BRANCH_EXISTS: "Delete the existing branch with 'git push origin --delete <branch>' or use --force",
  ISSUE_NOT_FOUND: 'Verify the issue number exists and is open in the repository',
  NETWORK_ERROR: 'Check your internet connection and try again. If using VPN, try disabling it temporarily.',
  NO_ISSUES_AVAILABLE: "Create issues labeled 'fulcrum' or 'good first issue' in the repository",
  PERMISSION_DENIED: "Ensure you have write access. Run 'gh repo view' to check permissions.",
  PR_CREATE_FAILED: 'Ensure the branch has commits and is pushed. Check for draft PR or existing PR.',
  RATE_LIMITED: 'GitHub API rate limit hit. Wait 5-10 minutes or use a personal access token for higher limits.',
  REPO_NOT_FOUND: "Verify the repository URL. Run 'gh repo view <owner/repo>' to test access.",
}

/**
 * Errors related to GitHub API interactions
 */
export class GitHubError extends FulcrumError {
  readonly category = 'GitHub' as const
  readonly hint: string

  constructor(
    readonly code: GitHubErrorCode,
    message: string,
    hint?: string,
  ) {
    super(message)
    this.hint = hint ?? GITHUB_HINTS[code]
  }
}

// =============================================================================
// Claude Errors
// =============================================================================

export type ClaudeErrorCode =
  | 'API_ERROR'
  | 'BUDGET_EXCEEDED'
  | 'EXECUTION_FAILED'
  | 'NOT_INSTALLED'
  | 'PARSE_ERROR'
  | 'SESSION_INVALID'
  | 'TIMEOUT'

const CLAUDE_HINTS: Record<ClaudeErrorCode, string> = {
  API_ERROR: 'Check your API key with ANTHROPIC_API_KEY env var. Verify at https://console.anthropic.com',
  BUDGET_EXCEEDED: "Increase --max-budget-usd or review cost efficiency. Current task used more than allocated budget.",
  EXECUTION_FAILED: "Review the task logs with 'fulcrum logs'. Check for permission issues or invalid code changes.",
  NOT_INSTALLED: "Install Claude Code CLI: Run 'npm install -g @anthropic-ai/claude-code' then 'claude --version'",
  PARSE_ERROR: 'Claude returned invalid JSON. This may be a bug - please report with logs at github.com/cmarcchen/fulcrum/issues',
  SESSION_INVALID: 'Session ID is invalid or expired. The task will start fresh with a new session.',
  TIMEOUT: "Task exceeded time limit. Use 'fulcrum retry' to continue, or break the issue into smaller tasks.",
}

/**
 * Errors related to Claude Code execution
 */
export class ClaudeError extends FulcrumError {
  readonly category = 'Claude' as const
  readonly hint: string

  constructor(
    readonly code: ClaudeErrorCode,
    message: string,
    hint?: string,
  ) {
    super(message)
    this.hint = hint ?? CLAUDE_HINTS[code]
  }
}

// =============================================================================
// Config Errors
// =============================================================================

export type ConfigErrorCode =
  | 'ALREADY_INITIALIZED'
  | 'DIRTY_WORKING_TREE'
  | 'INVALID_CONFIG'
  | 'INVALID_REPO_URL'
  | 'MISSING_CONFIG'
  | 'MISSING_ENV_VAR'
  | 'NOT_GIT_REPO'
  | 'NOT_INITIALIZED'
  | 'REPO_MISMATCH'

const CONFIG_HINTS: Record<ConfigErrorCode, string> = {
  ALREADY_INITIALIZED: "Use 'fulcrum init --force' to reinitialize, or delete .fulcrum/ directory",
  DIRTY_WORKING_TREE: "Commit or stash your changes first. Run 'git status' to see uncommitted files.",
  INVALID_CONFIG: "Check .fulcrum/config.json format. Delete and run 'fulcrum init' to regenerate.",
  INVALID_REPO_URL: "Use format: 'owner/repo' or 'https://github.com/owner/repo'. Example: 'fulcrum init myorg/myrepo'",
  MISSING_CONFIG: "Run 'fulcrum init <repo>' to initialize. Example: 'fulcrum init owner/repo'",
  MISSING_ENV_VAR: 'Set the required environment variable. Example: export GITHUB_TOKEN=your_token',
  NOT_GIT_REPO: "Run 'git clone <repo-url>' first, then cd into the directory and run fulcrum",
  NOT_INITIALIZED: "Run 'fulcrum init <repo-url>' first. Example: 'fulcrum init https://github.com/owner/repo'",
  REPO_MISMATCH: "You're in the wrong directory. Run 'fulcrum status' to see configured repo, or cd to correct directory.",
}

/**
 * Errors related to configuration and environment
 */
export class ConfigError extends FulcrumError {
  readonly category = 'Config' as const
  readonly hint: string

  constructor(
    readonly code: ConfigErrorCode,
    message: string,
    hint?: string,
  ) {
    super(message)
    this.hint = hint ?? CONFIG_HINTS[code]
  }
}

// =============================================================================
// Task Errors
// =============================================================================

export type TaskErrorCode =
  | 'ALREADY_CLAIMED'
  | 'BLOCKED'
  | 'BRANCH_FAILED'
  | 'BUILD_FAILED'
  | 'COMMIT_FAILED'
  | 'INVALID_STATE'
  | 'NOT_FOUND'
  | 'PUSH_FAILED'
  | 'TEST_FAILED'

const TASK_HINTS: Record<TaskErrorCode, string> = {
  ALREADY_CLAIMED: "This issue has 'fulcrum:claimed' label. Wait for the current worker to finish or manually remove the label.",
  BLOCKED: "The task has unresolved dependencies. Check linked issues in the GitHub issue description.",
  BRANCH_FAILED: "Ensure git repo is clean ('git status') and you have push access ('gh repo view').",
  BUILD_FAILED: "Review build errors with 'fulcrum logs'. Common issues: missing deps, TypeScript errors.",
  COMMIT_FAILED: "Git commit failed. Check for pre-commit hooks or staged file issues with 'git status'.",
  INVALID_STATE: "The task is in an unexpected state. Use 'fulcrum status' to check, or 'fulcrum stop' to reset.",
  NOT_FOUND: "The issue may have been closed, deleted, or completed. Check GitHub for current status.",
  PUSH_FAILED: "Git push failed. Check remote access with 'git push --dry-run' and branch protection rules.",
  TEST_FAILED: "Tests failed during validation. Review with 'fulcrum logs' and fix failing tests manually.",
}

/**
 * Errors related to task execution
 */
export class TaskError extends FulcrumError {
  readonly category = 'Task' as const
  readonly hint: string

  constructor(
    readonly code: TaskErrorCode,
    message: string,
    hint?: string,
  ) {
    super(message)
    this.hint = hint ?? TASK_HINTS[code]
  }
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Type guard to check if an error is a FulcrumError
 */
export function isFulcrumError(error: unknown): error is FulcrumError {
  return error instanceof FulcrumError
}

/**
 * Format any error for user display
 * FulcrumErrors are formatted with category/code
 * Other errors show a generic message (no stack trace)
 */
export function formatError(error: unknown): string {
  if (isFulcrumError(error)) {
    return error.formatWithHint()
  }

  if (error instanceof Error) {
    return `[Error] UNEXPECTED: ${error.message}\nHint: This may be a bug - please report it with the command you ran`
  }

  return `[Error] UNEXPECTED: An unknown error occurred\nHint: This may be a bug - please report it with the command you ran`
}

/**
 * Format error for JSON output
 */
export function formatErrorJson(
  error: unknown,
): Record<string, string> {
  if (isFulcrumError(error)) {
    return error.toJSON()
  }

  if (error instanceof Error) {
    return {
      category: 'Error',
      code: 'UNEXPECTED',
      hint: 'This may be a bug - please report it with the command you ran',
      message: error.message,
    }
  }

  return {
    category: 'Error',
    code: 'UNEXPECTED',
    hint: 'This may be a bug - please report it with the command you ran',
    message: 'An unknown error occurred',
  }
}
