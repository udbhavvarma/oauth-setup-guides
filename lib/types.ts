// Evidence levels, strongest first. "tested" is only ever set by a human hand-test
// recorded in data/verification.json — the agent can never assign it.
export type Evidence = "tested" | "sourced" | "reported" | "unknown";

export type Tier = "instant" | "same_day" | "days" | "weeks" | "unclear";

export interface Source {
  title: string;
  url: string;
  official: boolean; // hosted on a provider-owned domain
}

export interface Claim {
  text: string;
  evidence: Evidence;
  sources: number[]; // indices into Guide.sources
}

export interface Step extends Claim {
  title: string;
  actor: "agent" | "you";
  link?: string; // console/docs URL for this step, if any
}

export interface Scope {
  name: string;
  purpose: string;
  triggersReview: boolean | null;
  evidence: Evidence;
  sources: number[];
}

export interface Blocker {
  problem: string;
  fix: string;
  evidence: Evidence;
  sources: number[];
}

export interface Probe {
  label: string;
  url: string;
  status: number; // 0 = network error / timeout
  ok: boolean;
  checkedAt: string;
}

// Facts the grader scores. Extracted by the model, scored by code.
export interface Facts {
  selfServe: boolean | null; // can a developer create the OAuth app without talking to anyone?
  reviewForProduction: boolean | null; // is review/approval needed before real users can connect?
  partnerProgram: boolean | null; // is API access gated behind a partner program/application?
  securityAssessment: boolean | null; // could a third-party security assessment be required?
  businessVerification: boolean | null; // company/domain verification needed?
  listingRequired: boolean | null; // must the app be listed in a marketplace/directory?
  typicalWaitDays: [number, number] | null; // calendar wait for approval, if any
}

export interface Guide {
  slug: string;
  app: string;
  website: string | null;
  generatedAt: string;
  model: string;
  verdict: {
    tier: Tier;
    tierReason: string;
    handsOnMinutes: [number, number] | null;
    approvalWait: string;
    topBlocker: string;
    summary: string;
  };
  facts: Facts;
  composioManaged: "yes" | "no" | "unknown";
  prerequisites: Claim[];
  steps: Step[];
  scopes: Scope[];
  review: { summary: Claim; checks: Claim[] };
  blockers: Blocker[];
  agentCanDo: string[];
  youMustDo: string[];
  unverified: string[];
  sources: Source[];
  probes: Probe[];
}

export type ProgressEvent =
  | { type: "stage"; stage: string; message: string }
  | { type: "guide"; guide: Guide }
  | { type: "error"; message: string };

export const TIER_LABEL: Record<Tier, string> = {
  instant: "Instant",
  same_day: "Same day",
  days: "Days",
  weeks: "Weeks+",
  unclear: "Unclear",
};
