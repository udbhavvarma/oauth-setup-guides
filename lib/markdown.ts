import { TIER_LABEL, type Claim, type Guide } from "./types";

const badge = (e: string) => ({ tested: "✅ tested", sourced: "📄 sourced", reported: "💬 reported", unknown: "❓ unverified" }[e] ?? e);

export function toMarkdown(g: Guide): string {
  const cite = (c: { sources: number[] }) => c.sources.map((i) => `[${i + 1}]`).join("");
  const line = (c: Claim) => `- ${c.text} _(${badge(c.evidence)})_ ${cite(c)}`;
  const mins = g.verdict.handsOnMinutes ? `${g.verdict.handsOnMinutes[0]}–${g.verdict.handsOnMinutes[1]} min` : "unknown";
  return [
    `# OAuth app setup: ${g.app}`,
    ``,
    `**Readiness: ${TIER_LABEL[g.verdict.tier]}** — ${g.verdict.tierReason}`,
    ``,
    `- Hands-on effort: ${mins}`,
    `- Approval wait: ${g.verdict.approvalWait}`,
    `- Top blocker: ${g.verdict.topBlocker}`,
    `- Composio managed app available: ${g.composioManaged}`,
    ``,
    g.verdict.summary,
    ``,
    `## Before you start`,
    ...g.prerequisites.map(line),
    ``,
    `## Steps`,
    ...g.steps.map((s, i) => `${i + 1}. **${s.title}** (${s.actor === "agent" ? "agent can do" : "you"}) — ${s.text} _(${badge(s.evidence)})_ ${cite(s)}${s.link ? `\n   ${s.link}` : ""}`),
    ``,
    `## Scopes`,
    ...g.scopes.map((s) => `- \`${s.name}\` — ${s.purpose}${s.triggersReview ? " — **triggers review**" : ""} _(${badge(s.evidence)})_ ${cite(s)}`),
    ``,
    `## Review & approval`,
    line(g.review.summary),
    ...g.review.checks.map(line),
    ``,
    `## Common blockers`,
    ...g.blockers.map((b) => `- **${b.problem}** → ${b.fix} _(${badge(b.evidence)})_ ${cite(b)}`),
    ``,
    `## What we couldn't verify`,
    ...(g.unverified.length ? g.unverified.map((u) => `- ${u}`) : ["- Nothing flagged"]),
    ``,
    `## Sources`,
    ...g.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})${s.official ? " (official)" : " (community)"}`),
    ``,
    `_Generated ${g.generatedAt.slice(0, 10)} by an agent (${g.model}). Evidence labels are enforced in code: “sourced” requires an official provider page._`,
  ].join("\n");
}
