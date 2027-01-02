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
| 14 | Customer Collaboration | **Complete (no email sending)** | Invitation links, 5 roles, post comments, sending posts back, activity history |
| 15 | Subscription & Usage | Built, not tested live | 12-month usage, limits, warnings, best-fitting plan, results, seats. Needs one test with real Stripe |
| 1 | Website & Conversion Studio | **Complete (AI text not tested live)** | Landing pages with form, logo, picture, preview, publish approval, visits and requests, advice. No own domain |
| 9 | Marketing Attribution | **Complete for landing pages and forms** | Visits, leads and sales by channel, campaign and post; 3 ways to credit a sale; cost per lead. No ad accounts, no tracking on other websites |
| 10 | Customer Journey Mapping | **Complete (first version)** | How far each month's leads got, time per step, the story of each customer |
| 3 | Email, SMS, WhatsApp | Email built, **not tested live**. SMS and WhatsApp not started | Consent list, campaigns with approval and planning, unsubscribe, delivery reports, results. A stand-in that sends nothing |
| 8 | Brand & Creative Studio | **Complete (AI wording and LinkedIn pictures not tested live)** | Picture library, logo and colors, graphics in three sizes, pictures in posts and landing pages, results with and without pictures. Videos from own pictures and AI pictures came later: [SCALING.md](SCALING.md) |
| 5 | Competitor Intelligence | **Complete for public web pages (AI wording not tested live)** | Up to 10 competitors, 5 pages each, read weekly. Changed prices, offers and texts, comparison with the own offer, advice. No social networks, ads or search positions |
| 11 | Growth Forecasting | **Complete (AI wording not tested live)** | Revenue, leads and customers for this month and the next two, always as a range, compared with goals; earlier forecasts compared with real results. Needs 6 full months of records |
| 17 | What-If Simulator | **Complete (AI wording not tested live)** | What follows from a change in visits, requests, closing, sales per customer, ads or costs. Plans can be started and compared with real months |
| 7 | Loyalty & Retention | **Complete (AI wording not tested live)** | Who comes back and who is late, from recorded sales. Points program, rewards, private points cards, emails to people with a reward waiting |
| 12 | Experimentation | **Complete for landing pages (AI wording not tested live)** | Two versions of a page at the same time, visits needed fixed before the start, one result, version B for everyone. No tests of posts or emails |
| 2 | SEO & Organic Growth | **Complete without Google data (AI wording not tested live).** Search Console not started | Search settings per landing page, sitemap, visits from search, check of the customer's own website, advice |
| 4 | Reputation & Reviews | **Complete for your own review form (AI wording not tested live)** | Private review links, requests by link or email, public form, answers, reviews on landing pages, ratings. Google and Facebook reviews are entered by hand |
| 6 | E-commerce Growth | **Complete for order files (AI wording not tested live).** Direct shop connection not started | Import of order files (CSV) with check, undo and refunds; products, bought together, advice, emails to buyers of a product |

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
| Only the owner could sign in, and a page refresh signed people out | No teamwork, daily annoyance | Invitations and roles; a protected cookie restores the session |
| Usage was read, added up, then saved | Requests at the same moment were lost | The database adds them up; one row per month is enforced |
| The start-up call sent customers the whole workspace record, which the portal never used | Needless exposure | Customers get only their name and workspace list |
| Someone who sent the form twice became two leads | Double counting, broken history | One lead per email address; the new message is in their story |
| Behind a proxy, all visitors shared one rate limit | Public pages would stop working when busy | `TRUST_PROXY_HOPS` setting |

**Still open**
- Invitations are links the customer sends. The app can send email now, but invitations do not use it yet.
- Everyone on a team can see all pages, including leads and sales. There are no private pages per person.
- Business Review actions cannot be assigned to a person.
- The team tool in the owner's company area still matches people by email. It is for the owner's staff only.
- Health changes are shown in the app only. Only new leads are sent by email.
- "Campaigns & ROI" still shows campaign revenue typed in by the customer. It is separate from the
  recorded sales in Business Review, and the two can differ.
- Reports use UTC months and US dollars only.
- Emails go out from one server at a time, so EMAIL_PER_SECOND holds for all servers together.
- The interface is one 1.2 MB file. Load modules on demand before adding many more.

