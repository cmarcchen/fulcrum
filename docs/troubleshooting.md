# Troubleshooting Guide

Common issues and their solutions when using Fulcrum.

## Table of Contents

1. [Authentication Issues](#authentication-issues)
2. [Initialization Issues](#initialization-issues)
3. [Execution Issues](#execution-issues)
4. [GitHub Issues](#github-issues)
5. [Claude Code Issues](#claude-code-issues)

---

## Authentication Issues

### `[GitHub] AUTH_FAILED: Authentication failed`

**Cause**: GitHub CLI is not authenticated.

**Solution**:
```bash
# Authenticate with GitHub
gh auth login

# Verify authentication
gh auth status
```

### `[Claude] API_ERROR: Check your API key`

**Cause**: Claude Code cannot authenticate with Anthropic API.

**Solution**:
```bash
# Verify Claude Code is working
claude --version

# Test a simple prompt
claude --print "Hello"

# If using API key, set environment variable
export ANTHROPIC_API_KEY=your_key_here
```

---

## Initialization Issues

### `[Config] NOT_GIT_REPO: Not a git repository`

**Cause**: Running Fulcrum outside a git repository.

**Solution**:
```bash
# Clone the repository first
git clone https://github.com/owner/repo
cd repo

# Then initialize
fulcrum init owner/repo
```

### `[Config] REPO_MISMATCH: Wrong repository`

**Cause**: Current directory is not the configured repository.

**Solution**:
```bash
# Check current directory
pwd

# Check configured repo
cat .fulcrum/config.json

# Navigate to correct directory
cd /path/to/correct/repo
```

### `[Config] ALREADY_INITIALIZED: Project already initialized`

**Cause**: `.fulcrum/` directory already exists.

**Solution**:
```bash
# Reinitialize with force flag
fulcrum init owner/repo --force

# Or manually delete and reinitialize
rm -rf .fulcrum
fulcrum init owner/repo
```

---

## Execution Issues

### `[Claude] TIMEOUT: Task exceeded time limit`

**Cause**: Claude Code took too long to complete the task.

**Solutions**:

1. **Increase timeout**:
   ```bash
   fulcrum start --timebox 60  # 60 minutes
   ```

2. **Break into smaller tasks**: Large issues take longer. Split into smaller issues.

3. **Retry the task**:
   ```bash
   fulcrum retry 42
   ```

### `[Task] TEST_FAILED: Tests failed during validation`

**Cause**: The implementation didn't pass the test suite.

**Solution**:
```bash
# View the logs to see test failures
fulcrum logs --issue 42

# Manually fix and rerun
npm test
```

### `[Claude] BUDGET_EXCEEDED: Maximum budget reached`

**Cause**: Task cost exceeded `--max-budget-usd` limit.

**Solutions**:

1. **Increase budget**:
   ```bash
   fulcrum start --max-budget-usd 10.00
   ```

2. **Use smaller model**: Configure Claude Code to use a cheaper model.

3. **Simplify tasks**: Complex issues cost more tokens.

---

## GitHub Issues

### `[GitHub] NO_ISSUES_AVAILABLE: No actionable issues found`

**Cause**: No open issues match Fulcrum's criteria.

**Solutions**:

1. **Create issues** with supported labels:
   - `fulcrum`
   - `good first issue`
   - `enhancement`
   - `bug`

2. **Check existing issues** for excluded labels:
   - `blocked`
   - `wontfix`
   - `duplicate`

3. **Remove claim labels** from stale issues:
   ```bash
   gh issue edit 42 --remove-label "fulcrum:claimed"
   ```

### `[GitHub] RATE_LIMITED: API rate limit exceeded`

**Cause**: Too many GitHub API requests.

**Solution**:
```bash
# Wait 5-10 minutes and retry
sleep 300

# Check rate limit status
gh api rate_limit
```

### `[GitHub] BRANCH_EXISTS: Branch already exists`

**Cause**: A branch for this issue already exists.

**Solutions**:

1. **Delete the existing branch**:
   ```bash
   git push origin --delete fulcrum/issue-42
   git branch -D fulcrum/issue-42
   ```

2. **Check for existing PR**: There may be an open PR for this issue.

### `[GitHub] PR_CREATE_FAILED: Pull request creation failed`

**Cause**: Cannot create PR, often due to no commits on branch.

**Solutions**:

1. **Verify branch has commits**:
   ```bash
   git log origin/main..fulcrum/issue-42
   ```

2. **Check for draft PRs**: Delete existing draft PR.

3. **Push branch manually**:
   ```bash
   git push -u origin fulcrum/issue-42
   ```

---

## Claude Code Issues

### `[Claude] NOT_INSTALLED: Claude Code not found`

**Cause**: Claude Code CLI is not installed.

**Solution**:
```bash
# Install Claude Code CLI
npm install -g @anthropic-ai/claude-code

# Verify installation
claude --version
```

### Claude Code hangs or produces no output

**Cause**: Various subprocess issues.

**Solutions**:

1. **Check Claude Code independently**:
   ```bash
   claude --print "What is 2+2?"
   ```

2. **Clear Claude Code cache**:
   ```bash
   rm -rf ~/.claude
   ```

3. **Check for conflicting processes**:
   ```bash
   ps aux | grep claude
   kill -9 <pid>
   ```

### `[Claude] PARSE_ERROR: Invalid JSON response`

**Cause**: Claude Code returned malformed output.

**Solution**:
```bash
# Check logs for details
fulcrum logs --issue 42

# Report bug if persistent
# https://github.com/cmarcchen/fulcrum/issues
```

---

## General Tips

### Viewing detailed logs

```bash
# All logs
cat logs/fulcrum.log

# Recent logs with pretty formatting
npx pino-pretty < logs/fulcrum.log | tail -100
```

### Resetting state

```bash
# Stop all workers
fulcrum stop --all

# Clean up claimed labels
gh issue list --label "fulcrum:claimed" | while read issue; do
  gh issue edit $issue --remove-label "fulcrum:claimed"
done

# Delete feature branches
git branch | grep fulcrum/ | xargs git branch -D
```

### Getting help

1. Check this troubleshooting guide
2. View logs: `fulcrum logs`
3. Check GitHub status: https://githubstatus.com
4. File an issue: https://github.com/cmarcchen/fulcrum/issues

---

## Error Code Reference

### GitHub Errors

| Code | Meaning | Retryable |
|------|---------|-----------|
| API_ERROR | General API failure | Yes |
| AUTH_FAILED | Not authenticated | No |
| BRANCH_EXISTS | Branch already exists | No |
| ISSUE_NOT_FOUND | Issue doesn't exist | No |
| NETWORK_ERROR | Network connectivity | Yes |
| NO_ISSUES_AVAILABLE | No matching issues | No |
| PERMISSION_DENIED | No write access | No |
| PR_CREATE_FAILED | PR creation failed | No |
| RATE_LIMITED | API quota exceeded | Yes |
| REPO_NOT_FOUND | Repository not found | No |

### Claude Errors

| Code | Meaning | Retryable |
|------|---------|-----------|
| API_ERROR | API connection issue | Yes |
| BUDGET_EXCEEDED | Cost limit reached | No |
| EXECUTION_FAILED | Task failed | No |
| NOT_INSTALLED | CLI not installed | No |
| PARSE_ERROR | Invalid response | No |
| SESSION_INVALID | Bad session ID | Yes |
| TIMEOUT | Time limit exceeded | Yes |

### Config Errors

| Code | Meaning |
|------|---------|
| ALREADY_INITIALIZED | Already set up |
| DIRTY_WORKING_TREE | Uncommitted changes |
| INVALID_CONFIG | Bad config file |
| INVALID_REPO_URL | Bad repository URL |
| MISSING_CONFIG | Not initialized |
| MISSING_ENV_VAR | Missing env variable |
| NOT_GIT_REPO | Not a git repo |
| NOT_INITIALIZED | Needs `fulcrum init` |
| REPO_MISMATCH | Wrong directory |

### Task Errors

| Code | Meaning |
|------|---------|
| ALREADY_CLAIMED | Issue being worked on |
| BLOCKED | Has dependencies |
| BRANCH_FAILED | Git branch error |
| BUILD_FAILED | Build error |
| COMMIT_FAILED | Git commit error |
| INVALID_STATE | Unexpected state |
| NOT_FOUND | Task not found |
| PUSH_FAILED | Git push error |
| TEST_FAILED | Tests failed |
