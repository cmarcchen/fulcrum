# Fulcrum User Guide

Fulcrum is a local autonomous AI development fleet that orchestrates Claude Code workers to process GitHub issues automatically.

## Table of Contents

1. [Quick Start](#quick-start)
2. [Prerequisites](#prerequisites)
3. [Installation](#installation)
4. [Configuration](#configuration)
5. [Commands](#commands)
6. [Workflow](#workflow)
7. [Best Practices](#best-practices)

---

## Quick Start

```bash
# 1. Install Fulcrum
npm install -g fulcrum

# 2. Clone your repository
git clone https://github.com/owner/repo
cd repo

# 3. Initialize Fulcrum
fulcrum init owner/repo

# 4. Start autonomous processing
fulcrum start
```

---

## Prerequisites

Before using Fulcrum, ensure you have:

### Required

- **Node.js 18+**: Run `node --version` to check
- **Git**: Run `git --version` to check
- **GitHub CLI (gh)**: Run `gh --version` to check
  - Install: https://cli.github.com/
  - Authenticate: `gh auth login`
- **Claude Code CLI**: Run `claude --version` to check
  - Install: `npm install -g @anthropic-ai/claude-code`

### Recommended

- **GitHub repository with open issues**: Fulcrum needs issues to process
- **Labels**: Create `fulcrum` or `good first issue` labels for issues you want processed

---

## Installation

### From npm (recommended)

```bash
npm install -g fulcrum
```

### From source

```bash
git clone https://github.com/cmarcchen/fulcrum
cd fulcrum
npm install
npm run build
npm link
```

### Verify installation

```bash
fulcrum --version
fulcrum --help
```

---

## Configuration

### Initialize a project

```bash
# Navigate to your cloned repository
cd /path/to/your/repo

# Initialize Fulcrum
fulcrum init owner/repo
# or
fulcrum init https://github.com/owner/repo
```

This creates a `.fulcrum/` directory with configuration files.

### Configuration file

The configuration is stored in `.fulcrum/config.json`:

```json
{
  "repository": {
    "owner": "cmarcchen",
    "repo": "my-project",
    "host": "github.com"
  }
}
```

### Environment variables

| Variable | Description | Required |
|----------|-------------|----------|
| `ANTHROPIC_API_KEY` | Claude API key | No (uses `claude` CLI auth) |
| `GITHUB_TOKEN` | GitHub token | No (uses `gh` CLI auth) |

---

## Commands

### `fulcrum init <repo>`

Initialize Fulcrum for a repository.

```bash
fulcrum init owner/repo
fulcrum init https://github.com/owner/repo
fulcrum init --force  # Reinitialize existing project
```

### `fulcrum start`

Start autonomous task processing.

```bash
# Process one task then stop
fulcrum start --once

# Set time limit per task (minutes)
fulcrum start --timebox 60

# Set maximum budget
fulcrum start --max-budget-usd 5.00

# JSON output for scripting
fulcrum start --json
```

**Options:**
- `--once`: Process only one task then exit
- `--timebox <minutes>`: Maximum time per task (default: 30)
- `--max-budget-usd <amount>`: Stop when budget exceeded
- `--json`: Output in JSON format

### `fulcrum status`

View current worker status and completed work.

```bash
fulcrum status
fulcrum status --json
```

### `fulcrum logs`

View task execution logs.

```bash
# View all logs
fulcrum logs

# View last N lines
fulcrum logs --tail 100

# View logs for specific issue
fulcrum logs --issue 42
```

### `fulcrum retry`

Retry a failed task.

```bash
fulcrum retry 42  # Retry issue #42
```

### `fulcrum stop`

Stop running tasks.

```bash
fulcrum stop        # Stop current task
fulcrum stop --all  # Stop all workers
```

---

## Workflow

### How Fulcrum processes issues

1. **CLAIM**: Finds an open issue and adds `fulcrum:claimed` label
2. **BRANCH**: Creates a feature branch (`fulcrum/issue-{number}`)
3. **EXECUTE**: Claude Code implements the changes
4. **TEST**: Runs the test suite
5. **CONFIDENCE**: Assesses likelihood of success (PASS/FAIL)
6. **PR**: Creates a pull request with results

### Issue requirements

For best results, issues should have:

- Clear title describing the task
- Detailed description with requirements
- Acceptance criteria (optional but helpful)
- Appropriate labels (`fulcrum`, `good first issue`, `enhancement`, `bug`)

### Supported labels

Issues with these labels will be picked up:
- `fulcrum`
- `good first issue`
- `enhancement`
- `bug`

Issues with these labels are excluded:
- `blocked`
- `wontfix`
- `duplicate`

---

## Best Practices

### Issue writing

1. **Be specific**: "Add login button to navbar" not "improve UX"
2. **Include context**: What files might need changes
3. **Define done**: What does success look like?
4. **Small scope**: Break large features into smaller issues

### Repository setup

1. **Good test coverage**: Helps Fulcrum validate changes
2. **CI/CD pipeline**: Catches issues before merge
3. **Clear codebase structure**: Helps Claude navigate
4. **Documentation**: Inline comments help Claude understand intent

### Monitoring

1. **Check status regularly**: `fulcrum status`
2. **Review PRs promptly**: Don't let PRs pile up
3. **Monitor costs**: Use `--max-budget-usd` to cap spending

---

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Error occurred |
| 2 | Partial success (some tasks failed) |

---

## Troubleshooting

See [troubleshooting.md](./troubleshooting.md) for common issues and solutions.
