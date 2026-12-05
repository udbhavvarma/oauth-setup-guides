import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import type { Guide } from "./types";

// Curated guides ship in the repo (data/guides). Live-generated guides are cached on disk:
// data/generated locally, the OS temp dir on serverless hosts where the repo is read-only.
const CURATED = path.join(process.cwd(), "data", "guides");
const LOCAL_CACHE = path.join(process.cwd(), "data", "generated");
const TMP_CACHE = path.join(os.tmpdir(), "oauth-setup-guides");

async function readDir(dir: string): Promise<Guide[]> {
  try {
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
    return Promise.all(files.map(async (f) => JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as Guide));
  } catch { return []; }
}

export async function listCurated() {
  return (await readDir(CURATED)).sort((a, b) => order(a) - order(b) || a.app.localeCompare(b.app));
}

export async function listGenerated() {
  const all = [...(await readDir(LOCAL_CACHE)), ...(await readDir(TMP_CACHE))];
  const bySlug = new Map(all.map((g) => [g.slug, g]));
  return [...bySlug.values()].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

export async function getGuide(slug: string): Promise<{ guide: Guide; curated: boolean } | null> {
  const safe = slug.replace(/[^a-z0-9-]/g, "");
  for (const [dir, curated] of [[CURATED, true], [LOCAL_CACHE, false], [TMP_CACHE, false]] as const) {
    try { return { guide: JSON.parse(await fs.readFile(path.join(dir, `${safe}.json`), "utf8")), curated }; } catch { /* next */ }
  }
  return null;
}

export async function saveGenerated(g: Guide) {
  for (const dir of [LOCAL_CACHE, TMP_CACHE]) {
    try {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `${g.slug}.json`), JSON.stringify(g, null, 2));
      return;
    } catch { /* read-only, try next */ }
  }
}

const TIER_ORDER = { instant: 0, same_day: 1, days: 2, weeks: 3, unclear: 4 } as const;
function order(g: Guide) { return TIER_ORDER[g.verdict.tier] ?? 9; }
