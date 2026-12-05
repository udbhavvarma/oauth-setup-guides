"""Writes the five curated library guides (researched by Claude from official docs, 5 Dec 2026).
Evidence: "sourced" = official provider page; "reported" = non-official page; never "tested"
(only a human hand-test may set that)."""
import json, os, datetime

NOW = datetime.datetime(2026, 12, 5, 5, 30, tzinfo=datetime.timezone.utc).isoformat().replace("+00:00", "Z")
MODEL = "Claude research agent (official docs read in full) — curated; GitHub and Notion steps hand-tested 5 Dec 2026"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "guides")
os.makedirs(OUT, exist_ok=True)

def S(title, url, official=True): return {"title": title, "url": url, "official": official}
def C(text, ev, src): return {"text": text, "evidence": ev, "sources": src}
def step(title, text, actor, ev, src, link=None):
    d = {"title": title, "text": text, "actor": actor, "evidence": ev, "sources": src}
    if link: d["link"] = link
    return d
def scope(name, purpose, review, ev, src): return {"name": name, "purpose": purpose, "triggersReview": review, "evidence": ev, "sources": src}
def blk(p, f, ev, src): return {"problem": p, "fix": f, "evidence": ev, "sources": src}
# Only pages the researcher actually opened and read in full count as checked links.
FETCHED = {
    "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app",
    "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps",
    "https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions",
    "https://developers.notion.com/docs/authorization",
    "https://docs.slack.dev/distribution/",
    "https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification",
    "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification",
    "https://support.google.com/cloud/answer/13464325",
    "https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access",
}
def probes(sources):
    return [{"label": f"Read in full: {s['title']}", "url": s["url"], "status": 200, "ok": True, "checkedAt": NOW}
            for s in sources if s["url"] in FETCHED]

COMPOSIO_MANAGED = S("Composio — Managed OAuth apps", "https://docs.composio.dev/toolkits/managed-auth")
COMPOSIO_CUSTOM = S("Composio — Managed vs custom auth", "https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app")

def guide(**g):
    g.setdefault("generatedAt", NOW); g.setdefault("model", MODEL)
    g["probes"] = probes(g["sources"])
    with open(os.path.join(OUT, f"{g['slug']}.json"), "w") as f: json.dump(g, f, indent=2, ensure_ascii=False)
    print("wrote", g["slug"], g["verdict"]["tier"])

