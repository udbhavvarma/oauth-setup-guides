"use client";

import { useRef, useState } from "react";
import type { Guide, ProgressEvent } from "@/lib/types";
import { GuideView } from "./GuideView";

export function Generate() {
  const [app, setApp] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(0);

  async function run(refresh = false) {
    if (!app.trim() || busy) return;
    setBusy(true); setGuide(null); setError(""); setLog([]); started.current = Date.now();
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app, refresh }) });
      if (!res.body) throw new Error((await res.json()).error ?? "Request failed");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) {
          if (!l.trim()) continue;
          const e = JSON.parse(l) as ProgressEvent;
          const t = `${((Date.now() - started.current) / 1000).toFixed(0)}s`;
          if (e.type === "stage") setLog((x) => [...x, `${t}  ${e.message}`]);
          if (e.type === "guide") setGuide(e.guide);
          if (e.type === "error") setError(e.message);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="generate">
      <form onSubmit={(e) => { e.preventDefault(); run(); }}>
        <input value={app} onChange={(e) => setApp(e.target.value)} placeholder="Any app — name or website, e.g. Linear, hubspot.com, Zoho Books" aria-label="App name or website" />
        <button type="submit" disabled={busy || !app.trim()}>{busy ? "Investigating…" : "Get the guide"}</button>
      </form>
      {log.length > 0 && <pre className="log">{log.join("\n")}{busy ? "\n…" : ""}</pre>}
      {error && <p className="error">{error}</p>}
      {guide && (
        <>
          <p className="muted small">Not what you expected? <button className="link" onClick={() => run(true)}>Regenerate from scratch</button></p>
          <GuideView guide={guide} />
        </>
      )}
    </div>
  );
}
