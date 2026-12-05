import { grade } from "./grade.ts";
import type { Blocker, Claim, Evidence, Facts, Guide, Probe, ProgressEvent, Scope, Source, Step } from "./types";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
// Each Groq model has its own per-minute and per-day token budget. Research and extraction start
// on different models, and fall back to the next model in the chain when one runs out.
const list = (v: string | undefined, d: string[]) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : d);
// Only these support Groq's built-in browser_search tool.
const RESEARCH_MODELS = list(process.env.GROQ_RESEARCH_MODEL, ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "openai/gpt-oss-safeguard-20b"]);
const EXTRACT_MODELS = list(process.env.GROQ_EXTRACT_MODEL, ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b", "openai/gpt-oss-safeguard-20b"]);
let lastModelUsed = RESEARCH_MODELS[0];

type Emit = (e: ProgressEvent) => void;

// Groq says "try again in 5m4.56s", "12.3s" or "577ms".
function parseWait(text: string): number | null {
  const m = text.match(/try again in ([\d.hms]+)/i);
  if (!m || !m[1]) return null;
  let ms = 0;
  for (const [, n, u] of m[1].matchAll(/([\d.]+)(h|ms|m|s)/g)) ms += parseFloat(n) * ({ h: 3_600_000, m: 60_000, s: 1000, ms: 1 } as Record<string, number>)[u];
  return Math.ceil(ms);
}

async function groq(models: string[], body: object, emit: Emit, timeoutMs = 90_000): Promise<Record<string, unknown>> {
  let soonest = Infinity;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, model }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) { lastModelUsed = model; return res.json(); }
      const text = await res.text();
      if (process.env.GROQ_DEBUG) console.error(`${res.status} ${model}:`, text.slice(0, 300));
      // 413 = request larger than this model's per-minute budget: another model may take it.
      if (res.status === 413) { emit({ type: "stage", stage: "wait", message: `${model.replace("openai/", "")} can't take a request this size; switching model…` }); break; }
      if (res.status !== 429 && res.status < 500) throw new Error(`Groq call failed (${res.status}): ${text.slice(0, 200)}`);
      const wait = parseWait(text) ?? 10_000;
      const daily = /tokens per day|requests per day|\(TPD\)|\(RPD\)/i.test(text);
      // Daily cap, a long wait, or a server error: move straight to the next model.
      if (daily || wait > 30_000 || res.status >= 500) {
        soonest = Math.min(soonest, wait);
        emit({ type: "stage", stage: "wait", message: `${model.replace("openai/", "")} is ${daily ? "out of free daily quota" : "busy"}; switching model…` });
        break;
      }
      emit({ type: "stage", stage: "wait", message: `Groq per-minute limit; retrying in ${Math.ceil(wait / 1000) + 1}s…` });
      await new Promise((r) => setTimeout(r, wait + 1000));
    }
  }
  const mins = Number.isFinite(soonest) ? Math.max(1, Math.ceil(soonest / 60_000)) : null;
  throw new Error(`Groq's free-tier quota is used up on every model right now${mins ? ` — try again in about ${mins} min` : ""}. The curated library still works.`);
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
  const data = await groq(RESEARCH_MODELS, {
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

// A guide is only usable if the model finished and filled the core fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function usable(x: any): boolean {
  return !!x && Array.isArray(x.steps) && x.steps.length >= 3 && typeof x.summary === "string" && x.summary.length > 20 && !!x.facts;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function extract(app: string, briefs: Brief[], sources: { title: string; url: string }[], emit: Emit): Promise<any> {
  const sourceList = sources.map((s, i) => `[${i}] ${s.title.slice(0, 80)} — ${s.url}`).join("\n");
  // Try each model in turn; a truncated or incomplete answer counts as a failure, not a guide.
  for (const [i, model] of EXTRACT_MODELS.entries()) {
    let data: Record<string, unknown>;
    try {
      data = await groq([model], {
        messages: [
          { role: "system", content: "You turn research notes into a structured OAuth setup guide. Only use what the notes and sources support. Output compact, minified JSON with no commentary. " + EXTRACT_SCHEMA },
          { role: "user", content: `APP: ${app}\n\nSETUP RESEARCH:\n${trimBrief(briefs[0].answer)}\n\nREVIEW RESEARCH:\n${trimBrief(briefs[1].answer)}\n\nSOURCES:\n${sourceList}` },
        ],
        response_format: { type: "json_object" },
        ...(model.startsWith("openai/") ? { reasoning_effort: "low" } : {}),
        max_completion_tokens: 3800,
      }, emit, 120_000);
    } catch (err) {
      if (i === EXTRACT_MODELS.length - 1) throw err;
      continue; // this model is out of quota; the error already explains, try the next one
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const choice = (data as any).choices?.[0] ?? {};
    const raw: string = choice.message?.content ?? "";
    if (process.env.GROQ_DEBUG) console.error("EXTRACT RAW", model, choice.finish_reason, raw.length);
    if (choice.finish_reason === "length") {
      emit({ type: "stage", stage: "extract", message: `${model.replace("openai/", "")} ran out of room mid-answer; trying the next model…` });
      continue;
    }
    // Some models wrap JSON in reasoning tags or code fences; keep the outermost object.
    const body = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
    let x: unknown = null;
    try { x = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)); } catch { x = null; }
    if (usable(x)) return x;
    emit({ type: "stage", stage: "extract", message: `${model.replace("openai/", "")} returned an incomplete guide; trying the next model…` });
  }
  throw new Error("Couldn't build a complete guide from the research right now (all models returned incomplete answers or are out of quota). Try again in a few minutes — nothing incomplete was saved.");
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

  const researchModel = lastModelUsed;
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
    model: `${researchModel.replace("openai/", "")} (research, browser search) + ${lastModelUsed.replace("openai/", "")} (extraction)`,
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
