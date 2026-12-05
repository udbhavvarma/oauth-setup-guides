import { generateGuide, slugify } from "@/lib/agent";
import { getGuide, saveGenerated } from "@/lib/store";
import type { ProgressEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

// Streams newline-delimited JSON progress events, ending with the guide.
export async function POST(req: Request) {
  const { app, refresh } = (await req.json().catch(() => ({}))) as { app?: string; refresh?: boolean };
  if (!app || !app.trim()) return Response.json({ error: "Enter an app name or website." }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: ProgressEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        const cached = refresh ? null : await getGuide(slugify(app));
        // Never re-serve an incomplete guide (e.g. from a run that hit quota mid-way).
        const existing = cached && cached.guide.steps.length >= 3 ? cached : null;
        if (existing) {
          send({ type: "stage", stage: "cache", message: `Found an existing ${existing.curated ? "curated" : "generated"} guide for ${existing.guide.app}.` });
          send({ type: "guide", guide: existing.guide });
        } else {
          const guide = await generateGuide(app, send);
          await saveGenerated(guide);
          send({ type: "guide", guide });
        }
      } catch (err) {
        send({ type: "error", message: err instanceof Error ? err.message : "Generation failed" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}