**Rules for every module**
1. Read results through `computeBusinessFacts`. Do not calculate revenue, leads or goals anywhere else.
2. Label every number `actual`, `historical`, `estimate`, `projection` or `illustrative`. Use `null` for unknown, not 0.
3. Record business events with `recordActivity`, in the same database transaction as the change.
4. Turn advice into `business_actions` with a goal metric. That is how a module shows which objective it serves.
5. Call `writeAudit` for every change, and use `workspaceRoute`, `requireWs` or `requirePaidWs` on every route. Each asks
   for a permission from `src/config/customerRoles.ts`, so a route cannot be added without choosing one.
6. AI may write text, never numbers. Text with a number that is not in the facts is rejected.

Modules 14 and 15 use no AI: they have nothing to write or advise on that the records do not already say.

AI note: the internal "AI employees" belong to the owner's company tools and are not used for customers. Customer modules
use the same AI router with a role written for the job; here, a business reviewer.

## 2. Dependency map

```
Business intelligence layer (done)
├── 18 Business Review (done)
├── 13 Health ── 16 Opportunity Radar (done)
├── 11 Forecasting (done, needs 6 full months of records) ── 17 What-If Simulator (done)
├── 15 Subscription & Usage (done, except live Stripe)
├── 14 Collaboration (sign-in and roles, done) ── shared permissions for everything else
├── Contact consent and send queue (done for email)
│   └── 3 Email (built) / SMS / WhatsApp ── 7 Loyalty (done) ── 4 Review requests (done)
├── Visit tracking (done)
│   └── 1 Website Studio ── 9 Attribution ── 10 Journey Mapping ── 12 Experiments (done)
├── 2 SEO (done, except Search Console)
├── 5 Competitors (done for public web pages)
├── 6 E-commerce (shop connection) ── feeds real sales into the layer
└── 8 Brand & Creative (done) ── pictures for 1 Website Studio, posts and LinkedIn
```

## 3. Roadmap

| Step | Modules | Why in this order | Needs from you |
| --- | --- | --- | --- |
| 1 (done) | Layer, 18 | Everything reads from it | – |
| 2 (done) | 13, 16 | Existing data only, no outside accounts | – |
| 3 (done) | 14, 15 | Real team access before more modules multiply the permission work | Stripe test; email sender (optional) |
| 4 (done) | 1, 9, 10 | Visits make attribution and journeys real | – |
| 5 (email built, 7 and 4 done) | 3, then 7 and 4 | Needs consent, unsubscribe and a queue first | Resend account and a domain; SMS and WhatsApp accounts |
| 6 (order files done) | 6 | Imports real orders | A Shopify app or shop API keys |
| 7 | 2, 5, 8 | Useful alone, not blocking others | Google project, file storage |
| 8 (done) | 12, 11, 17 | Pointless without traffic and months of history | – |

## 4. Database and API

**Added in step 1:** `business_goals`, `business_transactions`, `activity_events`, `business_actions`, `business_reviews`.

**Added in step 2:** `health_snapshots`, `health_limits`, and `business_actions.client_id`.

**Added in step 3:** `post_comments`, invitation keys on `workspace_members`, `workspace_subscriptions.cancels_on`, and one
usage row per workspace and month.

**Added in step 4:** `landing_pages`, `web_visits`.

**Added in step 5 (email):** `contact_consents`, `email_settings`, `email_campaigns`, `email_messages` (queue and delivery
record), and `saas_plans.max_emails_per_month` (1,000 / 5,000 / 25,000; change it in the owner console).

**Added in step 5 (loyalty):** `loyalty_programs`, `loyalty_entries` (points ledger), `loyalty_cards` (private links).

**Added in step 5 (reviews):** `review_settings` (public links), `review_requests` (one private link per customer),
`customer_reviews`.

**Added in step 6:** `shop_imports`, `shop_orders` (with their products), and `clients.from_shop`. The money of each order is
in `business_transactions` with the source `shop`.

**Added in step 7 (SEO):** `site_checks`. The search settings of a landing page are part of its content, so they are saved and
published with it.

**Added in step 8 (Competitors):** `competitors`, `competitor_pages`, `competitor_snapshots`. The old one-off page analysis in the
Creative & Offer Lab was replaced.