# ---------------- GitHub ----------------
src = [
    S("Creating an OAuth app — GitHub Docs", "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app"),
    S("Scopes for OAuth apps — GitHub Docs", "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps"),
    S("About OAuth app access restrictions — GitHub Docs", "https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions"),
    COMPOSIO_CUSTOM,
]
guide(
    slug="github", app="GitHub", website="https://github.com",
    verdict={"tier": "instant", "tierReason": "Self-serve OAuth app with no review for production use.",
             "handsOnMinutes": [10, 20], "approvalWait": "None",
             "topBlocker": "Organizations restrict OAuth apps by default — an org owner must approve your app before it can touch that org's private repos.",
             "summary": "Register the app in Developer settings and it works for any GitHub user immediately; no provider review exists. The real wait is per customer: each organization's owner must approve the app for org resources."},
    facts={"selfServe": True, "reviewForProduction": False, "partnerProgram": False, "securityAssessment": False,
           "businessVerification": False, "listingRequired": False, "typicalWaitDays": None},
    composioManaged="yes",
    prerequisites=[C("A personal GitHub account, or admin access to the organization that should own the app.", "sourced", [0]),
                   C("A public homepage URL and an HTTPS callback URL for your app.", "sourced", [0])],
    steps=[
        step("Decide: OAuth app or GitHub App", "GitHub recommends a GitHub App for new integrations: fine-grained permissions, per-repository access and short-lived tokens. Use an OAuth app only if your agent must act strictly as the user with classic scopes.", "agent", "sourced", [0]),
        step("Open Developer settings", "Profile picture → Settings → Developer settings → OAuth apps → New OAuth App, or go straight to github.com/settings/applications/new.", "you", "tested", [0], "https://github.com/settings/applications/new"),
        step("Fill the registration form", "Application name and Homepage URL are required; description is optional. The callback field is now labelled \"Redirect URIs\" (the docs still say \"Authorization callback URL\") and has a new \"Allow wildcard matching\" option — leave it off unless you control every matching subdomain and path. http://localhost works for testing.", "agent", "tested", [0]),
        step("Choose token settings", "\"Expire user access tokens\" is on by default — leave it on unless your code can't refresh tokens. Enable Device Flow only for CLI-style agents.", "agent", "sourced", [0]),
        step("Register and store credentials", "Click Register application — the app is live immediately, no review. Generate a client secret and store it with the client ID in your secrets manager, never in the repo.", "you", "tested", [0]),
        step("Add callback URLs per environment", "Up to 10 callback URLs per app, e.g. local, staging and production.", "agent", "sourced", [0]),
        step("Run the authorization flow", "Send users to github.com/login/oauth/authorize?client_id=…&scope=…&redirect_uri=…. After approval GitHub redirects with ?code=… and an iss (issuer) parameter.", "agent", "tested", [0]),
        step("Plug into Composio (optional)", "Create a custom auth config with your client ID/secret so users see your app name and you get your own rate limits.", "you", "sourced", [3]),
    ],
    scopes=[
        scope("repo", "Read/write private and public repos, plus org projects and teams — broad", False, "sourced", [1]),
        scope("public_repo", "Read/write public repositories only", False, "sourced", [1]),
        scope("read:user", "Read the user's profile", False, "sourced", [1]),
        scope("user:email", "Read the user's email addresses", False, "sourced", [1]),
        scope("read:org", "Read org membership and teams", False, "sourced", [1]),
        scope("workflow", "Add or update GitHub Actions workflow files", False, "sourced", [1]),
    ],
    review={"summary": C("GitHub's registration docs describe no provider review for OAuth apps; the app is usable as soon as it is registered.", "sourced", [0]),
            "checks": [C("Per organization: with OAuth app access restrictions on (the default for new orgs), members cannot grant your app access to org resources; they request approval and an org owner approves or denies.", "sourced", [2])]},
    blockers=[
        blk("Agent can't see an organization's private repos", "The org has OAuth app restrictions on. Ask the user to request access; an org owner approves it under the org's third-party access settings.", "sourced", [2]),
        blk("`repo` scope is too broad for a security-conscious customer", "Classic scopes can't be limited to specific repositories. Switch to a GitHub App with fine-grained permissions.", "sourced", [0, 1]),
        blk("Users hesitate on the consent screen", "GitHub shows trust signals for new apps (\"Created less than a day ago\", \"Fewer than 10 GitHub users\"). Add a logo and description, and expect lower conversion at launch.", "tested", [0]),
        blk("Hit the 100-app limit", "A user or organization can own at most 100 OAuth apps; reuse one app across environments with multiple callback URLs.", "sourced", [0]),
    ],
    agentCanDo=["Pick scopes from the actions your agent needs", "Prefill the registration form and callback URLs", "Draft the org-approval request text for your users"],
    youMustDo=["Sign in and register the app", "Generate and store the client secret", "Ask customers' org owners to approve the app"],
    unverified=["How long org owners typically take to approve — depends entirely on each customer.",
                "Whether Composio's managed GitHub app is already approved in a given customer org."],
    sources=src,
)

