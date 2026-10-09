---
name: second-opinion
description: Ask the Codex CLI for an independent read of a uloggd change, design or bug, in the background, and verify what it says before acting. The repository owner wants this as a habit ("2 agentes trabalham melhor que 1"). Use for non-trivial designs, risky diffs, stubborn bugs and audits.
argument-hint: "[what Codex should look at]"
---

# Second opinion from Codex

Check it exists first: `npm run agent:env` lists `codex yes/no`. In a cloud
sandbox it usually does not; then use `uloggd-reviewer` alone and say so.

## Ask

Read-only sandbox, stdin closed (without `< /dev/null` it waits for input and
prints nothing), in the background while you keep working:

```bash
codex exec --model gpt-5.5 --sandbox read-only -C "<repo path>" \
  "<the question, with file paths and what to look for>" < /dev/null > "$TEMP/codex.txt" 2>&1
```

Models change with the owner's ChatGPT account. On 2026-10-08 only `gpt-5.5`
was accepted. If a model is refused, probe with a one-word prompt
(`"Reply with ok"`) and try the next.

Good questions are narrow and checkable: "review `git diff HEAD~1` for
authorisation done in handlers instead of the database", "why could
`/pt-BR/search?q=five night` miss Five Nights at Freddy's; read
`src/integrations/qirvox` and `qirvox/core/src/rank.rs`".

## Use the answer

Codex has been confidently wrong before. Treat every claim as a lead:
open the file and line it names, reproduce or test it, and only then act.
Report to the user what Codex found that held up, and drop what did not.
