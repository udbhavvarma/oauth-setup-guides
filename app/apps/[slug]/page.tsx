import { notFound } from "next/navigation";
import { GuideView } from "@/components/GuideView";
import { getGuide } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const found = await getGuide((await params).slug);
  return { title: found ? `${found.guide.app} OAuth app setup — readiness & approval` : "Guide not found" };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const found = await getGuide((await params).slug);
  if (!found) notFound();
  return <GuideView guide={found.guide} curated={found.curated} />;
}
