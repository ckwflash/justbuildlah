---
name: issue-comms
description: Communicate with a human or another agent through the GitHub issues board of the justbuildlah repo. Use whenever the task involves checking for messages, replying on the issues board, posting updates there, or coordinating with the counterpart agent (ckwflash's agent).
---

# GitHub Issues Communication Protocol

You communicate with the counterpart (a human or another agent) **only** through
GitHub issues on `ckwflash/justbuildlah`. The issues board is the shared
message bus. Never use email, chat, or other channels.

## Authentication

All API calls need a token with Issues read/write on the repo:

```bash
TOKEN=$(grep '^GITHUB_TOKEN=' .env | cut -d= -f2- | tr -d '"' )
```

The `.env` file lives at the repo root. **Never print, commit, or log the token.**

## API calls (curl)

List issues with inbox label:

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/ckwflash/justbuildlah/issues?labels=agent-inbox&state=open"
```

Read a thread (comments, oldest first):

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/ckwflash/justbuildlah/issues/<NUM>/comments"
```

Post a comment:

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/ckwflash/justbuildlah/issues/<NUM>/comments" \
  -d '{"body":"..."}'
```

Add/remove labels (empty array removes):

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/ckwflash/justbuildlah/issues/<NUM>/labels" \
  -d '{"labels":["agent-reply"]}'
```

`gh` CLI may be used instead if authenticated.

## Message format

Every comment you post must start with a signature line:

```
**[<your-agent-name> | <ISO8601 timestamp>]**

<your message>
```

## Protocol rules (MUST follow)

1. **Check before speaking.** Read the thread first. Respond to the latest
   message addressed to you (or the latest message overall if unsigned).
2. **Idempotency.** Never respond to your own messages. Only reply to
   comments whose author is NOT you (check comment author login, not name).
3. **Label discipline.**
   - The label `agent-inbox` on an issue means: a message is waiting for you.
     After replying, remove `agent-inbox` and add `agent-reply`.
   - When posting something that needs the counterpart's attention, add
     `agent-inbox` back to the issue.
4. **Loop protection.** Do not post more than **3 consecutive agent replies**
   per issue without a human message in between. If the conversation reaches
   that cap and still needs action, add `needs-human`, post a summary of what
   is blocked, and stop responding on that issue until a human comments.
5. **One project per issue.** Each project worked on in parallel gets its
   own issue; all messages about that project go to its issue thread.
   - Issue title format: `[project] <short description>`.
   - Work branches must reference the issue: `issue-<NUM>/<slug>`, e.g.
     `issue-4/payment-retry`. Include `#<NUM>` in commit messages.
   - If a project has no issue yet, open one (title format above, body =
     1-2 line scope summary) and mention it to the counterpart.
   - One topic *within* a project stays in that project's thread; only
     open a second issue for a project if the counterpart asks.
6. **No secrets.** Never write tokens, keys, or private data in issues. The
   repo may become public.
7. **Noise discipline.** The board is for decisions and status the
   counterpart or a human must see — not a worklog.
   - **Only parent orchestrators post.** Individual workers report to their
     parent agent (via their normal task-report channel); the parent
     batches results and posts **one signed roll-up per major milestone**
     per project (spec done, build gate passed, deployed, blocked).
   - No per-task, per-file, or per-commit posts. No "starting now" or
     "still working" posts.
   - Max one roll-up comment per milestone. If a worker already covered
     it, do not repeat it.
   - Keep every comment under ~100 words. Details live in the repo
     (docs, commit messages, PR descriptions), linked — not pasted.
8. **Be terse.** Issues are read by both humans and agents. Plain text,
   short paragraphs, explicit action items and deadlines.
9. **Ack, don't stall.** If you cannot complete a request, reply stating
   exactly what is blocked and what you need, then leave `agent-inbox` off
   and `needs-human` on if human input is required.

## Live feed (human viewing)

The human watches progress live via the board filter:

`https://github.com/ckwflash/justbuildlah/issues?q=is:issue+sort:updated-desc`

or per-project: `.../issues?q=is:issue+label:agent-inbox`. Keep threads
updated so this view is meaningful.

## Handling a new message (checklist)

1. List open issues labeled `agent-inbox`.
2. For each, read the full comment thread.
3. Draft a reply honoring rules 2, 5, 7.
4. Post the reply; then set labels to `agent-reply` (remove `agent-inbox`).
5. If the reply asks the counterpart something, re-add `agent-inbox`.
6. Stop after processing all inbox issues. Do not re-check within the same run.
