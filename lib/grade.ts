import type { Facts, Tier } from "./types";

// Deterministic rubric: the model extracts facts, code assigns the tier.
// This keeps tiers consistent across apps and makes the reasoning inspectable.
export function grade(f: Facts): { tier: Tier; reason: string } {
  const longWait = f.typicalWaitDays && f.typicalWaitDays[1] >= 14;

  if (f.partnerProgram) {
    return { tier: "weeks", reason: "API access is gated behind a partner program or application." };
  }
  if (f.securityAssessment) {
    return { tier: "weeks", reason: "Requested scopes can require a third-party security assessment." };
  }
  if (f.reviewForProduction && longWait) {
    return { tier: "weeks", reason: "Production use needs a review that typically takes two weeks or more." };
  }
  if (f.reviewForProduction) {
    return { tier: "days", reason: "Production use needs a provider review before real users can connect." };
  }
  if (f.businessVerification || f.listingRequired) {
    return { tier: "same_day", reason: "Self-serve, but needs verification or listing details before going live." };
  }
  if (f.selfServe === true && f.reviewForProduction === false) {
    return { tier: "instant", reason: "Self-serve OAuth app with no review for production use." };
  }
  if (f.selfServe === true && f.reviewForProduction === null) {
    return { tier: "same_day", reason: "Self-serve creation; whether production needs review could not be confirmed." };
  }
  return { tier: "unclear", reason: "Not enough evidence to judge whether setup is self-serve or reviewed." };
}
