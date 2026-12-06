"use client";

import { useState } from "react";
import { toMarkdown } from "@/lib/markdown";
import { TIER_LABEL, type Evidence, type Guide } from "@/lib/types";

const EVIDENCE: Record<Evidence, { label: string; title: string }> = {
  tested: { label: "Tested", title: "A person carried out this step and confirmed it" },
  sourced: { label: "Sourced", title: "Stated on an official provider page" },
  reported: { label: "Reported", title: "Community sources only — not confirmed by the provider" },
  unknown: { label: "Unverified", title: "No source found" },
};

function Ev({ e }: { e: Evidence }) {
  return <span className={`ev ev-${e}`} title={EVIDENCE[e].title}>{EVIDENCE[e].label}</span>;
}

function Cites({ ids, g }: { ids: number[]; g: Guide }) {
  if (!ids.length) return null;
  return <span className="cites">{ids.map((i) => <a key={i} href={g.sources[i]?.url} target="_blank" rel="noreferrer" title={g.sources[i]?.title}>[{i + 1}]</a>)}</span>;
}

export function GuideView({ guide: g, curated }: { guide: Guide; curated?: boolean }) {
  const [copied, setCopied] = useState("");
  const copy = async (what: "md" | "link") => {
    await navigator.clipboard.writeText(what === "md" ? toMarkdown(g) : `${location.origin}/apps/${g.slug}`);
    setCopied(what);
    setTimeout(() => setCopied(""), 1500);
  };
  const mins = g.verdict.handsOnMinutes ? `${g.verdict.handsOnMinutes[0]}–${g.verdict.handsOnMinutes[1]} min` : "Unknown";
  const counts = g.steps.reduce((a, s) => ({ ...a, [s.evidence]: (a[s.evidence] ?? 0) + 1 }), {} as Record<string, number>);

  return (
    <article className="guide">
      <header className="guide-head">
        <div>
          <p className="eyebrow">OAuth app setup guide {curated ? "· curated" : "· generated live"}</p>
          <h1>{g.app}</h1>
          {g.website && <a className="muted" href={g.website} target="_blank" rel="noreferrer">{g.website}</a>}
        </div>
        <div className="actions">
          {curated && <button onClick={() => copy("link")}>{copied === "link" ? "Copied" : "Copy link"}</button>}
          <button onClick={() => copy("md")}>{copied === "md" ? "Copied" : "Copy as Markdown"}</button>
        </div>
      </header>

      <section className={`verdict tier-${g.verdict.tier}`}>
        <div className="tier"><span>Readiness</span><strong>{TIER_LABEL[g.verdict.tier]}</strong></div>
        <dl>
          <div><dt>Hands-on effort</dt><dd>{mins}</dd></div>
          <div><dt>Approval wait</dt><dd>{g.verdict.approvalWait}</dd></div>
          <div><dt>Top blocker</dt><dd>{g.verdict.topBlocker}</dd></div>
          <div><dt>Composio managed app</dt><dd>{g.composioManaged === "yes" ? "Available — you may not need your own" : g.composioManaged === "no" ? "Not available" : "Unknown"}</dd></div>
        </dl>
        <p className="why">{g.verdict.tierReason} {g.verdict.summary}</p>
      </section>

      <section className="split">
        <div><h3>Agent can do</h3><ul>{g.agentCanDo.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><h3>You must do</h3><ul>{g.youMustDo.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      </section>

      {g.prerequisites.length > 0 && (
        <section><h2>Before you start</h2>
          <ul className="claims">{g.prerequisites.map((c, i) => <li key={i}>{c.text} <Ev e={c.evidence} /><Cites ids={c.sources} g={g} /></li>)}</ul>
        </section>
      )}

      <section><h2>Steps</h2>
        <p className="muted small">{g.steps.length} steps · {Object.entries(counts).map(([k, v]) => `${v} ${EVIDENCE[k as Evidence].label.toLowerCase()}`).join(" · ")}</p>
        <ol className="steps">
          {g.steps.map((s, i) => (
            <li key={i}>
              <div className="step-head"><strong>{s.title}</strong><span className={`actor actor-${s.actor}`}>{s.actor === "agent" ? "Agent" : "You"}</span><Ev e={s.evidence} /><Cites ids={s.sources} g={g} /></div>
              <p>{s.text}</p>
              {s.link && <a className="small" href={s.link} target="_blank" rel="noreferrer">{s.link}</a>}
            </li>
          ))}
        </ol>
      </section>

      {g.scopes.length > 0 && (
        <section><h2>Scopes</h2>
          <table><thead><tr><th>Scope</th><th>Why an agent needs it</th><th>Triggers review</th><th>Evidence</th></tr></thead>
            <tbody>{g.scopes.map((s, i) => (
              <tr key={i}><td><code>{s.name}</code></td><td>{s.purpose}</td><td>{s.triggersReview === null ? "Unknown" : s.triggersReview ? "Yes" : "No"}</td><td><Ev e={s.evidence} /><Cites ids={s.sources} g={g} /></td></tr>
            ))}</tbody>
          </table>
        </section>
      )}

      <section><h2>Review & approval</h2>
        <p>{g.review.summary.text} <Ev e={g.review.summary.evidence} /><Cites ids={g.review.summary.sources} g={g} /></p>
        <ul className="claims">{g.review.checks.map((c, i) => <li key={i}>{c.text} <Ev e={c.evidence} /><Cites ids={c.sources} g={g} /></li>)}</ul>
      </section>

      {g.blockers.length > 0 && (
        <section><h2>If you get stuck</h2>
          <ul className="claims">{g.blockers.map((b, i) => <li key={i}><strong>{b.problem}</strong> → {b.fix} <Ev e={b.evidence} /><Cites ids={b.sources} g={g} /></li>)}</ul>
        </section>
      )}

      <section className="uncertain"><h2>What we couldn&apos;t verify</h2>
        {g.unverified.length ? <ul>{g.unverified.map((u, i) => <li key={i}>{u}</li>)}</ul> : <p className="muted">Nothing flagged by the agent.</p>}
      </section>

      {g.probes.length > 0 && (
        <section><h2>Link checks</h2>
          <p className="muted small">Read-only requests to official pages at generation time. No accounts were created.</p>
          <ul className="probes">{g.probes.map((p, i) => <li key={i}><span className={p.ok ? "ok" : "bad"}>{p.ok ? "Live" : p.status ? `HTTP ${p.status}` : "Unreachable"}</span> <a href={p.url} target="_blank" rel="noreferrer">{p.label}</a></li>)}</ul>
        </section>
      )}

      <section><h2>Sources</h2>
        <ol className="sources">{g.sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span className="muted small">{s.official ? "official" : "community"}</span></li>)}</ol>
      </section>

      <footer className="muted small">Generated {new Date(g.generatedAt).toLocaleString()} · {g.model}. Evidence labels are enforced in code: “Sourced” requires an official provider page; only a person can mark a step “Tested”.</footer>
    </article>
  );
}