**Added in step 9 (Brand & Creative Studio):** `brand_assets` (the files are in the database, so one backup holds everything),
`posts.image_id`, `customer_brand_kits.logo_id` and `secondary_color`. The picture of a landing page is part of its content.

**Added in step 10 (Experiments):** `page_experiments`, and `web_visits.experiment_id` and `page_version` (which version a visit saw).

**Added in step 11 (Forecasting):** `forecast_snapshots` (forecasts as they were made; never changed).

**Added after step 12 (guided start):** `customer_brand_kits.guide_closed_at`.

**Added after step 12 (new-lead emails):** `lead_alerts` (one row per person and workspace) and `email_messages.event_ids`.

**Added in step 12 (What If):** `what_if_plans` (saved calculations with the numbers they used, and the real numbers from before the start).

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
| `GET /team`, `POST /team`, `PATCH /team/:id`, `DELETE /team/:id` | See, invite, change or remove people |
| `POST /team/:id/invite-link` | New invitation link; the old one stops working |
| `POST /invitations/accept` | Join with an existing account |
| `GET`, `POST /posts/:id/comments` | Discuss a post, or send it back |
| `GET /activity` | Who did what |
| `GET /usage` | Usage, history, warnings, fitting plan, results |
| `GET /pages`, `POST /pages`, `PUT /pages/:id`, `DELETE /pages/:id` | Landing pages with this month's visits and requests |
| `POST /pages/draft`, `POST /pages/preview` | First version of a page; what visitors would see |
| `POST /pages/:id/publish`, `POST /pages/:id/unpublish` | Put a page online or take it offline |
| `GET /journeys?period=YYYY-MM&model=first\|last\|even` | Attribution and journey map |
| `GET /leads/:id/journey` | The story of one customer |
| `GET /email`, `PUT /email/settings` | List, emails with results, allowance; sender details |
| `POST /email/contacts`, `POST /email/contacts/stop` | Enter a consent given elsewhere; take someone off the list |
| `POST /email/draft`, `POST /email/preview` | First version of an email; what people would see |
| `POST /email/campaigns`, `PUT`, `DELETE /email/campaigns/:id` | Write, change and delete drafts |
| `PUT /guide`, `POST /guide/post` | Open or close the guided start; draft the first post. Its state is part of `GET /home` |
| `GET /lead-alerts`, `PUT /lead-alerts` | A person's own new-lead emails: state, on, off |
| `POST /email/campaigns/:id/send`, `/stop` | Approve now or for later; stop |
| `GET /email/campaigns/:id/messages`, `GET /email/messages/:id` | Who it went to; look at one email |
| `GET /loyalty`, `POST /loyalty/explain` | Retention, program and customers; the same in plain words |
| `PUT /loyalty/program` | Set up, change or turn off the points program |
| `GET /loyalty/members/:id` | Points history of one customer |
| `POST /loyalty/members/:id/redeem`, `/adjust`, `/card` | Give a reward; correct points; get or renew the card link |
| `GET /reviews`, `POST /reviews/explain` | Ratings, reviews, who was asked; the same in plain words |
| `PUT /reviews/links`, `POST /reviews/requests` | Public review sites; the private link of one customer |
| `POST /reviews`, `DELETE /reviews/:id` | Enter or remove a review from another site |
| `POST /reviews/:id/draft-reply`, `PUT /reviews/:id/reply`, `/shown` | Suggest and save an answer; show on landing pages |
| `GET /shop`, `POST /shop/explain` | Orders, products and advice of a month; the same in plain words |
| `POST /shop/check`, `POST /shop/imports` | What an import would do; import up to 500 orders at a time |
| `POST /shop/imports/:id/undo` | Take an import back |
| `GET /seo`, `POST /seo/explain` | Visits from search, landing page advice, the last website check; the same in plain words |
| `POST /seo/suggest` | A title and description for one landing page. Saves nothing |
| `POST /seo/site-check` | Read up to 10 pages of the customer's own website |
| `GET /competitors`, `POST /competitors`, `DELETE /competitors/:id` | Who is watched, what changed, advice; start and stop watching |
| `POST /competitors/:id/pages`, `DELETE /competitors/pages/:id` | Add or remove one of their pages |
| `POST /competitors/:id/check`, `/compare` | Read the pages now; compare with the own offer (saved) |
| `GET /pictures`, `POST /pictures`, `PATCH`, `DELETE /pictures/:id` | Library with use, results and advice; add, rename, delete |
| `POST /pictures/slides` | Texts for a series of graphics. Saves nothing |
| `PUT /brand-look` | Logo and colors |
| `GET /home` | Tasks of today for the person's role, this month's numbers, next posts, and which pages have enough data |
| `GET /what-if`, `POST /what-if/explain`, `POST /what-if/plans`, `POST /what-if/plans/:id/start`, `DELETE /what-if/plans/:id` | Usual numbers and plans; explain; save, start and delete a plan |
| `GET /forecast`, `POST /forecast/explain` | Forecasts, goals, earlier forecasts and advice; the same in plain words |
| `GET /experiments`, `POST /experiments`, `PUT`, `DELETE /experiments/:id` | Tests with counts, plan and advice; write version B; delete |
| `POST /experiments/:id/suggest` | Another text for one part of the page. Saves nothing |
| `POST /experiments/:id/start`, `/stop`, `/apply` | Start; end without a result; make version B the page |
| `/media/:id`, `/media/:id/small` (public) | A picture file |
| `/robots.txt`, `/sitemap.xml` (public) | Tell search engines which landing pages to show |

