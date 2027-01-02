# What works, what does not

An honest list of every feature, from the full audit of January 2027. Each line has one of these words:

- **Works**: tested from the button to the database, here, with the real server and a real PostgreSQL.
- **Works, outside service not tested**: the code is complete and tested against a stand-in of the service. The real
  service could not be reached from the test machine. Do one real test after you add the keys (see `GO_LIVE.md`).
- **Needs a server of yours**: works only after you connect the named service. Until then the button is off and says why.
- **Not available**: does not exist. Nothing on screen says otherwise.

Words on screen: numbers come from records. A number nobody knows is shown as unknown, never as 0 or as a guess.
Estimates and projections are called estimates.

## Customer side

| Feature | Status | Limits |
| --- | --- | --- |
| Sign-up with email and password, forgotten password, delete my account | Works; the password email needs Resend | |
| Sign-in with Google | Works, outside service not tested | Needs your Firebase project |
| Home, to-do list, goals, business review, health checks, opportunities | Works | From recorded data only |
| Leads (public form, board, import), journeys, sources | Works | No tracking on other websites |
| Landing pages and page tests | Works | No own domain. No tests of emails or posts |
| Posts, ads, calendar, approval link, comments | Works | Without AI, simple texts from the customer's own words |
| AI texts everywhere | Works, outside service not tested | Needs Gemini or another AI server. Credits are used only when the AI gave a usable text |
| AI Autopilot: daily ideas from news, own feeds and competitors' websites, written and checked | Works, outside service not tested | Needs an AI. News comes from GDELT (only headlines and links; the page itself is read where the website allows it); tested with a stand-in, because the service could not be reached where this was built. Popular posts of competitors on social networks cannot be read. Everything becomes an idea or a draft, never a published post |
| One idea or link becomes a text per network, slides, video scenes and a picture description | Works, outside service not tested | The slides and scenes open in the studio, where the customer finishes them. A post has one picture, so a carousel is uploaded by hand. AI pictures need your model server |
| Checks of a text: own rules, avoided words, promises, unknown numbers, and a score by AI | Works, outside service not tested | The rules work without AI; then there is no score. The score is an opinion, not a forecast. Not legal advice. Writes a weak AI text again once |
| Good times to post, moving drafts | Works | From recorded visits through the customer's own links: 30 visits on 7 days at least. Until then a general start, labelled so. No statistics from the networks |
| Repeating older posts that brought people | Works, outside service not tested | At least 30 days old, with 10 visits or one request. By hand or once a week, always as a draft |
| Message inbox: sorting, urgent messages, drafted answers | Works, outside service not tested | Messages come from the website forms, by pasting, from a connected Facebook Page and Instagram account, or from a tool (Zapier, Make) that sends them to a secret address. Nothing from TikTok or LinkedIn. Without AI, fixed words sort in English, French and Arabic |
| Automatic answers | Works, outside service not tested | Off at first. Needs AI, and email or a connected tool to send. Never to urgent messages, once a day per person, 50 a day, always marked as automatic |
| Publishing to LinkedIn | Works, outside service not tested | Text, a picture or a video. Personal profile only. Posts go out at the chosen time, or at 09:00 UTC when only a day is set. A video takes a few minutes |
| Publishing to a Facebook Page and its Instagram account | Works, outside service not tested | Needs a Meta app; before Meta's approval only for people added to that app. A text (Facebook), one picture or one video. Instagram only for business and creator accounts linked to a Page. No series of pictures, stories or statistics |
| Comments and messages from Facebook and Instagram | Works, outside service not tested | Needs its own approval from Meta. Answers to comments are public. Messages can be answered for 24 hours, a rule of Meta. Only new ones arrive, no older ones |
| One post for several networks at once | Works | Each network gets its own copy and counts as one post of the plan |
| Sharing to Instagram, TikTok, X, Facebook, YouTube from the phone | Works, real phone not tested | Opens the share window of the phone with the picture or video; the text is copied. The person finishes the post there and presses "I posted it". On a computer: save and copy |
| Publishing to TikTok, X and YouTube without a person | Not available | Needs an approved app at each network |
| AI writes in 11 languages and kinds of writing, with Moroccan Darija | Works, outside service not tested | The quality of Darija depends on the AI model: let someone who speaks it check. This is not the language of the menus, see the next row |
| Menus and buttons in English, French and Arabic (right to left) | Works | For the customer's side and the login page. Every text on those screens has a translation, a test checks this. Still English: emails that the server sends, the legal pages, the history of the team, some longer notes from the server, and the owner's dashboard. The translations need a check by a native speaker |
| The app on the home screen of a phone | Works, real phone not tested | Needs https and internet |
| Email campaigns, review requests and points by email | Works, outside service not tested | Needs Resend and your own domain |
| SMS and WhatsApp | Not available | |
| Reviews through your own form, loyalty points | Works | Google and Facebook reviews are typed in by hand |
| Shop orders | Works with a CSV file | No direct Shopify or WooCommerce connection |
| Search engines: page settings, sitemap, website check | Works | No Google Search Console data, so no positions |
| Brand brain: up to 5 pages of the own website, read every day. New prices go into the main offer and into new posts, plans and answers to messages | Works | Needs prices as text on the page: pages built only by JavaScript, pictures and PDFs cannot be read. Each business only its own; a test checks that nothing crosses over. Old prices in posts are found, and corrected with one click where the new price is beyond doubt |
| Learning from results: compares own posts by visits through their links, and rewrites the drafts of the next 7 days, by hand or weekly | Works | Needs 6 posts and 20 visits. Counts visits to landing pages here; saves and likes are not read from the networks. Only drafts are changed, and the old text can be brought back. A difference is an observation, not proof |
| Form or web address to 30 days of posts, shown to the client behind the same link | Works, real AI not tested | Took seconds with a stand-in for AI. The time with a real model depends on that model. Needs 30 posts and up to 125 AI credits. Drafts with a made-up number or an avoided word stay with the team |
| Client changes a post with AI on the review page | Works, real AI not tested | Changes the text, and swaps the picture for another one from the client's own library; it makes no new pictures. 5 changes a day for each post. Every change has to be approved again and can be taken back |
| Competitors: public web pages, read weekly | Works | No social networks, ads or traffic of others |
| Campaigns and ROI | Works with numbers typed in | No connection to Meta, Google or TikTok Ads |
| Forecast and What If | Works | Simple statistics from own records, shown as a range. Needs 6 full months |
| Picture library, graphics, video scripts | Works | |
| Videos from own pictures, with words, logo and movement | Works | Full HD, made by the app itself. No music. Goes to LinkedIn, Facebook and Instagram from the app; for other networks customers download it |
| Voice in these videos | Needs a small server | Tested with the real open model (Kokoro). Started by `deploy/docker-compose.yml` |
| Remove a background | Needs a small server | Tested with the real open model (rembg). Started by `deploy/docker-compose.yml` |
| Change a picture with words | Needs a graphics card | Tested with the real open model (FLUX.2 klein 4B), slowly on a processor |
| New AI pictures | Needs a graphics card | Tested with a real open model (Stable Diffusion XL). See [SCALING.md](SCALING.md) |
| Uploading own videos, for posts and as scenes in a new video | Works | MP4, MOV, WebM; up to 2 minutes and 200 MB. Free of credits. Tested with files made by FFmpeg, not yet with files from real phones |
| AI video clips, 3 or 5 seconds | Needs a graphics card | Only tested with a stand-in, because real models need a graphics card. MP4 clips can be published to LinkedIn, Facebook and Instagram |
| Team, roles, invitation links | Works | The customer sends the link; the app does not email it |
| Agency: several clients on one plan, each in a workspace of its own | Works | Brand, AI voice, pictures, accounts, posts and customers are separate; posts, AI credits and seats are counted together. Plans include 1, 5 or 25 clients, the owner can change this |
| New clients from a website, a list, or a form the client fills in | Works, outside service not tested | AI makes a proposal, a person checks it. Websites that show their text only with JavaScript, or block visitors like us, give little |
| One post for several clients | Works | The same text, or written by AI in the voice of each client. Pictures are added per client |
| Roles: account manager, copywriter, designer, client approver | Works | Checked on the server for every address, not only hidden on the screen |
| Review links for one person, with an end date, and a login that shows only the review page | Works | Nobody can approve a version they did not see |
| The agency's name, logo and color for its clients | Works | Emails from the server still carry the name of the platform |
| The agency's own web address | Not tested with a real domain | Needs DNS records and the web server in `deploy/` (or your own with the same rule), see [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md). Google sign-in is off there |
| Plans, limits, card payments | Works, outside service not tested | Needs Stripe. Until then the plan buttons are off and say why |

