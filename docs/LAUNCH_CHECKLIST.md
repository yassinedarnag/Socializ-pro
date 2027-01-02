# Launch checklist: first 5–10 customers

The product is the customer marketing portal: sign up → pay → generate a post → approve it → publish it to LinkedIn, Facebook or Instagram.
Podcasts, 3D generation, the AI council, model training and HR are switched off by `LABS_ENABLED` in
`src/config/features.ts`. Leave them off until real customers ask for them.

**Putting the app online for the first time? Follow [GO_LIVE.md](GO_LIVE.md).** It covers sections 1–4 here in more detail.

## 1. Update the database

Back up first, then run `npm run db:migrate`. It only adds columns and tables. For a new, empty database, run
`npm run db:setup`, which creates everything.

## 2. Create the owner account

- Password account: set `OWNER_SETUP_TOKEN`, open `APP_URL/?setup=owner`, then remove the token.
- Google account: put its email in `OWNER_EMAILS`. **Without this, your Google login is a normal customer.**

## 3. Payments (Stripe)

1. Check that Stripe supports your country and business type. If not, payments need a different provider.
2. In a Stripe **test mode** account, copy the secret key into `STRIPE_SECRET_KEY`.
3. Add a webhook endpoint `APP_URL/api/webhooks/stripe` for `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`.
   Copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Turn on the customer portal in Stripe's billing settings. Allow card updates and cancelling. Turn **off** plan changes
   there: customers change plan inside the app.
5. Check the plan prices and feature lists in the owner console. Prices are charged in USD. If your database already
   has plans, remove promises that are not true yet: several channels, team seats, role permissions, priority routing.

## 4. LinkedIn

1. Create an app at the LinkedIn developer site. It has to be linked to a LinkedIn company page.
2. Add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn".
3. Add the redirect URL `APP_URL/return/linkedin`.
4. Set `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY` (`openssl rand -base64 32`).

What it does: posts with a text, a picture or a video on a person's own profile. No company pages.
Access lasts about 60 days, then the customer has to reconnect.

## 4b. Facebook and Instagram

Not required for a start: until Meta approves your app, only people you add to the app at Meta can connect. Steps and the
texts for the application are in [META_REVIEW.md](META_REVIEW.md).

## Email marketing (optional)

To try it without an account, set `EMAIL_PROVIDER=test`. Customers see a "Test mode" note, and nothing is sent.

To send for real:
1. Create a Resend account. Add a domain just for marketing, for example `mail.yourdomain.com`, and set the DNS records
   Resend shows you.
2. Add a webhook to `APP_URL/api/webhooks/email` for `email.delivered`, `email.bounced`, `email.complained`,
   `email.suppressed` and `email.failed`.
3. Set `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM_ADDRESS`, and leave `EMAIL_PROVIDER` empty.
   Turn off open and click tracking at Resend.
4. Check the sending limit of your Resend plan, and set `EMAIL_PER_SECOND` to match.

Rules for marketing email differ by country. Ask a lawyer which apply to you and your customers.

## 5. Test it yourself before inviting anyone

Automated tests use fake Stripe and LinkedIn servers, so these steps have to be done by hand once:

- [ ] Sign up as a new customer in a private window, and follow the guided start to the end. Then watch someone else do it
      without helping, and write down where they stop.
- [ ] Pay with a Stripe test card. The plan changes within a few seconds.
- [ ] Generate a post with AI and check the text is really AI-written (it falls back to a template if AI fails).
- [ ] Connect LinkedIn, approve the post from the approval link, publish it, open it on LinkedIn, then delete it there.
- [ ] Cancel from "Manage card, invoices or cancel". Plan & Usage shows the end date, and new posts are blocked after it.
- [ ] Publish a landing page, open it on your phone, send the form, and find yourself in Leads Inbox and Sources & Journeys.
- [ ] Loyalty: record a sale for a customer, set up a points program, open their points card on a phone, and give a reward.
- [ ] Search engines: choose "Yes" on a landing page, publish it, and find it in `APP_URL/sitemap.xml`. Check your own website once.
      Add `APP_URL` to Google Search Console and submit the sitemap there.