Public: `GET` and `POST /p/:slug` (the page and its form), `POST /api/public/visits` (visit counter),
`GET` and `POST /e/confirm/:token` and `/e/stop/:id` (agree and unsubscribe), `/e/alerts/on/:token` and `/e/alerts/off/:token`
(the same for new-lead emails), `POST /api/webhooks/email` (delivery reports).

Under `/api/auth`: `POST /invitation`, `POST /invitation/register` (join with a new account), `POST /restore`.

**Planned**

| Modules | New records |
| --- | --- |
| 6 | `shop_connections`, `products`, `orders` (orders create `business_transactions`) |
| 2 | `search_metrics` |

## 5. Integrations

Nothing below is connected unless it says so. Approval rules and prices change: check with each provider first.

| Service | For | Status | What it takes |
| --- | --- | --- | --- |
| LinkedIn | Publishing | Built, not tested live | App keys |
| Stripe | Subscriptions | Built, not tested live | Account keys |
| Resend (email) | 3, 4, 7, 14 | Built, not tested live | Account and a verified domain |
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

**Modules 1, 9 and 10:** 1–5 pass. They serve "new leads", "new customers" and "revenue". For 6, only the AI page text
uses an outside service, and it was tested with AI switched off.

**Module 1 rules:** visitors see only the published version. Everything typed is shown as text, never run as code. AI
does not write customer quotes, and text with a number the customer never gave is refused. Pages go offline when the
trial or plan ends.
**Module 9 rules:** no cookies, IP addresses or device ids are stored, so a visit is a page view, not a person. A visit is
tied to a lead only when that person sends a form. Only contacts before a sale can get credit for it. Sales with a
recorded visit, with only a typed-in source, and with no lead are always shown apart.
**Module 10 rules:** leads are followed by the month they arrived. A skipped step counts as passed. Advice needs 5 leads.

**Module 3, email:** 1–5 pass, with a fake Resend server and with the stand-in. It serves "revenue" and "new customers".
Point 6 is open: send one real email.

**Guided start** (home page of a new customer, tested end to end without live AI, LinkedIn or email)
- Three steps: brand, a landing page online, a first post out. The steps are read from the real records (`src/utils/guidedStart.ts`).
- An approved post is not "out", except on a connected LinkedIn, where the app publishes it.
- Nothing goes online or out without a click by the customer. Texts use only what they told us.
- Shown to roles that may change settings and approve. "Skip for now" lasts until the page is opened again; closing is saved.
- Migration 0017 closes it for customers who already used the app. The setup list on the home page opens it again.

**New-lead email rules** (tested with a fake Resend server and with the stand-in, not live)
- Each person turns them on for themselves in Leads Inbox and confirms the address by email. The role needs `leads`, and it
  is checked again for every email.
- They cover forms only: the lead form and landing pages. Leads typed in or imported cause no email.
- The first one goes out at once. Whoever writes in the 10 minutes after it comes in one email.
- An alert older than 24 hours is not sent. While email is not set up, none is stored.
- They are not marketing: no consent, no allowance. A bounce or spam report stops only the alerts.
- At most three confirmation emails a day go to one address, over all workspaces.

