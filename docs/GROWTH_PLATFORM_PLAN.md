# SOCIALIZ customer platform: audit, plan and status

Status words used here:
- **Complete**: the real customer workflow passed end-to-end tests.
- **Partial**: something useful exists, but the module's workflow is not finished.
- **Not started**: nothing a customer can use.

## Status

| # | Module | Status | What exists today |
| --- | --- | --- | --- |
| – | Business intelligence layer | **Complete (first version)** | Goals, sales, events, actions, periods, data labels, source list |
| 18 | Monthly Executive Business Review | **Complete (AI wording not tested live)** | Goals, actual results, actions, written review |
| 13 | Business Health Monitoring | **Complete (AI wording not tested live)** | 7 checks with evidence, saved daily, own limits, change history. No email alerts |
| 16 | Growth Opportunity Radar | **Complete (AI wording not tested live)** | 6 kinds of opportunity, message drafts, actions with later results |
| 15 | Subscription & Usage | Partial | Stripe checkout, plan change, quotas. Not tested with real Stripe. No usage history |
| 8 | Brand & Creative Studio | Partial | Brand kit, post studio, carousel export, storyboards. No asset library |
| 5 | Competitor Intelligence | Partial | One-off page analysis. Nothing is saved or tracked |
| 9 | Marketing Attribution | Partial | UTM links, lead source, sales by source. No website tracking |
| 14 | Customer Collaboration | Partial | Public approval link. Teammates cannot sign in |
| 11 | Growth Forecasting | Not started | Only a month-end projection per goal |
| 17 | What-If Simulator | Not started | – |
| 7 | Loyalty & Retention | Not started | – |
| 10 | Customer Journey Mapping | Not started | Lead stage changes are now recorded |
| 12 | Experimentation | Not started | – |
| 1 | Website & Conversion Studio | Not started | Public lead form only |
| 2 | SEO & Organic Growth | Not started | – |
| 3 | Email, SMS, WhatsApp | Not started | AI drafts follow-up text; nothing is sent |
| 4 | Reputation & Reviews | Not started | – |
| 6 | E-commerce Growth | Not started | – |

## 1. Architecture assessment

**Reusable:** workspace isolation, audit log, AI router with credits and limits, brand kit, leads (`clients`), campaign
spend (`customer_campaign_metrics`), posts and publishing, encrypted token storage (`social_connections`), live updates,
signed webhooks.

**Problems found, and what was done**

| Finding | Effect | Result |
| --- | --- | --- |
| No record of sales. Revenue was typed into campaign rows | Every revenue figure was a claim | `business_transactions` is now the only source of actual revenue |
| Lead stage changes had no date | "Customers won this month" could not be answered | `activity_events` records each change |
| Winning the same lead twice counted it twice | Inflated revenue | One first sale per lead, enforced by the database |
| `objectives` holds a typed-in percentage | Cannot measure anything | `business_goals` measures against records |
| No migrations, only `db:push` | Risky once customers have data | `migrations/` and `npm run db:migrate` |
| Access checks lived inside one 1,650-line file | Each new module would copy them | Shared `workspaceGuards.ts` |

**Still open**
- Only the workspace owner can sign in. Real shared permissions need module 14.
- Refreshing the page signs people out, because the session is kept only in memory. Fix this with module 14.
- Health changes are shown in the app only. Email alerts need an email sender.
- "Campaigns & ROI" and "Today's Growth" still show campaign revenue typed in by the customer. It is separate from the
  recorded sales in Business Review, and the two can differ.
- Reports use UTC months and US dollars only.
- One server process, with scheduling and limits in memory. Sending messages at volume needs a real job queue first.
- The interface is one 1.2 MB file. Load modules on demand before adding many more.

**Rules for every module**
1. Read results through `computeBusinessFacts`. Do not calculate revenue, leads or goals anywhere else.
2. Label every number `actual`, `historical`, `estimate`, `projection` or `illustrative`. Use `null` for unknown, not 0.
3. Record business events with `recordActivity`, in the same database transaction as the change.
4. Turn advice into `business_actions` with a goal metric. That is how a module shows which objective it serves.
5. Call `writeAudit` for every change, and use `requireWs` / `requirePaidWs` on every route.
6. AI may write text, never numbers. Text with a number that is not in the facts is rejected.

AI note: the internal "AI employees" belong to the owner's company tools and are not used for customers. Customer modules
use the same AI router with a role written for the job; here, a business reviewer.

## 2. Dependency map