## Owner side

| Feature | Status | Limits |
| --- | --- | --- |
| Customers, income, messages, plans, setup checks | Works | Income is what Stripe confirmed |
| Clients, sales, tasks, finance, operations, content, support | Works | The ledger is for overview, not for tax filing |
| Approvals | Works | Budgets from $1,000, contracts and publishing wait for a person |
| AI employees run a task | Works, outside service not tested | They write results. They do not act in other programs, except through tools you connect |
| Automation rules and background jobs | Works | Checked every minute. With several servers, each job runs once |
| Webhooks in and out, MCP tools | Works, outside service not tested | |
| Documents and questions about them | Works | Search by words without an AI; search by meaning needs an AI that makes embeddings |
| Questions about data (SQL analyst) | Works, outside service not tested | Reads only. Without AI it says so; it never shows a made-up query |
| List of AI models | Works | "Ready" only when a server you connected offers that exact model |
| Speech, writing down speech | Needs a server of yours | Gemini, Whisper or a TTS server |
| Pictures, picture editing, video, music | Needs a server of yours | `IMAGE_GEN_…`, `IMAGE_EDIT_…`, `VIDEO_GEN_…`, `MUSIC_GEN_…`. Results are stored. A video of the owner side must be ready within 4 minutes |
| Live updates | Works | Also across several servers |
| Several servers on one database | Works | Tested with two. Needs a direct database connection, see [SCALING.md](SCALING.md) |
| HR, podcasts, 3D models, council debate, model training | Switched off | `LABS_ENABLED` in `src/config/features.ts`. Not part of this audit |

## Estimates, and where they come from

- AI cost: tokens × the list price in the code, for models with a known price. Others count as "unknown cost".
- Margin of a plan: $0.008 per AI credit, an assumption. Real AI costs stand in the customer list.
- Writing check of a post (0–100): fixed rules about length, line breaks and a call to action. Not a prediction of sales.
- Scores given by an AI (decisions, comparisons) are its opinion and are labelled that way.

## Example data

A new company starts empty. `SEED_EXAMPLE_DATA=true` fills a **new** one with invented records for a demonstration; the
screens then say so and offer a button that removes them. Accounts made before January 2027 have that button too.

## How it was tested

- `npm test`: rules and calculations. `npm run test:integration`: the real server with a real database and stand-ins for
  Stripe, LinkedIn, Facebook, Instagram, Resend and the AI.
- A browser opened every page of both sides and pressed every button it could, on a full and on an empty company. It left
  out buttons that delete, download or sign out; those have their own tests only in part.
- Known security warnings in packages: one, moderate, in `esbuild`. It concerns only its development server, which this
  app does not run.

- Two real server processes on one database, one of them stopped in the middle of work.

Not tested: many users at once, other browsers than Chromium, screen readers.