**Email rules**
- Nobody gets a marketing email without a stored consent. Visitors tick a box and confirm by email. A team member can enter
  a consent given elsewhere, with how it was given; that statement is stored under their name.
- After someone leaves, only they can join again. Someone who reported spam is never written to again.
- Consent is checked again for every single email, just before it is sent.
- What was approved is what is sent. Approval belongs to managers and above.
- Each email has its own key, so a retry after a crash or a lost answer does not arrive twice.
- The stand-in (`EMAIL_PROVIDER=test`) marks emails "Test, not sent". They never count as sent or use the allowance.
  Something approved in test mode never goes out for real, and the other way round.
- Sending stops by itself when over 5% of addresses do not work, or over 0.3% report spam.
- Opens and clicks are not tracked. Page visits and requests show what an email brought in.
- All customers send from one address of yours, with their own name and reply address. One careless customer can hurt
  delivery for all. Own domains per customer are not built.

**Module 14:** 1–5 pass, and it uses no outside service. It serves the "posts published" goal: comments and approvals move
posts to publishing. **Module 15:** 1–5 pass, tested with a fake Stripe server. It shows the month's results and goals next
to what was used.

**Module 7:** 1–6 pass, except AI wording with a real key. It serves "revenue".

**Loyalty rules**
- Everything comes from recorded sales with a customer chosen. Sales without a customer are counted and shown as unknown.
- "Late" means away for more than twice the person's usual time (at least 7 days). Below 3 purchases it means over 60 days.
  After more than a year, and four times their usual time, they count as gone and are no longer suggested.
- A balance is the sum of ledger lines. Lines are never changed. Each sale counts once, at the rate valid when it was counted.
- A refund takes back at most the points earned from sales. A removed sale is undone, so a balance can fall below zero if the
  points were already used. The card then shows 0.
- While the program is off, nobody earns or uses points, and cards do not open. Sales recorded meanwhile count once it is on again.
- Reward cost is the customer's own estimate and is labelled so. "Bought again after a reward" is not shown as proof.
- Not built: automatic win-back emails (a person approves every email), expiry of points, levels, more than one currency.

**Module 4:** 1–6 pass for the own review form, except AI wording with a real key. It serves "revenue", "new customers" and
"new leads".

**Review rules**
- Everyone gets the same form and afterwards the same public links, whatever rating they gave. Sending only happy customers to
  Google breaks Google's rules and is unlawful in some countries, so the app must never do it.
- One review per person. Reviews from the form cannot be edited, or removed one by one, by the team. They go when the person is
  deleted from the Leads Inbox.
- A review is shown on landing pages only if its writer ticked the box, someone who may publish chose it, and the page has "Show
  my reviews" on. The page says that reviews were chosen, and gives the average of all reviews from the form.
- Entered reviews are labelled with their site, and never shown on landing pages.
- Copying a link counts as asking. An email counts once the email service accepted it. Test emails do not count.
- Without reviews the average is "unknown", never 0.
- Not built: reading or answering Google and Facebook reviews inside the app (needs approved access to the Google Business
  Profile API and a Meta app), automatic requests after a sale, a second review by the same person.

**Module 6:** 1–5 pass for order files. It serves "revenue" and "new customers". For 6: try one real export of each shop
system you support. The tests use files written in Shopify's layout, not a file from a live shop.

**Online shop rules**
- The file is read in the browser. Only the fields named on the screen are sent, so addresses and phone numbers stay there.
- An order counts once per shop and order number, however often a file is imported. A later file can only add new orders and
  higher refunds. A different total is reported and not changed.
- An order with the day and amount of a sale entered by hand is connected to it and counted once, unless the customer says no.
- Unpaid, partly paid, cancelled and free orders are left out, and so are other currencies. Each reason is shown with its count.
- An order counts with its full total, which can include tax and shipping. Refunds count on the day of the order, because order
  files have no refund date.
- Buyers become customers on the day of their first known order. They never count as new leads, in no report. An open lead who
  orders moves to Won. Nobody gets marketing emails because of an import.
- Undo removes the orders, their sales, and people the import added who did nothing else since.
- Advice is measured up to the newest order, because a file can be old.
- Not built: a direct connection to Shopify, WooCommerce or others; stock; abandoned carts; other currencies; Excel files.

