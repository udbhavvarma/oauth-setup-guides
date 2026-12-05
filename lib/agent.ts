import { grade } from "./grade.ts";
import type { Blocker, Claim, Evidence, Facts, Guide, Probe, ProgressEvent, Scope, Source, Step } from "./types";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
// Research and extraction use different models so each draws on its own per-model rate limit.
const RESEARCH_MODEL = process.env.GROQ_RESEARCH_MODEL || "openai/gpt-oss-20b";
const EXTRACT_MODEL = process.env.GROQ_EXTRACT_MODEL || "openai/gpt-oss-120b";

type Emit = (e: ProgressEvent) => void;

// Groq rate limits are per model, per minute. On 429, wait for the time Groq asks for and retry.
async function groq(body: object, emit: Emit, timeoutMs = 90_000): Promise<Record<string, unknown>> {
  const attempts = Number(process.env.GROQ_MAX_RETRIES || 8);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    if (res.status !== 429) throw new Error(`Groq call failed (${res.status}): ${text.slice(0, 200)}`);
    // A single request larger than the per-minute budget can never succeed by waiting.
    if (/request too large|Requested \d+/i.test(text) && /Limit (\d+)/.test(text)) {
      const req = Number(text.match(/Requested (\d+)/)?.[1] ?? 0), lim = Number(text.match(/Limit (\d+)/)?.[1] ?? 0);
      if (req > lim) throw new Error(`Request needs ${req} tokens but the Groq plan allows ${lim}/min. Upgrade the Groq tier or shorten inputs.`);
    }
    const m = text.match(/try again in ([\d.]+)(ms|s)/i);
    const waitMs = Math.min(65_000, m ? Math.ceil(parseFloat(m[1]) * (m[2] === "ms" ? 1 : 1000)) + 500 : 15_000 * (attempt + 1));
    emit({ type: "stage", stage: "wait", message: `Rate-limited by Groq; retrying in ${Math.ceil(waitMs / 1000)}s…` });
    await new Promise((r) => setTimeout(r, waitMs));
  }
  throw new Error(`Groq rate limit: gave up after ${attempts} attempts`);
}

function key() {
  const k = process.env.GROQ_API_KEY;
  if (!k) throw new Error("GROQ_API_KEY is not set");
  return k;
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\..*$/, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "app";
}

// ---------- Stage 1: research with Groq browser search ----------

interface Brief { answer: string; sources: { title: string; url: string }[] }

async function research(system: string, user: string, emit: Emit): Promise<Brief> {
  const data = await groq({
    model: RESEARCH_MODEL,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    tools: [{ type: "browser_search" }],
    tool_choice: "required",
    reasoning_effort: "low", // Groq recommends low for browser search
    max_completion_tokens: 1800,
  }, emit);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const msg = (data as any).choices?.[0]?.message ?? {};
  const sources: Brief["sources"] = [];
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(collect);
    if (!v || typeof v !== "object") return;
    const r = v as Record<string, unknown>;
    const url = typeof r.url === "string" ? r.url : typeof r.link === "string" ? r.link : "";
    if (/^https?:\/\//i.test(url)) sources.push({ title: typeof r.title === "string" ? r.title : new URL(url).hostname, url });
    Object.values(r).forEach(collect);
  };
  (msg.executed_tools ?? []).forEach((t: { search_results?: unknown }) => collect(t.search_results));
  const answer: string = (msg.content ?? "").trim();
  for (const m of answer.matchAll(/\[([^\]]+)]\((https?:\/\/[^)\s]+)\)/g)) sources.push({ title: m[1], url: m[2] });
  for (const m of answer.matchAll(/(?<!\()https?:\/\/[^\s)>\]]+/g)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    try { sources.push({ title: new URL(url).hostname, url }); } catch { /* skip */ }
  }
  return { answer, sources };
}

const RESEARCH_RULES =
  "You are researching for a developer who must create an OAuth app with a provider so their AI agent's users can connect accounts. " +
  "Prefer the provider's official developer documentation and policy pages; use community sources (forums, blogs, Stack Overflow, Reddit) only for real-world timelines and rejection reasons, and label them as community. " +
  "Cite every fact with a Markdown link to the exact page. Never invent URLs, timelines or requirements. If something is not stated anywhere, say 'not found'. Be concise and factual; no marketing language.";