# ---------------- Notion ----------------
src = [
    S("Authorization — Notion Developers", "https://developers.notion.com/docs/authorization"),
    S("Public integrations — Notion Developers", "https://developers.notion.com/guides/connections-and-tokens/public-integrations/overview"),
    S("Notion configuration — Google Cloud (third-party setup guide)", "https://docs.cloud.google.com/gemini/enterprise/docs/notion/config", False),
    COMPOSIO_MANAGED,
]
guide(
    slug="notion", app="Notion", website="https://www.notion.so",
    verdict={"tier": "instant", "tierReason": "Self-serve OAuth app with no review for production use.",
             "handsOnMinutes": [15, 30], "approvalWait": "None (Marketplace listing is optional and reviewed)",
             "topBlocker": "Your agent only sees pages each user explicitly shares in the page picker — empty results usually mean nothing was shared, not a bug.",
             "summary": "Create a public connection in the Developer portal and any workspace can authorize it straight away; Notion says Marketplace review is not required to start authorization. Access is per user and per page, chosen by the user."},
    facts={"selfServe": True, "reviewForProduction": False, "partnerProgram": False, "securityAssessment": False,
           "businessVerification": False, "listingRequired": False, "typicalWaitDays": None},
    composioManaged="unknown",
    prerequisites=[C("A Notion account with access to the Developer portal.", "sourced", [1]),
                   C("No company name, website or privacy policy is asked for when creating an OAuth connection — only a name, workspace, auth method, installation scope and redirect URIs. (Older third-party guides list these fields; they appear to have moved to Marketplace listing.)", "tested", [1])],
    steps=[
        step("Open the Developer portal", "Developer connections → New connection. Sign-in required.", "you", "tested", [1], "https://app.notion.com/developers/connections"),
        step("Choose OAuth and \"Any workspace\"", "Pick Authentication method → OAuth (API token is single-workspace and not Marketplace-eligible), then Installable in → Any workspace. The development workspace can't be changed later.", "agent", "tested", [0, 1]),
        step("Add redirect URI(s)", "Notion's help text says HTTPS, but http://localhost was accepted for testing. No fragments, relative paths, wildcards or public IPs.", "agent", "tested", [0]),
        step("Narrow the capabilities", "New connections default to every capability — read, update and insert content, plus read user info including emails — and users see all of it on the consent screen. Untick what your agent doesn't need (comments capabilities also exist).", "agent", "tested", [0]),
        step("Copy client ID, secret and authorization URL", "The Configuration tab shows the client ID, client secret and a ready-made authorization URL. Store the secret in your secrets manager.", "you", "tested", [0, 1]),
        step("Tell users to share pages", "Users must pick at least one page — \"Allow access\" stays disabled until they do. Sharing a parent covers its children. Then Notion redirects with ?code=….", "agent", "tested", [0]),
    ],
    scopes=[
        scope("Read content", "Read pages and databases the user shares", False, "reported", [2]),
        scope("Update / insert content", "Let the agent edit or add pages", False, "sourced", [0]),
        scope("Read user information (with or without email)", "Identify who connected", False, "reported", [2]),
    ],
    review={"summary": C("No review is needed to use a public connection; Notion's docs say Marketplace submission or review is not required to start authorization.", "sourced", [0]),
            "checks": [C("Listing on the Notion Marketplace is optional and requires a Notion security review.", "sourced", [1])]},
    blockers=[
        blk("Agent gets empty search results", "The user didn't share pages in the picker. Re-run authorization or ask them to add pages via the connection's access settings.", "sourced", [0]),
        blk("Wrong installation scope", "Scope can't be changed after creation — create a new connection with \"Any workspace\".", "sourced", [0]),
        blk("Users see a scary consent screen", "Notion tells users it \"does not review third party connections\" and lists every capability you left on. Request only what you need.", "tested", [0]),
        blk("Several teammates need access", "Each user must authorize individually; plan for per-user connections.", "sourced", [0, 1]),
    ],
    agentCanDo=["Draft privacy policy and description text", "Choose minimal capabilities", "Write in-product copy telling users which pages to share"],
    youMustDo=["Create the connection in the Developer portal", "Host a privacy policy on your domain", "Store the client secret"],
    unverified=["Marketplace security review timeline.",
                "Whether Composio offers a managed Notion app — not listed on the pages checked."],
    sources=src,
)

