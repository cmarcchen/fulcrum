# Fulcrum

Local autonomous AI development fleet - orchestrates Claude Code workers to process GitHub issues automatically.

## What is Fulcrum?

Fulcrum is a CLI tool that autonomously processes GitHub issues by:

1. **Claiming** open issues from your repository
2. **Creating** feature branches
3. **Implementing** changes using Claude Code
4. **Running** tests to validate
5. **Creating** pull requests with results

Think of it as having a tireless junior developer that works through your backlog while you focus on other things.

## Quick Start

```bash
# Install
npm install -g fulcrum

# Navigate to your cloned repository
cd /path/to/your/repo

# Initialize
fulcrum init owner/repo

# Start processing issues
fulcrum start
```

## Prerequisites

- Node.js 18+
- Git
- [GitHub CLI](https://cli.github.com/) (`gh auth login`)
- [Claude Code CLI](https://www.npmjs.com/package/@anthropic-ai/claude-code)

## Commands

| Command | Description |
|---------|-------------|
| `fulcrum init <repo>` | Initialize project |
| `fulcrum start` | Start processing issues |
| `fulcrum status` | View worker status |
| `fulcrum logs` | View execution logs |
| `fulcrum retry <issue>` | Retry failed task |
| `fulcrum stop` | Stop workers |

## Options

```bash
fulcrum start --once           # Process one task then exit
fulcrum start --timebox 60     # 60 minute time limit per task
fulcrum start --max-budget-usd 5.00  # Cap spending at $5
fulcrum start --json           # JSON output for scripting
```

## Documentation

- [User Guide](docs/user-guide.md) - Complete usage instructions
- [Troubleshooting](docs/troubleshooting.md) - Common issues and solutions

## How It Works

```
                    ┌──────────────────┐
                    │  GitHub Issues   │
                    │  (your backlog)  │
                    └────────┬─────────┘
                             │
                    ┌────────▼─────────┐
                    │    Fulcrum CLI   │
                    │  (orchestrator)  │
                    └────────┬─────────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
    ┌─────────▼──────┐ ┌─────▼─────┐ ┌──────▼─────────┐
    │   Claim Issue  │ │  Branch   │ │  Claude Code   │
    │  (add label)   │ │ Creation  │ │  (implement)   │
    └────────────────┘ └───────────┘ └────────────────┘
                             │
                    ┌────────▼─────────┐
                    │   Pull Request   │
                    │   (for review)   │
                    └──────────────────┘
```

## Issue Requirements

For best results, issues should have:

- Clear, specific titles
- Detailed descriptions with requirements
- Acceptance criteria when possible
- Labels: `fulcrum`, `good first issue`, `enhancement`, or `bug`

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Error |
| 2 | Partial success |

## Contributing

Contributions welcome! Please read the [contributing guidelines](CONTRIBUTING.md) first.

## License

MIT