function setupPrompt(app: string) {
  return `App: ${app}\n\nFind:\n1. The official developer portal/console URL where an OAuth app (or OAuth client / public integration) is created, and whether creation is self-serve.\n2. The exact setup steps: fields required (app name, redirect URI, logo, privacy policy, terms URL, homepage, support email), and any account or plan prerequisites.\n3. The OAuth scopes typically needed by an AI agent acting on a user's behalf in this app (read and write), with the scope names.\n4. The official OAuth documentation URL.`;
}

function reviewPrompt(app: string) {
  return `App: ${app}\n\nFind:\n1. Whether an OAuth app must be reviewed, verified or approved before users outside the developer's own account/organization can connect, and what triggers that review (specific scopes, user count, public distribution, marketplace listing).\n2. What reviewers check, and documented requirements (business/domain verification, privacy policy, demo video, security assessment such as CASA, partner program application).\n3. Typical approval timelines: official SLAs if stated; otherwise community reports with dates.\n4. Common reasons apps get rejected or stuck, and how to recover.\n5. Whether Composio (composio.dev) offers a managed OAuth app / managed auth for this app, per Composio's own docs.`;
}

// ---------- Stage 2: structured extraction ----------

const EXTRACT_SCHEMA = `Return ONLY a JSON object with exactly these keys:
{
 "app": string, "website": string|null,
 "officialDomains": string[],               // provider-owned domains, e.g. ["slack.com","api.slack.com"]
 "facts": {"selfServe": bool|null, "reviewForProduction": bool|null, "partnerProgram": bool|null, "securityAssessment": bool|null, "businessVerification": bool|null, "listingRequired": bool|null, "typicalWaitDays": [min,max]|null},
 "handsOnMinutes": [min,max]|null,          // developer's active effort, excluding waiting
 "approvalWait": string,                    // e.g. "None", "1–3 business days (community reports)", "Unknown"
 "topBlocker": string,                      // the single thing most likely to stop or delay launch
 "summary": string,                         // 2 sentences, plain language
 "composioManaged": "yes"|"no"|"unknown",
 "prerequisites": [{"text": string, "evidence": E, "sources": number[]}],
 "steps": [{"title": string, "text": string, "actor": "agent"|"you", "link": string|null, "evidence": E, "sources": number[]}],
 "scopes": [{"name": string, "purpose": string, "triggersReview": bool|null, "evidence": E, "sources": number[]}],
 "review": {"summary": {"text": string, "evidence": E, "sources": number[]}, "checks": [{"text": string, "evidence": E, "sources": number[]}]},
 "blockers": [{"problem": string, "fix": string, "evidence": E, "sources": number[]}],
 "agentCanDo": string[],                    // what an AI agent can do for the developer (research, prefill, draft policy text, check URLs)
 "youMustDo": string[],                     // what only the developer can do (create accounts, accept terms, submit for review, pay)
 "unverified": string[]                     // open questions the research could not answer
}
E is one of "sourced" (stated on an official provider page), "reported" (community sources only), "unknown" (no source).
"sources" are indices into the numbered SOURCES list. Use only indices that support the claim. Never use "tested".
Facts rules:
- "reviewForProduction" = true only if users outside the developer's own account/org CANNOT connect until the provider reviews/approves/verifies the app (for the scopes an agent needs). If the app works for any user immediately and review applies only to an OPTIONAL marketplace/directory listing, it is false.
- "listingRequired" = true only if listing in a marketplace/directory is mandatory to let outside users connect. Optional listings → false.
- "partnerProgram" / "securityAssessment" = false when the research states access is self-serve and no such requirement is mentioned for standard scopes; null only if genuinely unclear.
- Facts MUST agree with "summary" and "approvalWait": if the summary says no review is needed, reviewForProduction must be false.
Use null only for facts the research truly does not establish. Do not guess beyond the research.
Steps: 4–9 concrete steps in order. Mark "agent" only for steps an AI agent can do without the developer's credentials.`;

