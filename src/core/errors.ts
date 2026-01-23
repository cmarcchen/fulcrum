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
  | 'PERMISSION_DENIED'
  | 'PR_CREATE_FAILED'
  | 'RATE_LIMITED'
  | 'REPO_NOT_FOUND'

const GITHUB_HINTS: Record<GitHubErrorCode, string> = {
  API_ERROR: 'Check your network connection and try again',
  AUTH_FAILED: "Run 'gh auth login' to authenticate with GitHub",
  BRANCH_EXISTS: 'Use a different branch name or delete the existing branch',
  ISSUE_NOT_FOUND: 'Verify the issue number and repository are correct',
  PERMISSION_DENIED:
    'Ensure you have write access to the repository',
  PR_CREATE_FAILED: 'Check branch status and try again',
  RATE_LIMITED: 'Wait a few minutes before retrying',
  REPO_NOT_FOUND:
    "Verify the repository URL is correct and you have access",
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
  | 'EXECUTION_FAILED'
  | 'NOT_INSTALLED'
  | 'PARSE_ERROR'
  | 'TIMEOUT'

const CLAUDE_HINTS: Record<ClaudeErrorCode, string> = {
  API_ERROR: 'Check your Claude API key and network connection',
  EXECUTION_FAILED:
    'Review the task logs for details and retry',
  NOT_INSTALLED:
    "Install Claude Code CLI: npm install -g @anthropic-ai/claude-code",
  PARSE_ERROR: 'This may be a bug - please report it',
  TIMEOUT: 'The task took too long - consider breaking it into smaller tasks',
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
  | 'INVALID_CONFIG'
  | 'INVALID_REPO_URL'
  | 'MISSING_CONFIG'
  | 'MISSING_ENV_VAR'
  | 'NOT_GIT_REPO'
  | 'NOT_INITIALIZED'
  | 'REPO_MISMATCH'

const CONFIG_HINTS: Record<ConfigErrorCode, string> = {
  ALREADY_INITIALIZED:
    "Use 'fulcrum init --force' to reinitialize",
  INVALID_CONFIG:
    "Check your configuration file format and required fields",
  INVALID_REPO_URL:
    "Use format: 'owner/repo' or 'https://github.com/owner/repo'",
  MISSING_CONFIG:
    "Run 'fulcrum init <repo>' to initialize the project",
  MISSING_ENV_VAR: 'Set the required environment variable and try again',
  NOT_GIT_REPO:
    'Run fulcrum from inside a cloned GitHub repository',
  NOT_INITIALIZED:
    "Run 'fulcrum init <repo-url>' to initialize",
  REPO_MISMATCH:
    'Run fulcrum from inside the correct repository clone',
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
  | 'INVALID_STATE'
  | 'NOT_FOUND'
  | 'TEST_FAILED'

const TASK_HINTS: Record<TaskErrorCode, string> = {
  ALREADY_CLAIMED: 'This issue is being worked on by another worker',
  BLOCKED:
    'The task has unresolved dependencies - check linked issues',
  BRANCH_FAILED: 'Ensure git repository is clean and you have push access',
  BUILD_FAILED: 'Review build errors in the logs and fix the issues',
  INVALID_STATE: 'The task is in an unexpected state - check its status',
  NOT_FOUND: 'The task may have been completed or cancelled',
  TEST_FAILED: 'Review test failures in the logs and fix the issues',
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