- [ ] What If: after the first started plans, check that "Real" fills in from the first full month.
- [ ] Forecast: two months after launch, open "Were earlier forecasts right?" for a few businesses. About 8 of 10 should be inside the range.
- [ ] Page tests: check `TRUST_PROXY_HOPS`, start a test, and open the page from a few phones and computers. Both versions must appear.
- [ ] Facebook and Instagram, with your own Page added as a tester: a text, a picture and a video to each, then a comment and a message from a second account, answered in the Message Inbox.
- [ ] Sharing: on an iPhone and an Android phone, share one post with a picture and one with a video to Instagram.
- [ ] Languages: let someone who speaks it read five AI posts in Darija, Arabic and French.
- [ ] Own videos: upload one from an iPhone and one from an Android phone, and check that they are upright and the colors look right.
- [ ] Pictures: publish one post with a picture and one with a video to a real LinkedIn account, and check that database backups still have enough room.
- [ ] Brand brain: let it read the price page of a real business, change a price there, press "Look now", and check the posts.
- [ ] Form to calendar: send the form to yourself, and time it with your real AI. It should take less than five minutes.
      Read all 30 posts: are they true, different from each other, and in the right language?
- [ ] AI on the review page: ask for "shorter", "another picture" and something silly, on a phone.
- [ ] Learning: after a few weeks with links in the posts, compare "What works" with what you see in the networks.
- [ ] Competitors: watch two real competitors for two weeks, and compare the reported changes with their pages.
- [ ] Online shop: export orders from your real shop as CSV, import them, compare one month with the shop's own report, then undo.
- [ ] Reviews: copy a review link, send a review from a phone, answer it, and show it on a landing page.
- [ ] Tick the email box on your landing page, confirm, send yourself an email, and unsubscribe. Check it is not in spam.
- [ ] New-lead emails: turn them on in Leads Inbox, confirm, and send your own form from a phone. Answer the email and check it
      goes to the lead. Press "Stop these emails" once.
- [ ] Invite a second person as editor and open the link in another browser. They can write, but not approve.
- [ ] Agency: add a client from a real website and compare the proposal with what the business says about itself.
      Send a personal review link to a friend, and let them ask for changes and approve on a phone.
- [ ] Agency address: choose a name such as `clients.your-domain.com` under Agency brand, set the TXT and CNAME records, press
      "Check now", then open the address. `deploy/Caddyfile` gets the certificate itself, and only for addresses that were proven.
      Another web server has to ask `/api/public/domain-check?domain=…` and must pass on the `Host` header.
- [ ] Switch Stripe to live keys, make one real payment with your own card, and refund it.

## 6. Before taking money

- [ ] `TRUST_PROXY_HOPS` is set (1 on Cloud Run and most hosts). Without it, all visitors share one limit and landing
      page forms can stop working when busy.
- [ ] You check from time to time what customers publish under your address, because they use your
      domain. There is no button for this yet. To take a workspace's public pages offline:
      `UPDATE workspaces SET status = 'suspended' WHERE id = '...';`
- [ ] Terms, privacy policy, refund rule and a support address are published (owner dashboard, **Legal pages**).
- [ ] The news search of the AI Autopilot uses [GDELT](https://www.gdeltproject.org/). Read its terms and check one search with
      real topics. It receives the topics of your customers, so name it in your privacy policy. `NEWS_SEARCH=off` switches
      it off; the feeds of customers go on working.
- [ ] Automatic answers write to people in the name of your customers. Say in your terms who is responsible for them.
- [ ] Database backups run, and you have restored one.
- [ ] Look for plans that were changed for free before payments existed:
      `SELECT * FROM workspace_subscriptions WHERE status = 'active' AND stripe_subscription_id IS NULL;`

## 7. The first customers

Pick one kind of customer (for example, consultants who already post on LinkedIn). Contact 30–50 people you can reach
directly, and set up the first ones together on a call. Write down for each one:

| Customer | Signed up | Paid | First post published | Published again in week 2 | What nearly stopped them |
| --- | --- | --- | --- | --- | --- |

Only two things decide what to build next: where people get stuck before their first published post, and whether they
publish again in week 2 without a reminder.

## Known limits

- Several servers work on one database, tested with two. See [SCALING.md](SCALING.md).
- Videos from own pictures work at once. AI pictures and clips need your own model server; until then customers read "not available yet".
- Team invitations are links the customer sends. The app sends marketing emails only.
- The password reset email needs Resend.
- LinkedIn posts go out at the time the customer chose. Posts with only a day go out at 09:00 UTC.

- [ ] Let a French and an Arabic native speaker use the customer's side for ten minutes each and correct `src/i18n/fr.ts` and `src/i18n/ar.ts`.
