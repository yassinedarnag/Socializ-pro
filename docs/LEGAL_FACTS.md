# Facts for your lawyer

This is **not** legal text and not legal advice. It lists what the customer part of the app does with data, so that a lawyer
can write the terms and the privacy policy. Publish the result in your dashboard under **Legal pages**.

## What is stored, in your PostgreSQL database

| About | What |
| --- | --- |
| People with an account | Name, email, username, role. Passwords only as a one-way hash. Google users: the details Google passes on at sign-in |
| Signed-in devices | A fingerprint of the session key and its end date (customers 7 days, owner 1 day) |
| Customers' businesses | Brand details, logo and pictures, posts, pages, goals, campaigns, sales, comments, team members, and a history of who changed what |
| People who write to a customer | Name, email, phone, message, where they came from, sales stage and notes |
| Email lists | Who agreed, when and how; who stopped; which emails were delivered or bounced. The row stays after someone stops, so they are not emailed again |
| Orders, loyalty and reviews | What customers import or enter about their own buyers |
| Visits to customers' landing pages | Time, page and source. No IP address, cookie or device id. Linked to a person only when they send the form |
| Messages to you | What customers write under "Help & contact", and your answers. Only you and that person see them. Deleted with their account |
| Plan and payment | Plan, status and Stripe's customer number. Card details stay at Stripe |
| AI pictures and videos | What the customer typed, and the result. Each request is also in the history of the business |

IP addresses are used in memory to stop abuse and to choose a version during a page test. To count requests, a fingerprint of the
address is in the database for a few minutes. Your host may write its own logs.

**Who can look at it:** the customer and their team. You, as owner of the platform, can open a customer's business to help.
You can look, not change, and the visit is written into the history of that business ("Platform support", at most once an hour).

**What you see about each customer:** name, email, when they joined, when they last opened the app, their plan and how much they use.
You can also write private notes about a customer. The customer does not see them in the app. They are deleted together with the business.

From a connected Facebook Page and Instagram account the app stores, when this is switched on: public comments and private
messages that **other people** write to the customer, with their name, their number at Meta and the address of the post. If
AI is set up, the text goes to Google Gemini for sorting and a first answer. Messages that the person takes back are
deleted here too. Disconnecting deletes the access keys; the comments and messages stay until the customer deletes them.
When someone asks Facebook to delete their data, the connection and everything that came through it is deleted.

## Which companies receive data

| Company | When | What |
| --- | --- | --- |
| Your host and database provider | Always | Everything above |
| Google Gemini | When a customer uses AI | Brand details and texts. For a follow-up draft also the **lead's name, source, stage and notes**; for an answer to a review, the **review**. On the review page also what the **client writes** as a wish for a post. Prices and offers from the customer's own website go along with each text. Requests ask Google not to store them (`store: false`). Check Google's own terms |
| Your servers for pictures, video and voice | When a customer makes or changes an AI picture or clip, removes a background, or uses a voice | The text they typed or want to hear, and the picture that is used. If you rent this service, name the company |
| Google sign-in (Firebase) | "Continue with Google" | The Google account |
| Google Fonts | Every visit to the app | The visitor's IP address, because the letters are loaded from Google |
| Stripe | Paying | Email, plan, workspace number. Card details are typed at Stripe |
| LinkedIn | After a customer connects it | The approved post and its picture or video. The access key is stored encrypted |
| Meta (Facebook, Instagram) | After a customer connects a Page | The approved post and its picture or video, and the answers to comments and messages. The access key is stored encrypted |
| Resend | Sending email | Address, subject and text |

## In the browser

- One necessary cookie, `mv_session`, keeps people signed in. Scripts cannot read it.
- The browser also remembers light or dark mode, the last workspace, and whether the example view is open.
- Firebase may keep its own sign-in data. The app itself has no advertising or analytics cookies.

## Points to decide with your lawyer

1. You are responsible for your customers' accounts. For the **leads and buyers of your customers** you probably work on
   their behalf. Ask if you need a data processing agreement.
2. How long you keep data. **Nothing is deleted after a fixed time today.** Your host's database backups keep deleted data
   until they expire: check how many days.
3. Deleting an account. Customers do this themselves under **Plan & Usage**. It ends the paid plan at once, without an
   automatic refund, and deletes the businesses they own. What stays: a fingerprint of the account without name or address,
   invoices at Stripe, emails in Resend's log, and, in other people's businesses, comments and the history with their name.
   Single people on a customer's list (leads) are deleted by that customer.
4. Refunds, cancelling, free trial, price changes, and who may sign up.
5. AI texts can be wrong. Who checks them before they are published? For AI pictures and videos: what customers may not make, who
   owns the results, and whether viewers must be told that AI made them. Pictures carry a mark in the file, videos do not.
6. In which countries your host and the companies above keep data.
7. If Google Fonts may be loaded from Google in your countries, or should come from your own server.
8. How to tell customers when the text changes. The app keeps every version with its date, but does not tell customers, and
   does not ask them to agree again. At sign-up it shows a sentence with both links, without a tick box.