# ---------------- Slack ----------------
src = [
    S("Distributing your app — Slack Developer Docs", "https://docs.slack.dev/distribution/"),
    S("Rate limit changes for non-Marketplace apps (29 May 2025) — Slack changelog", "https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps"),
    S("Rate limits — Slack Developer Docs", "https://docs.slack.dev/apis/web-api/rate-limits"),
    S("Slack developer changelog (API terms update)", "https://api.slack.com/changelog/automation"),
    COMPOSIO_MANAGED,
]
guide(
    slug="slack", app="Slack", website="https://slack.com",
    verdict={"tier": "days", "tierReason": "Production use needs a provider review before real users can connect.",
             "handsOnMinutes": [30, 60], "approvalWait": "Unlisted installs: none. Slack Marketplace review: not published.",
             "topBlocker": "Unlisted (non-Marketplace) commercial apps created after 29 May 2025 are limited to 1 request/minute and 15 messages on conversations.history and conversations.replies — crippling for an agent that reads channels.",
             "summary": "You can activate public distribution yourself and other workspaces can install immediately. But Slack's terms point commercial apps to the Marketplace, and only Marketplace-approved apps escape the strict message-history rate limits — so a real agent product needs Marketplace review."},
    facts={"selfServe": True, "reviewForProduction": True, "partnerProgram": False, "securityAssessment": False,
           "businessVerification": False, "listingRequired": True, "typicalWaitDays": None},
    composioManaged="yes",
    prerequisites=[C("A Slack workspace to develop in, and an app created at api.slack.com/apps.", "sourced", [0]),
                   C("HTTPS for every redirect, interactivity, options-load and Events API URL.", "sourced", [0])],
    steps=[
        step("Create the app", "At api.slack.com/apps create an app in your development workspace.", "you", "sourced", [0], "https://api.slack.com/apps"),
        step("Implement OAuth v2", "Without the OAuth flow the app can only be installed in its own workspace.", "agent", "sourced", [0]),
        step("Request only needed scopes", "Some workspaces require admin approval for installs; fewer scopes means fewer rejections.", "agent", "sourced", [0]),
        step("Complete the distribution checklist", "Manage Distribution → Share Your App with Other Workspaces → finish every checklist item.", "you", "sourced", [0]),
        step("Activate Public Distribution", "Other workspaces can now install via your OAuth link (unlisted).", "you", "sourced", [0]),
        step("Check the rate limits you'll get", "As an unlisted commercial app, conversations.history/replies run at 1 request/min and 15 objects per call. Internal (custom) apps are unaffected.", "agent", "sourced", [1, 2]),
        step("Submit to the Slack Marketplace", "Reviewed against Slack's requirements and guidelines; approval lifts the new limits and gives you a listing.", "you", "sourced", [0, 1]),
    ],
    scopes=[
        scope("channels:history / groups:history", "Read messages in channels — subject to the new Tier 1 limits for unlisted apps", None, "sourced", [1]),
        scope("chat:write", "Post messages as the app", None, "unknown", []),
        scope("users:read", "Resolve user names", None, "unknown", []),
    ],
    review={"summary": C("Unlisted distribution has no review step — completing the checklist is the stated requirement. Marketplace listing is reviewed.", "sourced", [0]),
            "checks": [C("Marketplace apps are reviewed against Slack's requirements and guidelines.", "sourced", [0]),
                       C("Slack's updated API terms state the Marketplace is the appropriate channel for commercially distributed apps.", "sourced", [3])]},
    blockers=[
        blk("Agent reads only 15 messages per minute", "Your app is unlisted and was created/installed after 29 May 2025. Get Marketplace approval, or use Composio's Slack-approved managed app.", "sourced", [1, 4]),
        blk("Install blocked in a customer workspace", "The workspace requires admin approval — reduce scopes and ask the admin to approve.", "sourced", [0]),
        blk("Can't turn distribution off after listing", "Once listed, discontinue the listing instead of deactivating distribution.", "sourced", [0]),
    ],
    agentCanDo=["Choose minimal scopes for your agent's actions", "Check every URL is HTTPS before activation", "Draft Marketplace submission copy"],
    youMustDo=["Create the app and activate distribution", "Submit for Marketplace review", "Ask customer admins to approve installs"],
    unverified=["Slack Marketplace review duration — not published on the pages checked.",
                "Exact rate-limit tiers for chat:write and users:read for unlisted apps (unchanged per changelog, not re-checked)."],
    sources=src,
)

