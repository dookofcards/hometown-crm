# Hometown CRM

A free CRM for local service businesses on [Wave](https://www.waveapps.com)'s **Pro plan**. It runs on your own computer, so your customer list stays with you.

![The home page, with made-up customers](docs/home.png)

**What it does**

- Brings in your customers, estimates and invoices from Wave, and shows who owes you, which quotes are open and what still needs invoicing.
- Creates draft estimates and invoices in Wave.
- Keeps each customer's texts, emails, notes, jobs and documents on one page.
- Shows who is waiting on a reply.
- Schedules jobs, with scope, measurements and materials.
- Follows up on open quotes and unpaid invoices, by hand or automatically (off until you turn it on).
- Sends text and email campaigns to people who agreed to get them.
- Keeps a list of suppliers you can ask for prices.

You need a Wave Pro subscription. Email and texting are optional.

## Install

1. Install the **LTS** version of [Node.js](https://nodejs.org) (22.13 or newer).
2. On this page, choose **Code > Download ZIP** and unzip it somewhere permanent, such as Documents.
3. Start it:
   - **Windows:** double-click `Start CRM.cmd`.
   - **Mac or Linux:** open a terminal in the folder and run `sh "Start CRM.command"`.
4. Your browser opens http://localhost:3600. Follow **Finish setting up** on the home page.

The first start takes a minute or two. Keep the black window open while you use the CRM: it does the sending and syncing. Messages and follow-ups only go out while it is running.

To look around first with made-up customers, run `npm install` and `npm run demo` in the folder, then open http://localhost:3601.

## Connect your accounts

Everything is under **Settings** in the CRM. The [connection guides](docs/connections.md) have step-by-step instructions for Wave, email, Google Voice, Twilio and other phone services.

| Account | What you need |
|---|---|
| **Wave** | A Full Access token from [developer.waveapps.com](https://developer.waveapps.com). Your business needs to be on the Wave Pro plan. |
| **Email** | Gmail, Yahoo or iCloud with an *app password* (not your normal password), or another provider's SMTP and IMAP servers. Outlook.com and Microsoft 365 mostly block this kind of sign-in. |
| **Texting by hand** | Nothing to connect. Works with Google Voice, your cell phone or any texting app: the CRM writes the text, you send it and mark it sent. You log replies yourself. |
| **Automatic texting: Twilio** | A paid [Twilio](https://www.twilio.com) account with a number. US numbers must be registered for business texting (A2P 10DLC) or carriers won't deliver your texts. |

Create your own Wave token and don't share it with other businesses. It gives full access to your Wave account.

Twilio texting starts in **test mode**, which sends nothing. Turn it off in Settings when you're ready.

## Texting and email rules

The CRM has safeguards built in:

- Marketing texts only go to people with recorded permission, along with how and when they agreed.
- STOP, or plain words like "please stop texting me", opts someone out. When you text by hand, log their reply so the CRM knows.
- No automatic texts go out between 9pm and 8am in your timezone. If you text people in other timezones, check the hour there yourself.
- Marketing emails need your postal address and include a way to unsubscribe.

These help, but you are responsible for following the law where you and your customers are. This is not legal advice.

## Your data

Everything private is in the `data` folder: the customer database, your settings and your account logins. **The logins are stored unencrypted, so never share, email or upload that folder.** Use a password on your computer account, and set one for the CRM in Settings if others use the computer.

- **Backups:** each start saves a copy of the database in `backups` (the newest 30). Copy that folder to another drive now and then.
- **Updating:** download the new version, then copy your `data` and `backups` folders into it.
- **Forgot the CRM password?** Run `npm run set-password` in the folder.
- **Other devices:** the CRM only answers on the computer it runs on. Don't open it to the internet.

## Use it with Claude (optional)

Open the folder in [Claude Code](https://claude.com/claude-code) and approve the `crm` server. You can then ask things like "who owes me money?" or "draft a follow-up to Ana". What Claude looks up is sent to Anthropic.

## Problems

| You see | Try |
|---|---|
| "The CRM is already running" | Use the window that's already open, or close every CRM window and start it once. |
| Wave: error | Make a new token and reconnect Wave in Settings. |
| Email: error | Make a new app password. Changing your email password cancels old ones. |
| A text says "not registered for business texting" | Finish the A2P 10DLC registration in Twilio. |

For anything else, [open an issue](https://github.com/dookofcards/hometown-crm/issues). Leave out customer details and logins.

## For developers

Node, Express and SQLite, with no build step. `npm test` runs the tests against a temporary data folder. `CRM_DATA_DIR` points the CRM at a different data folder. The worker in `src/worker.js` does all sending and syncing; outside services are in `src/providers`.

Hometown CRM is an independent project, not affiliated with or endorsed by Wave, Twilio or Google. [MIT license](LICENSE).