```
Business intelligence layer (done)
├── 18 Business Review (done)
├── 13 Health ── 16 Opportunity Radar (done)
├── 11 Forecasting (needs about 6 months of data) ── 17 What-If Simulator
├── 15 Subscription & Usage
├── 14 Collaboration (sign-in and roles) ── shared permissions for everything else
├── Contact consent and job queue
│   └── 3 Email / SMS / WhatsApp ── 7 Loyalty ── 4 Review requests
├── Website event tracking
│   └── 1 Website Studio ── 9 Attribution ── 10 Journey Mapping ── 12 Experiments
├── 2 SEO (site checks, then Search Console)
├── 5 Competitors (saved history)
├── 6 E-commerce (shop connection) ── feeds real sales into the layer
└── 8 Brand & Creative (file storage)
```

## 3. Roadmap

| Step | Modules | Why in this order | Needs from you |
| --- | --- | --- | --- |
| 1 (done) | Layer, 18 | Everything reads from it | – |
| 2 (done) | 13, 16 | Existing data only, no outside accounts | – |
| 3 | 14, 15 | Real team access before more modules multiply the permission work | Email sender, Stripe |
| 4 | 1, 9, 10 | Website events make attribution and journeys real | Domain for hosted pages |
| 5 | 3, then 7 and 4 | Needs consent, unsubscribe and a queue first | Email, SMS and WhatsApp accounts |
| 6 | 6 | Imports real orders | A Shopify app or shop API keys |
| 7 | 2, 5, 8 | Useful alone, not blocking others | Google project, file storage |
| 8 | 12, 11, 17 | Pointless without traffic and months of history | – |

## 4. Database and API

**Added in step 1:** `business_goals`, `business_transactions`, `activity_events`, `business_actions`, `business_reviews`.

**Added in step 2:** `health_snapshots`, `health_limits`, and `business_actions.client_id`.

| Route (all under `/api/customer`) | Purpose |
| --- | --- |
| `GET /intelligence?period=YYYY-MM` | Metrics, goals, sources, findings, actions, review |
| `PUT /goals`, `DELETE /goals/:id` | Set or remove a goal for the current month |
| `POST /transactions`, `DELETE /transactions/:id` | Record a sale or refund; remove it (kept as voided) |
| `POST /actions`, `PATCH /actions/:id` | Accept a suggestion; mark it done or dismissed |
| `POST /reviews/generate` | Write and save the month's review |
| `GET /health`, `PUT /health/limits` | Current checks and recent changes; set the limits |
| `POST /health/explain` | Explain the checks in plain words |
| `GET /radar` | Opportunities, and accepted ones with what happened next |

**Planned**

| Modules | New records |
| --- | --- |
| 14 | invitations; membership checks in `verifyWorkspaceAccess` |
| 1, 9, 10, 12 | `pages`, `web_events`, `touchpoints`, `experiments`, `experiment_assignments` |
| 3, 4, 7 | `contact_consents`, `segments`, `messages`, `message_events`, `reviews`, `loyalty_accounts` |
| 6 | `shop_connections`, `products`, `orders` (orders create `business_transactions`) |
| 2, 5, 8 | `site_audits`, `search_metrics`, `competitors`, `competitor_snapshots`, `brand_assets` |

## 5. Integrations

Nothing below is connected unless it says so. Approval rules and prices change: check with each provider first.

| Service | For | Status | What it takes |
| --- | --- | --- | --- |
| LinkedIn | Publishing | Built, not tested live | App keys |
| Stripe | Subscriptions | Built, not tested live | Account keys |
| Email sender (for example Amazon SES, Postmark) | 3, 4, 7, 14 | Not started | Account and a verified domain |
| SMS (for example Twilio) | 3 | Not started | Account; sender registration in many countries |
| WhatsApp Business Platform | 3 | Not started | Meta business verification, approved templates |
| Google Search Console / Analytics | 2, 9 | Not started | Google app review |
| Google Business Profile | 4 | Not started | API access request |
| Meta and Google Ads | 9 | Not started | App review; developer token for Google |
| Shopify / WooCommerce | 6 | Not started | App, or keys from each shop |
| File storage (S3 or compatible) | 8, 1 | Not started | Bucket |

## 6. Testing and acceptance

A module is **Complete** only when all of these are true:
1. An end-to-end test drives the real server and database through the customer's workflow.
2. Tests cover empty data, bad input, another customer's workspace, repeated clicks and an expired plan where relevant.
3. Loading, error, empty and success states were checked in a browser, also at phone width.
4. A migration upgrades an existing database with no difference from `schema.ts`.
5. It improves at least one goal metric through a recorded action or result.
6. Any outside service was tried once with a real account. Until then the status is "built, not tested live".

**Modules 13, 16 and 18:** 1–5 pass. For 6, they were tested with AI switched off, where the text is built from records or
a template. Try each once with a real AI key.

**Module 13 rules:** there is no overall score. A check says "not enough data" when the records cannot answer it.
**Module 16 rules:** a money value is shown only when the customer entered it on the lead, and is labelled an estimate.
Results count only what happened, and was recorded, after the action was added.

Run: `npm test`, and `npm run test:integration` (see `ARCHITECTURE_AND_SELF_HOSTING.md`).
