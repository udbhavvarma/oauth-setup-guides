// Builds the curated library: npm run generate -- "GitHub" "Notion" ...
// Writes data/guides/<slug>.json. Review each guide by hand before committing.
import { promises as fs } from "node:fs";
import path from "node:path";
import { generateGuide } from "../lib/agent.ts";

const apps = process.argv.slice(2);
if (!apps.length) { console.error('Usage: npm run generate -- "GitHub" "Slack"'); process.exit(1); }

const dir = path.join(process.cwd(), "data", "guides");
await fs.mkdir(dir, { recursive: true });
for (const [i, app] of apps.entries()) {
  if (i > 0) await new Promise((r) => setTimeout(r, 30_000)); // let the per-minute token budget refill
  const t = Date.now();
  try {
    const g = await generateGuide(app, (e) => e.type === "stage" && console.log(`  [${app}] ${e.message}`));
    await fs.writeFile(path.join(dir, `${g.slug}.json`), JSON.stringify(g, null, 2));
    console.log(`✓ ${app} → ${g.verdict.tier} (${((Date.now() - t) / 1000).toFixed(0)}s, ${g.sources.length} sources)`);
  } catch (err) {
    console.error(`✗ ${app}: ${err instanceof Error ? err.message : err}`);
  }
}
