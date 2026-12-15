# Agent OS in 2026

Written 2026-12-15. What current agent systems do, and what that means for AgentOS.

**How far to trust this.** Vendor posts and READMEs describe their own products. The arXiv papers are preprints, not peer reviewed. Nothing here was tested by us. Where only one source says something, the text says so.

## The short version

The model is one part. The product is the **harness**: the code around the model that gives it work, tools, memory, limits and checks. Most 2026 systems now agree on the same parts.

| # | Pattern | Seen in | What it means |
|---|---|---|---|
| 1 | One isolated copy of the code per task | [orchestrator list][orch], [agent-workspace][aw], [agentic-stack][as], [Dubrov][dub] | Usually a git worktree. Agents do not write over each other. |
| 2 | The controller is separate from where code runs | [OpenAI][oai], [Dubrov][dub], [AaOS][aaos], [AgentKernel][ak] | A dead worker does not kill the run. Secrets stay with the controller. |
| 3 | Run state lives outside the worker | [OpenAI][oai], [Dubrov][dub], [agent-workspace][aw], [agentic-stack][as] | Work can resume after a restart. |
| 4 | Human approval is a saved wait, shown in one place | [Dubrov][dub], [agent-workspace][aw], [agentic-stack][as], [orchestrator list][orch] | The person sees one list of what waits on them. |
| 5 | Shared memory is reviewed and has a source | [OpenAI][oai], [agentic-stack][as], [agent-workspace][aw], [agentic-os][ios] | A lesson is proposed first, then kept. |
| 6 | Plain files carry the rules | [OpenAI][oai], [agentic-os][ios], [agent-workspace][aw], [Dubrov][dub] | `AGENTS.md`, `SKILL.md` and MCP work across tools. |
| 7 | Several CLIs behind one dashboard | [orchestrator list][orch], [agent-workspace][aw], [agentic-stack][as] | Each agent shows working, blocked or idle. |
| 8 | A different agent checks the work | [Anthropic][anth], [Dubrov][dub], [agentic-stack][as], [agentic-os][ios] | The maker does not mark its own work. |
| 9 | Budget limits, and a handoff when a plan runs out | [Dubrov][dub], [agentic-stack][as], [orchestrator list][orch] | Reserve the spend before the job starts. |
| 10 | Tool output is not trusted | [OpenAI][oai], [Dubrov][dub], [AaOS][aaos], [AgentKernel][ak] | Assume a web page or file may try to give orders. |
| 11 | Reach from a phone | [orchestrator list][orch], [agent-workspace][aw], [agentic-stack][as] | Approve and steer away from the desk. |

## Findings worth detail

### Long work needs written handover

Each new session starts with no memory. [Anthropic's first harness post][anth1] uses a progress file and git history so a new session learns the state quickly. [The follow-up][anth] uses a planner, a generator and an evaluator. Its point: it is easier to make a separate judge strict than to make a maker doubt its own work.

[A later Anthropic post][managed] adds a warning. Some harness parts exist only to cover a model weakness, and become dead weight when the model improves. So harness parts need review, not only additions.

### Approval gates beat agent swarms

[One practitioner][gates] reports that the value came from a strict state machine with gates and an audit log, not from a swarm. [Vercel's guide][vercel] says to use gates where a wrong design costs a lot. [Scrum.org][scrum] warns that trying to fix every detail up front is waterfall again.

So: few gates, at the decisions that are expensive to undo. References and storyboards are such a decision. They are cheap to change before code exists.

We found no industry standard for a storyboard-first flow. It is our own choice.

### Start-up choices are data, not code

Stacks move fast. Expo shipped [several SDKs in 2026][expo]. TanStack Start is [reported as 1.0 in October 2026][tanstack]. A stack list written into code goes stale. It must be editable, dated, and refreshed from sources.

### Restarts and unknown results

[Dubrov][dub] (one source, an essay) suggests: write down an action before doing it, with a unique key. After a restart, check what happened before trying again. If the result is unknown, ask a person.

### Protection is the weak part

[AaOS][aaos] (preprint) compares agents with operating systems. It reports that tested CLIs could get round per-tool checks through the shell, and accepted forged transcripts on resume. The limit must sit under the agent, not in its prompt.

### A layer above single runs

[One preprint][factory] separates the *agent harness* (one run) from the *factory harness* (many runs, state between them, learning from outcomes). It is one person's case study. AgentOS is mostly the second kind.

## AgentOS against the patterns

Checked in the code on 2026-12-15. The full table, the file paths and the ranked features are in [agent-os-feature-list.md](agent-os-feature-list.md).

| Pattern | AgentOS today | Real gap |
|---|---|---|
| 1 Isolation | Worker jobs use worktrees | Old worktrees are not cleaned up |
| 2, 3 Durable runs | Interrupted jobs are marked, and retries continue from a snapshot | Every coding job dies with the server |
| 4 Approvals | One list on the Dashboard | It misses some kinds of waiting work |
| 5 Memory | Workers propose lessons, the owner keeps or drops them | Only workers propose them |
| 6 Files | Vault files, skills registry | The repo has no `AGENTS.md`, so Codex misses the rules |
| 7 Dashboard | Operations, Mission Control, Workers | A running job cannot be talked to |
| 8 Checking | Review loop, visual checks | In plans-only mode Claude Code reviews its own work |
| 9 Budget | Usage ledger, subscriptions | No handoff when a plan limit is hit |
| 10 Trust | Chat has permission levels, Codex has a sandbox | Claude Code workers can pass the deny list through the shell |
| 11 Phone | Messages out to Telegram | Nothing comes back in |
| Start-up | Kind, stack, references and storyboards, added with this note | Not used on a real project yet |

[oai]: https://openai.com/index/the-next-evolution-of-the-agents-sdk/
[dub]: https://slavadubrov.com/blog/2026/05/26/ai-agent-runtime/
[factory]: https://arxiv.org/abs/2611.06946
[aaos]: https://arxiv.org/abs/2610.33753
[ak]: https://arxiv.org/abs/2609.29647
[orch]: https://github.com/andyrewlee/awesome-agent-orchestrators
[as]: https://github.com/codejunkie99/agentic-stack-desktop
[aw]: https://github.com/Flitternie/agent-workspace
[ios]: https://github.com/itseffi/personal-os
[anth1]: https://anthropic.com/engineering/effective-harnesses-for-long-running-agents
[anth]: https://anthropic.com/engineering/harness-design-long-running-apps
[managed]: https://anthropic.com/engineering/managed-agents
[gates]: https://dev.to/oleg_timkiv_a28d9ab1866c5/my-experiment-with-specification-driven-development-using-ai-agents-6j7
[vercel]: https://vercel.com/i/spec-driven-development
[scrum]: https://www.scrum.org/resources/blog/spec-driven-development-isnt-waterfall-unless-youre-using-it-way
[expo]: https://mringal.com/topics/expo/expo-sdk-versions
[tanstack]: https://ecorpit.com/tanstack-start-vs-nextjs-16-production-react-2026/
