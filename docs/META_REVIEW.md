# Facebook and Instagram: set-up and application

Only you, as the owner of the business, can apply at Meta. This page has the steps and texts to copy.

**How sure this is.** The app's side is built and tested with stand-ins, never against the real Meta. Meta's own
documentation could not be opened while this was written, so the steps come from search results of it and from Meta's public
code examples (January 2027). Names of menus may differ. Meta decides about the application; nobody can promise a yes.

## Before you start

- The app is online at its own `https` address, and email works.
- Your privacy and terms pages are filled in and public. Meta reads them.
- A registered business with papers. Meta checks the business ("business verification").
- A Facebook Page, and an Instagram **business or creator** account linked to it, for your own tests.

## 1. Make the app at Meta

Replace `APP_URL` with your address in every line.

1. Make an app for a **business** at Meta's developer site and connect it to your business there.
2. Add Facebook login, the Instagram API (with Facebook login), Messenger and Webhooks.
3. Fill in these addresses:

   | Field at Meta | Address |
   | --- | --- |
   | Valid OAuth redirect URI | `APP_URL/return/meta` |
   | Deauthorize callback | `APP_URL/api/webhooks/meta/removed` |
   | Data deletion request | `APP_URL/api/webhooks/meta/delete-data` |
   | Webhook address, for **Page** and for **Instagram** | `APP_URL/api/webhooks/meta` |

4. Set `META_APP_ID`, `META_APP_SECRET` and `SOCIAL_TOKEN_KEY` on your server. Never put them in an email or a chat.
5. If Meta gives you "Facebook Login for Business", make a login configuration with the permissions below and set its
   number as `META_LOGIN_CONFIG_ID`.
6. In your owner console, run the live checks: "Facebook and Instagram" has to say that it works.

## 2. Try it yourself

People with a role in your Meta app (you, or testers you add) can use it before the approval.

1. Connect your Page in the Content Calendar. Publish a text, a picture and a video to Facebook, and a picture and a video
   to Instagram. Look at each one there.
2. For comments and messages, also set `META_VERIFY_TOKEN` (a long random word) and `META_INBOX=on`. At Meta's webhook
   settings type the same word and choose, for Page: `feed`, `messages`; for Instagram: `comments`, `messages`.
   Connect your Page again. Meta may send real comments only after the approval and when the app is live.

## 3. Apply, in two rounds

Ask first only for publishing. It is a smaller request. **Leave `META_INBOX` empty for your customers until round 2 is
approved**, otherwise Facebook may show them an error when they connect.

Every text below describes what the app really does. If you change the app, change the text.

### Round 1: publishing

**What the app is**

> Small businesses and agencies use our web app to prepare marketing posts. They write a post, a person in the business
> approves it, and the app publishes it at the chosen time to the business's own Facebook Page and Instagram professional
> account. Users connect only Pages they manage, and can disconnect at any time.

**pages_show_list**

> After Facebook login we list the Pages the user manages, so they can choose the one that belongs to their business. We
> store only the chosen Page.

**pages_read_engagement**

> We read the name of the chosen Page and the Instagram account linked to it, and show both on the connection card, so
> the user can see which accounts are connected. After a video is uploaded we read its status to tell the user whether it
> is online.

**pages_manage_posts**

> We publish posts that the user wrote and approved to their own Page, with a text, one picture or one video, when they
> press "Publish now" or at the time they chose. We never publish a post that was not approved.

**instagram_basic**

> We read the ID and username of the Instagram professional account linked to the chosen Page, to show which account is
> connected, and the link of a post we published, so the user can open it.

**instagram_content_publish**

> We publish a picture or a video with its caption, which the user prepared and approved, to their own Instagram
> professional account, when they press "Publish now" or at the time they chose.

**business_management**

> Some of our users manage their Page through a business portfolio. We need this permission only so that those Pages
> appear in the list they choose from. We change nothing in the portfolio.

**Film for round 1** (one recording of the screen, English, no cuts during the login)

1. Sign in to the app and open Content Calendar.
2. Press "Connect Facebook and Instagram". Show Facebook's whole window, with every permission, and accept.
3. Choose the Page. Show the connection card with the Page and the Instagram name.
4. Write a post with a picture for Facebook, approve it, press "Publish now", press "View post".
5. Do the same for Instagram, with a picture and with a video.
6. Press "Disconnect".

### Round 2: comments and messages

**pages_manage_metadata**

> We subscribe the connected Page to webhooks, so that new comments and messages reach the user's inbox in our app, and
> end the subscription when the user disconnects. We change no settings of the Page.

**pages_read_user_content**

> We show new comments that people write on the user's own Page posts in the app's inbox, with the name of the person, so
> the business can answer them.

**pages_manage_engagement**

> We publish the user's answer to a comment on their own Page post. The user reads and sends each answer, or switches on
> automatic answers, which are marked as automatic.

**pages_messaging**

> We show new messages sent to the user's Page and send the user's answer, only within 24 hours after the person wrote. We
> never start a conversation and send no advertising. Urgent messages always wait for a person.

**instagram_manage_comments**

> We show new comments on the user's own Instagram posts and publish the user's answer under the comment.

**instagram_manage_messages**

> We show new messages sent to the user's Instagram professional account and send the user's answer, only within 24 hours
> after the person wrote. We never start a conversation.

**Film for round 2**

1. Connect a Page and show Facebook's window with every permission.
2. From a second account, write a comment and a message to the Page, and a comment and a message on Instagram.
3. Open Message Inbox. Show that all four arrive. Answer each one.
4. Show the answers at Facebook and Instagram, as the second account sees them.
5. Show the switch for automatic answers in "Connect & settings", and that it is off at first.

### For the people who test at Meta

> Sign in at APP_URL with the test account below. Open "Content Calendar" to connect a Page and publish, and "Message
> Inbox" to read and answer comments and messages.

Make an account only for them, with a paid plan switched on and your company's example posts. Give them its password only in
Meta's form, and change it afterwards.

## 4. After the approval

1. Set the app at Meta to **Live**.
2. After round 2, set `META_INBOX=on`. Customers who connected before have to connect again to get comments and messages.
3. Try it once with an account that has no role in your Meta app.

## Rules of Meta that customers notice

- Instagram takes no post without a picture or a video, at most 30 hashtags, and pictures between 4:5 and 1.91:1.
- Instagram limits how many posts one account can publish in 24 hours.
- A message can be answered only within 24 hours. After that the app says so, and the person answers at Facebook or Instagram.
- Connections have to be renewed about every 90 days. The app shows the day and reminds people.