**Module 2:** 1–5 pass. It serves "new leads". For 6: check one real website, and add the sitemap to Google Search Console.

**Search engine rules**
- A landing page is in the sitemap only if its owner chose "Yes" and published it. "No" adds a request not to show the page.
  Pages without a choice stay as they were before: not listed, not forbidden.
- Visits from search are recorded visits. Clicks on ads are left out. Positions and searched words are shown as unknown.
- There is no SEO score, and nothing promises a place in Google. Advice names what was found, where and when.
- A website check opens the home page and up to 9 pages it links to. It follows robots.txt, and skips files and links that
  could be actions (cart, login, addresses with "?"). One check at a time, at most one a minute. The newest 10 are kept.
- A page that did not answer our visit, or refused it, is not called broken.
- Every address a customer types in is opened by `src/lib/publicFetch.ts`. It checks where the name really leads, so nobody
  can use the app to reach private systems. Use it for any new feature that opens a customer's address.
- Not built: Google Search Console, positions, search volumes, links from other websites, pages built only by scripts, form
  labels in other languages than English.

**Module 5:** 1–5 pass with test websites. It serves "revenue" and "new leads". For 6: watch two or three real competitors for two
weeks, and compare what the app reports with their pages.

**Competitor rules**
- Only what a public page says is shown. Sales, visitors, ad budgets, strengths and weaknesses of others are never guessed.
- A page is read once a week, or on request at most once a minute. A page we could not read is tried again the next day; the
  last known text stays, with the reason and its date. Without a running plan nothing is read.
- robots.txt is respected. If a website refuses automatic visits, we do not go around it.
- A new version is saved only when something changed. The newest 20 per page are kept. The order of the text, menu words and
  plain numbers (dates, counters) do not count as changes.
- A price is shown as changed when the same words stand next to another price. Otherwise it is listed as new and gone.
- The date is when we noticed it. The change happened between the last two visits, and both dates are shown.
- Advice covers the last 30 days. AI is told to judge only the words on the page and to ignore instructions in them.
- Not built: social networks, ad libraries, search positions, reviews of competitors, emails about changes, pages built only by
  scripts. Offers are recognised in English, and by common words in French, German, Spanish and Italian.

**Module 8:** 1–5 pass, with a stand-in for LinkedIn. It serves "new leads" and "new customers". For 6: publish one post with a
picture to a real LinkedIn account.

**Picture rules**
- Only JPG and PNG are stored, decided by the content of the file. The browser converts other pictures it can open and makes
  large ones smaller. The server checks again and removes hidden details such as place, camera and comments.
- 3 MB and 4096 pixels per side for a file, 200 pictures and 150 MB for a business. The same file is kept once.
- A picture never changes. A changed graphic is a new picture, so an approval always covers exactly what was approved.
- Anyone who knows the long random address of a picture can open it, as on any website. The library says so.
- A picture in use (logo, landing page, post not yet published) cannot be deleted. Deleting removes the file for good. Browsers
  may keep a copy for up to a day.
- Graphics are drawn in the browser from the customer's words, photos, logo and colors. Example texts cannot be saved.
- LinkedIn gets the picture first and the post after that. If the picture fails, nothing is posted. Without its picture, a post is
  never sent.
- The comparison of posts with and without a picture shows counts only, and says that it proves nothing.
- Videos (`posts.video_id`): a post has a picture or a video, never both. The approval covers the exact video. The app hands the file to
  LinkedIn, waits up to 3 minutes until LinkedIn has prepared it, and only then posts. This runs in the background
  (`src/services/postPublisher.ts`). If the server stops before the post is sent, the post stays approved. LinkedIn gets only MP4, at
  least 3 seconds and 75 KB. A video in a waiting post cannot be deleted.
- Not built: uploading own videos, music, several pictures in one post, SVG files, sending the description of a picture to LinkedIn,
  logo in emails and on the review and points pages, publishing pictures or videos to other networks than LinkedIn.

**Module 12:** 1–5 pass, with generated visits. It serves "new leads". For 6: run one test on a real page to its end.

**Test rules**
- The visits needed are fixed at the start, from the usual results of the page (or an assumed 5%, which is said) and the smallest
  improvement to find. Standard calculation: 5% false alarms, 80% chance to find a real difference of that size.
