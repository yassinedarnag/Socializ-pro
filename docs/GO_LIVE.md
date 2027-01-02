# Go live, step by step

This guide puts the app online with real AI, payments, LinkedIn and email. Work from top to bottom. Each step ends with
a check: go on only when it is right. Steps 1–3 are enough to see the app online. The rest makes it ready for customers.

**Keep keys secret.** Put them only in the settings of your host. Never in the code, a chat, an email or a screenshot.
This repository is public. If a key ever gets out, make a new one at the service and delete the old one.

What was tested: the database setup and the container start, on an empty PostgreSQL 17 with pgvector. What was not: any
host, and the real Gemini, Stripe, LinkedIn and Resend services. Menus and prices at those companies change, so names on
your screen can differ from the ones here.

## What you need

| Service | What for | When |
| --- | --- | --- |
| A domain name | The address of your app, for example `app.yourdomain.com` | Before step 3 |
| A host with PostgreSQL | Runs the app. This guide uses Render as the example | Step 1 |
| Google AI Studio | AI writing | Step 5 |
| Stripe | Card payments. **Check now that Stripe supports your country** | Step 6 |
| LinkedIn developer account | Publishing. Needs a LinkedIn company page | Step 7 |
| Meta developer account | Facebook and Instagram. Needs a registered business and some weeks for the review | Step 7b, can wait |
| Resend | "Forgot password", new-lead alerts and email marketing | Step 8 |

Use a paid plan for the app and the database. On free plans an app usually goes to sleep, and then planned posts and
alerts do not go out. Free databases are often deleted after some weeks and have no backups.

Any host works if it can run a `Dockerfile`, keeps the app running all the time, and offers PostgreSQL with the
`pgvector` extension. Run **one** copy of the app, not several: login limits and live updates are kept in memory.

## 1. The database

1. At Render, create a PostgreSQL database (version 17) on a paid plan. Choose the region closest to your customers.
2. Open its connection details and keep the page open. You need the **internal** host name, the database name, the user
   and the password. The app and the database must be in the same region.

If you already have a database with customers, make a backup before every step 2.

**Check:** the database shows as available, and the backup or recovery page is there.

## 2. The app

1. Create a **Web Service** from your GitHub repository. Choose the branch that holds this version, and **Docker** as the
   language or runtime. The host finds the `Dockerfile` by itself.
2. Set the health check path to `/api/health`.
3. Set the pre-deploy command, which prepares the database before each new version:

   ```
   node --import tsx scripts/setup.ts
   ```

   If your host has no pre-deploy command, use this as the start command (Docker command) instead:

   ```
   sh -c "node --import tsx scripts/setup.ts && exec node --import tsx server.ts"
   ```
4. Add these settings (environment variables). Do not set `NODE_ENV` or `PORT`.

   | Name | Value |
   | --- | --- |
   | `SQL_HOST` | internal host name of the database |
   | `SQL_DB_NAME` | database name |
   | `SQL_USER` and `SQL_ADMIN_USER` | database user, the same in both |
   | `SQL_PASSWORD` and `SQL_ADMIN_PASSWORD` | database password, the same in both |
   | `APP_URL` | the `https://` address the host gives you, without a `/` at the end |
   | `TRUST_PROXY_HOPS` | `1` for now. Step 4 checks it |
   | `OWNER_SETUP_TOKEN` | a long random text, at least 30 characters. Keep it for step 4 |
   | `SOCIAL_TOKEN_KEY` | the result of `openssl rand -base64 32`. Keep a copy in a password manager. If it is lost, every customer has to connect LinkedIn, Facebook and Instagram again |

5. Start the deploy.

**Check:** the log says `Database is up to date.` and later `server started`. Open `APP_URL/api/health`. It shows
`"ok":true` and `"database":"reachable"`.

## 3. Your own address

1. Add your domain, for example `app.yourdomain.com`, in the settings of the web service. Make the DNS entry it shows you.
2. When the address opens with a lock in the browser, change `APP_URL` to it and deploy again.

Do this before steps 6–8. Payments, LinkedIn, Facebook and email all store this address, and a later change means doing them again.

**Check:** `https://app.yourdomain.com` shows the sign-in page.

## 4. Your owner account

1. Open `APP_URL/?setup=owner`, and use the text from `OWNER_SETUP_TOKEN`.
2. Remove `OWNER_SETUP_TOKEN` from the settings.
3. In the menu open **Plans & System → System & AI Health**. The list **Ready to launch?** shows what is still missing.
   Come back to it after each step below.
4. Look at **Telling visitors apart**. Compare the address there with what a search for "what is my IP" shows. If they
   differ, raise `TRUST_PROXY_HOPS` by 1, deploy and look again. With a wrong number, all visitors share one limit, and sign-in and
   forms stop working when it is busy. Never set it higher than needed: visitors could then avoid the limits.

"Continue with Google" works only after you add your domain to the authorized domains of the Firebase project in
`firebase-applet-config.json`. Sign-up with email and password works without it. Test the Google button. For your own Google
account to be the owner, put its email in `OWNER_EMAILS`.