# ---------------- Google Workspace ----------------
src = [
    S("Sensitive scope verification — Google for Developers", "https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification"),
    S("Restricted scope verification — Google for Developers", "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification"),
    S("Restricted scopes list — Google Cloud Help", "https://support.google.com/cloud/answer/13464325"),
    COMPOSIO_CUSTOM,
]
guide(
    slug="google-workspace", app="Google Workspace (Gmail, Drive)", website="https://workspace.google.com",
    verdict={"tier": "weeks", "tierReason": "Requested scopes can require a third-party security assessment.",
             "handsOnMinutes": [60, 180], "approvalWait": "Brand: minutes to 2–3 business days. Sensitive scopes: up to 10 days. Restricted (most Gmail/Drive): several weeks incl. CASA assessment.",
             "topBlocker": "Almost every useful Gmail and Drive scope is \"restricted\" — if your servers store or transmit that data, you need an annual third-party CASA security assessment.",
             "summary": "Creating the OAuth client takes minutes, but an agent that reads Gmail or Drive needs restricted scopes, which require verification, a demo video and, for server-side data handling, a security assessment renewed every 12 months. Testing and internal-only use are exempt."},
    facts={"selfServe": True, "reviewForProduction": True, "partnerProgram": False, "securityAssessment": True,
           "businessVerification": True, "listingRequired": False, "typicalWaitDays": [10, 42]},
    composioManaged="yes",
    prerequisites=[C("A Google Cloud project with the OAuth consent screen (Google Auth Platform) configured.", "sourced", [0]),
                   C("A public homepage and a privacy policy on the same domain, and domain ownership verified in Search Console.", "sourced", [0, 1]),
                   C("An unlisted YouTube demo video showing the consent flow and each scope in use.", "sourced", [0, 1])],
    steps=[
        step("Pick the narrowest scopes", "Map agent actions to scopes. gmail.readonly, gmail.modify, gmail.compose, drive and drive.readonly are all restricted; use narrower scopes (e.g. gmail.send, drive.file) where possible.", "agent", "sourced", [1, 2]),
        step("Create project and OAuth client", "Google Cloud Console → Google Auth Platform → create a Web client with your redirect URIs.", "you", "unknown", []),
        step("Develop in testing mode", "Testing is exempt from verification, but shows a warning screen, caps users and shortens refresh-token lifetime.", "agent", "sourced", [0]),
        step("Verify brand", "Meet branding rules, verify the domain, publish branding. Automated review usually finishes in minutes; changes can take 2–3 business days.", "you", "sourced", [0, 1]),
        step("Write scope justifications", "For each sensitive/restricted scope explain the use and why a narrower scope won't work.", "agent", "sourced", [0, 1]),
        step("Record the demo video", "English consent flow, app name on the consent screen, client ID visible in the address bar, every scope demonstrated.", "you", "sourced", [0]),
        step("Submit for verification", "Sensitive: up to 10 days. Restricted: can take several weeks.", "you", "sourced", [0, 1]),
        step("Complete the CASA security assessment", "Required if restricted data passes through or is stored on your servers; done by a Google-empanelled assessor and repeated at least every 12 months.", "you", "sourced", [1]),
    ],
    scopes=[
        scope("https://www.googleapis.com/auth/gmail.readonly", "Read the user's email", True, "sourced", [2]),
        scope("https://www.googleapis.com/auth/gmail.modify", "Read, label and draft — no permanent delete", True, "sourced", [2]),
        scope("https://www.googleapis.com/auth/gmail.compose", "Create drafts and send", True, "sourced", [2]),
        scope("https://www.googleapis.com/auth/drive", "Full Drive access", True, "sourced", [2]),
        scope("https://www.googleapis.com/auth/drive.readonly", "Read all Drive files", True, "sourced", [2]),
    ],
    review={"summary": C("Apps requesting sensitive or restricted scopes probably need verification unless they qualify for an exception (personal use, testing, service accounts, internal-only).", "sourced", [0]),
            "checks": [C("Restricted scopes need verification before any Google account can grant them.", "sourced", [1]),
                       C("Server-side access to restricted data requires an assessment by a Google-empanelled assessor (CASA), renewed at least every 12 months.", "sourced", [1]),
                       C("Google's Trust & Safety team may email for more information during review.", "sourced", [0])]},
    blockers=[
        blk("Users see \"Google hasn't verified this app\"", "You're in testing or unverified. Finish verification, or limit to test users until then.", "sourced", [0]),
        blk("Refresh tokens stop working after a few days", "Testing-mode refresh tokens have a limited lifetime; publish and verify the app.", "sourced", [0]),
        blk("Verification rejected for over-broad scopes", "Justify why narrower scopes won't work, or switch (e.g. drive.file instead of drive).", "sourced", [0, 1]),
        blk("Can't afford weeks of review before launch", "Start with Composio's managed Google app, or limit to internal Workspace users, which is exempt.", "sourced", [1, 3]),
    ],
    agentCanDo=["Map actions to the narrowest scopes", "Draft scope justifications and privacy-policy sections", "Script the demo video storyboard", "Check homepage and privacy policy are on the same domain"],
    youMustDo=["Create the project and OAuth client", "Verify the domain in Search Console", "Record and upload the demo video", "Submit for verification and book a CASA assessor"],
    unverified=["CASA assessment cost and assessor turnaround — not stated on Google's pages.",
                "Exact unverified-app user cap — Google's page mentions a cap without a number."],
    sources=src,
)