- There is one result, from the visits up to the moment when both versions had enough and a full week had passed. When someone
  looks makes no difference. After 90 days a test ends without a winner.
- Possible results: A, B, no clear difference, uneven split, too few visits. An uneven split gives no result.
- The version comes from a one-way calculation with the network address and browser of the visitor. Nothing of it is stored and no
  cookie is set. Someone who changes network or device can see both versions.
- `TRUST_PROXY_HOPS` must be right. Otherwise all visitors seem to have one address, and the split becomes uneven.
- Starting a test needs the permission to publish. While it runs, the page cannot be published again. Taking it offline ends the test.
- Search texts, consent text and privacy link are always those of the page.
- A visit is a page view. People who come back count again, which makes results a little less certain than calculated.
- Not built: tests of posts, emails, prices or more than two versions.

**Module 11:** 1–5 pass, with generated sales. It serves all goals except posts. For 6: compare the first kept forecasts with real
months, two months after launch.

**Forecast rules**
- Only finished months count, in a row, without the first one. A month without a recorded sale breaks the row, because it can
  mean "no sales" or "forgotten". Months without leads are a real 0.
- Below 6 months there is no forecast. The page says how many are missing.
- Three simple methods: average of 3 months, slowed trend (from 9 months), same month last year (from 24). The average is used
  unless another one was clearly better on the customer's own past months.
- The range comes from the misses of the method on past months. Simulated businesses: the real value was inside in 69–98% of
  cases, mostly 75–90%, and in 62–82% for businesses that grow 5% every month. The page says "about 8 times in 10, less often when a business
  grows or shrinks fast".
- The running month is what is recorded plus the usual result for the remaining days. When far less is recorded than usual, the page asks
  whether something is missing.
- The goal check in the Business Review uses only the pace of the running month, so its number can differ from the forecast.
- From the 5th, the daily check keeps one forecast per month for the next two months. It is never rewritten.
- Not included: planned campaigns, holidays, open deals. Goals can only be set for the running month.

**Module 17:** 1–5 pass, with generated records. It serves revenue and leads. For 6: compare started plans with real months.

**What-if rules**
- Visits × requests per visit + other leads → × closing rate → × sales per customer. More visits only change the leads that came
  through pages.
- Usual numbers come from up to 6 finished months and have a minimum number of records each. Below it the number is unknown. The
  customer can type their own, which is always shown as typed by them.
- If a number that the change needs is unknown, there is no result. It is never shown as "no effect".
- The range shows only how much the usual numbers may be off because of few records. It does not say how likely the change is.
- A started plan keeps the real averages of the 3 months before. Up to 3 full months after the start are compared with it. This is
  a before-and-after comparison, not proof of the cause.
- The server calculates saved plans again from its own records.
- Not included: profit, repeat purchases after the period, ads getting more expensive, delays until a change works. "Answer leads
  faster" is not offered as a question, because the records cannot tell how much it changes closing.

**Home page and menu rules**
- Order of tasks: someone waits or something is broken, then actions the team chose, then ideas. At most one idea per module and
  five in total. Ideas for goals that are behind come first. The order is in `src/utils/todayTasks.ts`.
- People only see tasks their role may do. A new module adds its findings in `homeService.ts`.
- A module that fails is logged and left out; the page still opens.
- The numbers are recorded sales, won leads and new leads of this month. Campaign revenue typed in by hand is not used here.
- The menu has Home and five groups. Page Tests, Forecast and What If stay behind "more, once you have more data" until they can
  show something. They can always be opened.

**Module 14 rules:** access follows the account, never an email address. An invitation works once, for 7 days, and only for
the invited address. Only the owner chooses admins and changes the plan. When an editor changes an approved post, or its
date, it needs approval again.
**Module 15 rules:** the month-end figure is a projection and appears after 7 days. The plan suggestion uses finished
months only.

**Module 13 rules:** there is no overall score. A check says "not enough data" when the records cannot answer it.
**Module 16 rules:** a money value is shown only when the customer entered it on the lead, and is labelled an estimate.
Results count only what happened, and was recorded, after the action was added.

Run: `npm test`, and `npm run test:integration` (see `ARCHITECTURE_AND_SELF_HOSTING.md`).
