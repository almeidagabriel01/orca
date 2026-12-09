# 9router: what a started agent inherits

`worker-start` from a chat or terminal that runs on the 9router starts the worker on the 9router too
(`worker-start-account.ts`). The router picks the account and applies the model and effort ceilings.
Orca picks nothing. Any other starter changes nothing.

| Starter on 9router asks for  | Worker                                                                   |
| ---------------------------- | ------------------------------------------------------------------------ |
| Claude, as a chat            | chat with account `9router`                                              |
| Claude, as a terminal        | agent `nine-router`                                                      |
| Codex                        | agent `nine-router-codex` (a terminal; Codex chats have no router route) |
| Antigravity or another agent | unchanged                                                                |

`--account <id|system|9router>` on the request wins. The starter's account is read at each start, so
removing the 9router changes only new workers. A reused chat worker keeps its own account.

Not covered: `--on` (paired server); `orca terminal create` and chats opened outside `worker-start`;
automations outside a persistent agent's account; a closed terminal worker reopened by a follow-up
resumes as plain `claude`/`codex`; `nine-router` terminals do not get the `claude` default launch
arguments (permission bypass).

The router tells agents apart with no help from Orca: Claude Code sends its own
`x-claude-code-session-id`, Codex its own `session-id`.