// Search results arrive as long web snippets; keep the model's own answer and cap its size
// so research + extraction fit within a per-minute token budget.
function trimBrief(s: string, max = 3200) {
  // Groq puts raw web snippets first and the model's answer last, so keep the end.
  return s.length <= max ? s : "[…earlier snippets omitted]\n" + s.slice(-max);
}

async function extract(app: string, briefs: Brief[], sources: { title: string; url: string }[], emit: Emit) {
  const sourceList = sources.map((s, i) => `[${i}] ${s.title.slice(0, 80)} — ${s.url}`).join("\n");
  const data = await groq({
    model: EXTRACT_MODEL,
    messages: [
      { role: "system", content: "You turn research notes into a structured OAuth setup guide. Only use what the notes and sources support. " + EXTRACT_SCHEMA },
      { role: "user", content: `APP: ${app}\n\nSETUP RESEARCH:\n${trimBrief(briefs[0].answer)}\n\nREVIEW RESEARCH:\n${trimBrief(briefs[1].answer)}\n\nSOURCES:\n${sourceList}` },
    ],
    response_format: { type: "json_object" },
    reasoning_effort: "low",
    max_completion_tokens: 3800,
  }, emit, 120_000);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return JSON.parse((data as any).choices?.[0]?.message?.content ?? "{}");
}

// ---------- Stage 3: evidence rules (enforced in code, not trusted from the model) ----------

function isOfficial(url: string, domains: string[]) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return domains.some((d) => host === d || host.endsWith("." + d));
  } catch { return false; }
}

function enforce<T extends { evidence: Evidence; sources: number[] }>(c: T, src: Source[]): T {
  const idx = (Array.isArray(c.sources) ? c.sources : []).filter((i) => Number.isInteger(i) && i >= 0 && i < src.length);
  let evidence: Evidence = c.evidence === "tested" ? "sourced" : c.evidence; // agent can never claim "tested"
  if (idx.length === 0) evidence = "unknown";
  else if (evidence === "sourced" && !idx.some((i) => src[i].official)) evidence = "reported";
  else if (evidence === "unknown") evidence = idx.some((i) => src[i].official) ? "sourced" : "reported";
  return { ...c, sources: idx, evidence };
}

// ---------- Stage 4: read-only probes ----------

