# OAuth App Setup Guides — for agent builders

**The question a developer actually has is "how long until my users can connect this app, and what will block me?"** Provider docs explain OAuth; almost none say whether getting an app approved takes an hour or six weeks. This tool answers that for any app, with the evidence behind every step.

- **Library** of curated guides (GitHub, Notion, Slack, Google, LinkedIn) spanning the difficulty range.
- **Live generation**: type any app name or website; an agent researches it and streams back a shareable guide in about 20 seconds.

**Live:** https://oauth-setup-guides-nine.vercel.app · **Source:** https://github.com/udbhavvarma/oauth-setup-guides

## Run it

```sh
npm install
echo "GROQ_API_KEY=..." > .env.local
npm run dev                 # http://localhost:4180
npm run generate -- "GitHub" "Notion" "Slack" "Google" "LinkedIn"   # rebuild the curated library
```

Runs on Groq's **free tier** (~20 s per live guide): one combined browser-search call plus one extraction call. Every Groq model has its own per-minute and per-day token budget, so the agent falls back along a model chain — research: `gpt-oss-20b → gpt-oss-120b → gpt-oss-safeguard-20b`; extraction: `gpt-oss-120b → qwen3.8-27b → …`. Per-minute limits are waited out; daily caps and oversized requests switch model immediately; if every model is exhausted it stops with a clear message instead of retrying forever. Override with `GROQ_RESEARCH_MODEL` / `GROQ_EXTRACT_MODEL` (comma-separated chains), or `GROQ_DEEP_RESEARCH=1` for two deeper research passes on a paid tier.

## What a guide contains

1. **Readiness verdict** — tier, hands-on minutes, approval wait, top blocker, and whether Composio already offers a managed app (in which case you may not need your own).
2. **Agent can do / You must do** — the handoff, explicit.
3. **Steps**, each tagged Agent or You, with an evidence label and citations.
4. **Scopes**, and which ones trigger review.
5. **Review & approval**, **If you get stuck**, **What we couldn't verify**.
6. **Link checks** and **Sources**. One-click Markdown export for pasting into a ticket.

## Key decisions

**1. Setup effort and approval wait are separate numbers.** Conflating them is what misleads developers today: GitHub and Google both take ~20 minutes of hands-on work, but one is live today and the other can wait weeks on verification.

**2. The model extracts facts; code assigns the tier.** The agent answers yes/no questions (self-serve? review for production? partner program? security assessment? business verification? listing required? typical wait?). `lib/grade.ts` turns those into a tier with a stated reason. Tiers are consistent across apps and the reasoning is inspectable, rather than a model's vibe.

| Tier | Rule |
| --- | --- |
| Instant | Self-serve, no review for production |
| Same day | Self-serve, but business verification or listing details needed |
| Days | Provider review before real users can connect |
| Weeks+ | Partner program, security assessment, or review typically ≥ 2 weeks |
| Unclear | Not enough evidence — shown honestly instead of guessed |

**3. Evidence labels are enforced in code, not trusted from the model.**

| Label | Meaning | Enforced how |
| --- | --- | --- |
| Tested | A person did it | The agent can never assign it |
| Sourced | Stated on an official provider page | Downgraded to Reported unless at least one cited source is on a provider-owned domain |
| Reported | Community sources only | Default for timelines, which providers rarely publish |
| Unverified | No source | Any claim without a valid citation |

**4. Read-only probes, no account creation.** The agent checks that console and docs URLs are live, but never signs up, accepts terms or creates credentials. That's maximum evidence per hour, with no credentials anywhere near the submission. GitHub and Notion were hand-tested end to end, so those guides carry Tested badges where a person confirmed the step.

**5. Two-stage agent.** Groq's `browser_search` can't be combined with structured outputs, so stage 1 is one browser-search research call (setup, scopes, review, timelines, Composio managed auth) and stage 2 extracts a typed guide in JSON mode from that research plus a numbered source list. An extraction that is truncated or missing core fields is rejected and retried on the next model — an incomplete guide is never shown or cached.

## How the library was built — and verified

The five library guides (`data/guides/*.json`, written by `scripts/build_curated.py`) were researched by a separate, slower research agent (Claude) that read each provider's official docs in full, then reviewed by me. Live generation uses the fast in-app Groq agent. Same schema, same evidence rules — the difference is depth, and every guide says which agent produced it.

What the research changed versus my starting hypotheses:

| App | Hypothesis | Finding | Why |
| --- | --- | --- | --- |
| GitHub | Instant | **Instant** — but the real wait is per customer | Org OAuth-app restrictions are on by default; an org owner must approve each app |
| Notion | Same day | **Instant** | Notion's docs say Marketplace review is not required to start authorization |
| Slack | Days | **Days**, for a different reason than expected | Since 29 May 2025, unlisted commercial apps get 1 req/min and 15 messages on `conversations.history`, so a reading agent effectively needs Marketplace approval |
| Google | Weeks+ | **Weeks+** | Nearly all useful Gmail/Drive scopes are *restricted*; server-side access needs an annual CASA assessment |
| LinkedIn | Weeks+ | **Weeks+**, with a self-serve subset | Sign-in and member posting are open; pages, ads, Sales Navigator and Talent need vetted approval |

Evidence across the five guides: every step is either *Sourced* to an official page or explicitly marked *Reported*/*Unverified*. Each guide ends with what we couldn't verify — mostly approval timelines, which providers rarely publish.

**Hand tests (5 Dec 2026).** GitHub and Notion were set up end to end in a real account: create the OAuth app, run the authorization flow, receive `?code=` on a localhost redirect. Those steps carry *Tested* badges. What the tests found that the docs didn't say:

- **GitHub:** the callback field is now "Redirect URIs" with a new *wildcard matching* option; the consent screen warns users the app is "created less than a day ago" with "fewer than 10 users"; the redirect adds an `iss` parameter. Registration to working authorization took about 2 minutes.
- **Notion:** no company name, website or privacy policy is asked for at creation (third-party guides say otherwise); `http://localhost` redirects are accepted despite the "HTTPS" help text; new connections default to *every* capability, including users' emails; users can't continue without selecting at least one page; the consent screen says Notion "does not review third party connections". About 3 minutes end to end.

## Limitations

- Live-generated guides are cached on disk; on serverless hosts that cache is per-instance, so a shared link to a freshly generated guide may need regenerating. Production would use a database.
- Timelines are mostly community-reported and drift; guides show their generation date.
- Scope recommendations are generic to "an AI agent acting on a user's behalf", not tailored to a specific agent's actions yet.
- Research quality depends on what browser search surfaces; thin-documentation apps correctly land in *Unclear* with a longer "couldn't verify" list.