**Check:** you see the owner console, and a customer account in a private window does not.

## 5. AI writing

1. Create an API key in Google AI Studio and turn on billing for its project. Google may use what is sent on its free
   level to improve its products, which is not right for your customers' data.
2. Set a monthly spending limit or an alert at Google.
3. Set `GEMINI_API_KEY`.

**Check:** press **Test AI and payments now** in the list. "AI writing" says **Works**. If AI fails later, customers get
simple templates instead of an error, so press this button from time to time.

## 6. Card payments

Do this first in Stripe's **test mode**.

1. Copy the test secret key into `STRIPE_SECRET_KEY`.
2. Add a webhook to `APP_URL/api/webhooks/stripe` with these four events. Copy its signing secret (`whsec_…`) into
   `STRIPE_WEBHOOK_SECRET`.
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
3. Turn on Stripe's customer portal. Allow card updates and cancelling. Turn **off** plan changes there.
4. Check your prices in **Plans & System → Pricing Plans**. They are in US dollars. Ask an accountant about sales tax or VAT:
   the app does not add it.

**Check:** press **Test AI and payments now**: "Card payments" says **Works**. Then buy a plan as a customer with
Stripe's test card `4242 4242 4242 4242`. The plan changes within a few seconds.

## 7. LinkedIn

1. Create an app at LinkedIn's developer site, linked to your company page.
2. Add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn".
3. Add the redirect URL `APP_URL/return/linkedin`.
4. Set `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`.

**Check:** as a customer, connect LinkedIn, publish one post and one video, open them on LinkedIn, and delete them there.
If only the video is refused, look in the server log for "LinkedIn video upload failed": LinkedIn may not have allowed videos for your app.

## 7b. Facebook and Instagram (can wait)

Follow [META_REVIEW.md](META_REVIEW.md). Without this step customers still share these posts from their phone.

## 8. Email

1. At Resend, add a domain only for this, for example `mail.yourdomain.com`, and make the DNS entries it shows you.
2. Add a webhook to `APP_URL/api/webhooks/email` for `email.delivered`, `email.bounced`, `email.complained`,
   `email.suppressed` and `email.failed`. Turn off open and click tracking.
3. Set `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` and `EMAIL_FROM_ADDRESS` (for example `news@mail.yourdomain.com`).
   Leave `EMAIL_PROVIDER` empty.

**Check:** sign out, use "Forgot password?" with your own account and choose a new password. Then turn on new-lead emails in Leads Inbox, confirm, and send your own form from a phone. The email arrives, and
not in spam.

## 9. Pictures and videos (not required)

Videos from own pictures work at once with the Dockerfile. The voice and removing backgrounds need two small helpers, without a graphics card.
AI pictures and clips need a machine with a graphics card. [SCALING.md](SCALING.md) has the steps. It also explains running several copies of the app.

**Check:** press **Test AI and payments now** in the list: both servers name their model. Make one picture as a customer.

## 10. Before you let customers in

- [ ] Go through section 5 and 6 of [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).
- [ ] Give [LEGAL_FACTS.md](LEGAL_FACTS.md) to your lawyer. Publish the terms and privacy policy in your dashboard under
      **Legal pages**. Include your refund rule and a support address. Both links then show at sign-up.
- [ ] Use "Forgot password?" once with a real mailbox. It needs step 8.
- [ ] Restore a database backup once, into a second database, to see that it works.
- [ ] Set up a free uptime monitor that opens `APP_URL/api/health` and looks for the text `"ok":true`.
- [ ] Switch Stripe to live: make a new webhook in live mode, change **both** Stripe settings, turn on the customer portal
      in live mode too, pay once with your own card, and refund it.

**Check:** nothing in **Ready to launch?** says Missing, and Card payments says "Live mode".

## Later: a new version

1. Back up the database.
2. Deploy. The pre-deploy command updates the database.
3. Open `APP_URL/api/health` and sign in once.

If a new version does not work, put the previous version back at your host. Database updates only add things, so the older
version normally keeps working.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `Set these variables first` in the log | Those settings are missing or have a typing mistake |
| `Could not prepare the database` | Check host, user and password. App and database must be in the same region, and use the internal host name |
| `This database has tables, but not the ones of this app` | `SQL_DB_NAME` points to another database. Use an empty one |
| The page opens, but `/api/health` shows `"ok":false` | The database is not reachable. Look at its status at the host |
| A customer paid, but the plan did not change | Open the webhook at Stripe and look at its last deliveries. "Invalid signature" means that `STRIPE_WEBHOOK_SECRET` is from another webhook or from test mode |
| LinkedIn says the redirect does not match | The redirect URL must be exactly `APP_URL/return/linkedin` |
| Facebook says the address is not allowed | The redirect address must be exactly `APP_URL/return/meta` |
| Customers see "no Facebook Page" although they have one | They left the Page out in Facebook's window, or your app is not approved yet and they are not a tester |
| Posts sound the same and simple | AI is not answering. Press **Test AI and payments now** |
| Many people get "Too many requests" | `TRUST_PROXY_HOPS` is wrong. See step 4 |
