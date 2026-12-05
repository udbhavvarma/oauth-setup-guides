import Link from "next/link";
import { Generate } from "@/components/Generate";
import { listCurated, listGenerated } from "@/lib/store";
import { TIER_LABEL, type Guide } from "@/lib/types";

export const dynamic = "force-dynamic";

function Card({ g }: { g: Guide }) {
  const mins = g.verdict.handsOnMinutes ? `${g.verdict.handsOnMinutes[0]}–${g.verdict.handsOnMinutes[1]} min hands-on` : "effort unknown";
  return (
    <Link href={`/apps/${g.slug}`} className={`card tier-${g.verdict.tier}`}>
      <div className="card-top"><strong>{g.app}</strong><span className="pill">{TIER_LABEL[g.verdict.tier]}</span></div>
      <p className="small">{mins} · wait: {g.verdict.approvalWait}</p>
      <p className="small muted">{g.verdict.topBlocker}</p>
    </Link>
  );
}

export default async function Home() {
  const [curated, generated] = await Promise.all([listCurated(), listGenerated()]);
  return (
    <>
      <header className="hero">
        <h1>How long until your users can connect this app?</h1>
        <p>Before an agent can act in Slack, Gmail or Salesforce on a user&apos;s behalf, you need an OAuth app the provider will approve. Setup effort is predictable; approval is not. Each guide separates the two, says what an agent can do for you, and shows the evidence behind every step.</p>
      </header>
      <Generate />
      <section>
        <h2>Library</h2>
        <p className="muted small">Readiness tiers: <b>Instant</b> self-serve, no review · <b>Same day</b> verification or listing details · <b>Days</b> provider review · <b>Weeks+</b> partner program, security assessment or long review.</p>
        <div className="grid">{curated.map((g) => <Card key={g.slug} g={g} />)}</div>
      </section>
      {generated.length > 0 && (
        <section>
          <h2>Recently generated</h2>
          <div className="grid">{generated.slice(0, 12).map((g) => <Card key={g.slug} g={g} />)}</div>
        </section>
      )}
    </>
  );
}
