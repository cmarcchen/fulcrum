# ADR 002: Claude Code Integration - CLI vs Agent SDK

## Status
**Accepted** - Continue with CLI integration, defer Agent SDK migration

## Context

During Epic 8 E2E testing, we discovered that Claude Code execution was a "black box" - when tasks timed out, we had no visibility into what happened. This led to Epic 9 (Claude Code Observability) and prompted research into alternative integration approaches.

### Current Architecture
Fulcrum uses the Claude Code CLI tool via subprocess spawning:
```typescript
const result = await runProcess('claude', {
  args: ['--print', '--output-format', 'json', prompt],
  timeoutMs,
})
```

### Alternatives Considered

1. **Continue with CLI** - Use `--output-format stream-json` for observability
2. **Migrate to Claude Agent SDK** - Use `@anthropic-ai/claude-code` package
3. **Use Anthropic API directly** - Build custom agent loop

## Research Findings

### Claude Code CLI with Stream JSON

**Discovery:** The CLI supports `--output-format stream-json` which provides real-time event streaming:

```bash
claude --output-format stream-json --verbose "implement feature"
```

Output format (newline-delimited JSON):
```json
{"type": "system", "subtype": "init", "cwd": "/path", "sessionId": "abc123"}
{"type": "assistant", "message": {"content": "I'll analyze..."}}
{"type": "tool_use", "name": "Read", "input": {"file_path": "/src/app.ts"}}
{"type": "tool_result", "tool_use_id": "xyz", "content": "file contents..."}
{"type": "result", "cost_usd": 0.0123, "duration_ms": 45000, ...}
```

**Capabilities:**
- Real-time tool invocation visibility
- Session ID tracking for resume (`--continue`)
- Cost/token usage in final result
- Error events surfaced immediately
- Works with existing subprocess architecture

### Claude Agent SDK (`@anthropic-ai/claude-code`)

**Status:** Beta, requires enterprise agreement for production use

**API Pattern:**
```typescript
import { ClaudeCode } from '@anthropic-ai/claude-code';

const agent = new ClaudeCode({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const stream = await agent.run({
  prompt: "implement feature",
  onMessage: (event) => {
    console.log(event.type, event.content);
  },
});
```

**Advantages:**
- Native TypeScript integration
- Structured event callbacks
- Potentially better error handling
- Direct access to conversation history

**Disadvantages:**
- Beta status - API may change
- Requires separate API key management
- Different auth model (API key vs `gh auth`)
- Enterprise agreement required for production
- Loss of CLI's built-in permission model

### Direct Anthropic API

**Not recommended** for this use case - would require reimplementing:
- Tool execution (file operations, shell commands)
- Permission handling
- Context management
- All CLI functionality we rely on

## Decision

**Continue with CLI integration using `--output-format stream-json`**

### Rationale

1. **Sufficient Observability**: Stream JSON provides all needed visibility (tool calls, progress, errors, cost)

2. **Stability**: CLI is production-ready, SDK is beta

3. **Architecture Fit**: Subprocess model works well with our worker pattern

4. **Permission Model**: CLI's built-in permission handling is valuable

5. **Auth Simplicity**: Uses existing `gh auth` token, no API key management

6. **Risk Mitigation**: No enterprise agreement dependency

### Implementation (Completed in Epic 9)

- **Story 9.1**: Implemented `runClaudeCodeStreaming()` with stream-json parsing
- **Story 9.2**: Created `ProgressDisplay` for real-time feedback
- **Story 9.3**: Added session tracking with `--session-id`
- **Story 9.4**: Implemented cost tracking from result events

## Future Considerations

### When to Revisit Agent SDK

1. SDK reaches stable/v1.0 release
2. Need for programmatic conversation history access
3. Need for custom tool implementations beyond CLI scope
4. Performance issues with subprocess overhead

### Monitoring

Track these metrics to validate decision:
- Subprocess spawn overhead (<100ms target)
- Stream parsing reliability (0 parse errors target)
- Session resume success rate
- Cost tracking accuracy

## Consequences

### Positive
- No migration risk - uses stable, documented CLI
- Observability goals achieved
- Session resume capability added
- Cost tracking implemented
- No additional dependencies

### Negative
- Subprocess overhead (minimal)
- Dependent on CLI release cadence for new features
- May miss SDK-only features

### Neutral
- Must maintain stream JSON parsing logic
- CLI updates may require parser updates

## References

- [Claude Code CLI Documentation](https://docs.anthropic.com/en/docs/build-with-claude/claude-code)
- [Stream JSON Format Specification](https://docs.anthropic.com/en/docs/build-with-claude/claude-code/cli-usage#output-formats)
- [Agent SDK GitHub](https://github.com/anthropics/claude-code) (when available)
- Epic 9: Claude Code Observability stories