async function probe(label: string, url: string): Promise<Probe> {
  const checkedAt = new Date().toISOString();
  try {
    const r = await fetch(url, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0 (oauth-setup-guides link check)" } });
    return { label, url, status: r.status, ok: r.status < 400 || r.status === 401 || r.status === 403, checkedAt };
  } catch {
    return { label, url, status: 0, ok: false, checkedAt };
  }
}

// ---------- Pipeline ----------

export async function generateGuide(input: string, emit: Emit = () => {}): Promise<Guide> {
  const app = input.trim().slice(0, 120);
  emit({ type: "stage", stage: "research", message: `Researching ${app}: developer console, setup steps and scopes…` });
  emit({ type: "stage", stage: "research", message: "…and review, verification and approval timelines." });
  // One combined research call by default: it fits Groq's free tier (8K tokens/min) without waiting.
  // Set GROQ_DEEP_RESEARCH=1 on a paid tier for two separate, deeper research passes.
  let setup: Brief, review: Brief;
  if (process.env.GROQ_DEEP_RESEARCH === "1") {
    setup = await research(RESEARCH_RULES, setupPrompt(app), emit);
    review = await research(RESEARCH_RULES, reviewPrompt(app), emit);
  } else {
    const combined = `${setupPrompt(app)}\n\nAlso find:\n${reviewPrompt(app).split("Find:\n")[1]}\n\nAnswer in two sections: SETUP and REVIEW. Keep the whole answer under 500 words.`;
    setup = await research(RESEARCH_RULES, combined, emit);
    review = { answer: "(covered in the REVIEW section above)", sources: [] };
  }

  const seen = new Set<string>();
  const rawSources = [...setup.sources, ...review.sources].filter((s) => {
    const k = s.url.replace(/[#?].*$/, "").replace(/\/$/, "");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 24);
  emit({ type: "stage", stage: "extract", message: `Read ${rawSources.length} sources. Structuring the guide…` });

  const x = await extract(app, [setup, review], rawSources, emit);
  const domains: string[] = [...(Array.isArray(x.officialDomains) ? x.officialDomains : [])]
    .map((d: string) => String(d).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""));
  if (x.website) { try { domains.push(new URL(x.website).hostname.replace(/^www\./, "")); } catch { /* skip */ } }
  if (/composio/i.test(app) === false) domains.push("composio.dev"); // Composio's own docs are authoritative for managed-auth claims

  const sources: Source[] = rawSources.map((s) => ({ ...s, official: isOfficial(s.url, domains) }));
  emit({ type: "stage", stage: "evidence", message: `Labelling evidence: ${sources.filter((s) => s.official).length} official, ${sources.filter((s) => !s.official).length} community sources.` });

  const steps: Step[] = (x.steps ?? []).map((s: Step & { text: string }) => enforce({ title: s.title, text: s.text, actor: s.actor === "agent" ? "agent" : "you", link: s.link || undefined, evidence: s.evidence, sources: s.sources }, sources));
  const claims = (arr: Claim[] = []) => arr.map((c) => enforce({ text: c.text, evidence: c.evidence, sources: c.sources }, sources));
  const scopes: Scope[] = (x.scopes ?? []).map((s: Scope) => enforce({ name: s.name, purpose: s.purpose, triggersReview: s.triggersReview ?? null, evidence: s.evidence, sources: s.sources }, sources));
  const blockers: Blocker[] = (x.blockers ?? []).map((b: Blocker) => enforce({ problem: b.problem, fix: b.fix, evidence: b.evidence, sources: b.sources }, sources));

  // Probe official step links + official sources (read-only GETs, no accounts, no credentials)
  const probeTargets = new Map<string, string>();
  for (const s of steps) if (s.link && isOfficial(s.link, domains)) probeTargets.set(s.link, `Step: ${s.title}`);
  for (const s of sources) if (s.official && probeTargets.size < 8) probeTargets.set(s.url, s.title);
  emit({ type: "stage", stage: "probe", message: `Checking ${Math.min(probeTargets.size, 8)} official links are live…` });
  const probes = await Promise.all([...probeTargets.entries()].slice(0, 8).map(([url, label]) => probe(label, url)));

  const facts: Facts = {
    selfServe: x.facts?.selfServe ?? null,
    reviewForProduction: x.facts?.reviewForProduction ?? null,
    partnerProgram: x.facts?.partnerProgram ?? null,
    securityAssessment: x.facts?.securityAssessment ?? null,
    businessVerification: x.facts?.businessVerification ?? null,
    listingRequired: x.facts?.listingRequired ?? null,
    typicalWaitDays: Array.isArray(x.facts?.typicalWaitDays) ? x.facts.typicalWaitDays : null,
  };
  const { tier, reason } = grade(facts);
  emit({ type: "stage", stage: "grade", message: `Graded: ${tier.replace("_", " ")} — ${reason}` });

  const reviewSummary = x.review?.summary ?? { text: "Not found", evidence: "unknown", sources: [] };
  return {
    slug: slugify(x.app || app),
    app: x.app || app,
    website: x.website ?? null,
    generatedAt: new Date().toISOString(),
    model: `${RESEARCH_MODEL} + browser_search`,
    verdict: {
      tier,
      tierReason: reason,
      handsOnMinutes: Array.isArray(x.handsOnMinutes) ? x.handsOnMinutes : null,
      approvalWait: x.approvalWait || "Unknown",
      topBlocker: x.topBlocker || "Unknown",
      summary: x.summary || "",
    },
    facts,
    composioManaged: ["yes", "no"].includes(x.composioManaged) ? x.composioManaged : "unknown",
    prerequisites: claims(x.prerequisites),
    steps,
    scopes,
    review: { summary: enforce(reviewSummary, sources), checks: claims(x.review?.checks) },
    blockers,
    agentCanDo: Array.isArray(x.agentCanDo) ? x.agentCanDo : [],
    youMustDo: Array.isArray(x.youMustDo) ? x.youMustDo : [],
    unverified: Array.isArray(x.unverified) ? x.unverified : [],
    sources,
    probes,
  };
}