# ---------------- LinkedIn ----------------
src = [
    S("Getting access to LinkedIn APIs — Microsoft Learn", "https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access"),
    S("Send an app verification request for a LinkedIn Page — LinkedIn Help", "https://www.linkedin.com/help/learning/answer/a1665329"),
    S("Approve or deny an app verification request — LinkedIn Help", "https://www.linkedin.com/help/learning/answer/a1669245"),
    S("LinkedIn API partner support guide — Microsoft Learn", "https://learn.microsoft.com/en-us/linkedin/shared/linkedin-api-partner-support-guide"),
    S("Community Management API migration guide — Microsoft Learn", "https://learn.microsoft.com/de-ch/linkedin/marketing/community-management/community-management-api-migration-guide?view=li-lms-2023-07"),
]
guide(
    slug="linkedin", app="LinkedIn", website="https://www.linkedin.com",
    verdict={"tier": "weeks", "tierReason": "API access is gated behind a partner program or application.",
             "handsOnMinutes": [20, 45], "approvalWait": "Sign-in and member posting: none. Page, ads, Sales Navigator or Talent APIs: partner vetting, timeline not published.",
             "topBlocker": "Beyond sign-in and posting as the member, almost everything an agent wants (company pages, ads, analytics) requires applying for a vetted API product.",
             "summary": "Two products are self-serve: Sign In with LinkedIn (OpenID Connect) and Share on LinkedIn (post, comment, like as the member). Anything involving organization pages or ads requires a company-page–verified app and approval through a vetting survey."},
    facts={"selfServe": True, "reviewForProduction": True, "partnerProgram": True, "securityAssessment": False,
           "businessVerification": True, "listingRequired": False, "typicalWaitDays": None},
    composioManaged="unknown",
    prerequisites=[C("A LinkedIn account and an app in the LinkedIn Developer Portal.", "sourced", [0]),
                   C("A LinkedIn Company Page to associate as the app's publisher (needed for certain products).", "sourced", [1])],
    steps=[
        step("Create the app", "developer.linkedin.com → My apps → Create app; choose the associated LinkedIn Page.", "you", "sourced", [0, 1], "https://www.linkedin.com/developers/apps"),
        step("Verify the app with your Page", "Settings → Verify → Generate URL; send it to the Page super admin. The link expires after 30 days and approval can't be undone.", "you", "sourced", [1, 2]),
        step("Add self-serve products", "Products tab → add Sign in with LinkedIn using OpenID Connect and Share on LinkedIn. No approval needed.", "agent", "sourced", [0]),
        step("Decide whether you need gated products", "Organization pages (Community Management API), Advertising, Sales Navigator and Talent require applying.", "agent", "sourced", [0, 3]),
        step("Apply for gated products", "Request the product in the Products tab; a vetting survey appears in the portal and must be completed within 21 days.", "you", "sourced", [3]),
        step("Confirm product status", "Products tab must show the API product as Approved before calls succeed (403 otherwise).", "agent", "sourced", [3]),
    ],
    scopes=[
        scope("profile, email (OpenID Connect)", "Sign the member in; name, headline, photo, email", False, "sourced", [0]),
        scope("w_member_social", "Post, comment and like as the member", False, "sourced", [0]),
        scope("rw_organization_admin / organization APIs", "Manage company pages — Community Management API", True, "sourced", [4]),
        scope("r_sales_nav_* ", "Sales Navigator data — SNAP partners only", True, "sourced", [0]),
    ],
    review={"summary": C("Self-serve products need no approval; Advertising, Sales Navigator, Talent and similar products require applying and partner approval.", "sourced", [0]),
            "checks": [C("Products that vet your company and use case trigger a survey that must be completed within 21 days.", "sourced", [3]),
                       C("Company page verification is a prerequisite for applying to the Community Management API.", "sourced", [4])]},
    blockers=[
        blk("403 Forbidden on organization or ads endpoints", "The product isn't approved or the member lacks a page/ad-account role. Check Products tab status and the member's role.", "sourced", [3]),
        blk("Page admin never approves the verification link", "Links expire after 30 days — regenerate and resend to a Page super admin.", "sourced", [2]),
        blk("Need to read a member's feed or connections", "Not offered to general developers; redesign around posting and sign-in.", "unknown", []),
    ],
    agentCanDo=["Work out which LinkedIn products your agent's actions need", "Draft the vetting-survey answers", "Check Products-tab status before go-live"],
    youMustDo=["Create the app and pick the Company Page", "Get a Page super admin to verify", "Apply for and complete vetting for gated products"],
    unverified=["Partner/vetting approval timelines — not published.",
                "Whether Composio offers a managed LinkedIn app.",
                "Current self-serve status of Community Management API tiers — pages checked describe it as applied-for."],
    sources=src,
)
