# Connection guides

How to use Hometown CRM with the apps you already have. Everything is set up in the CRM under **Settings**.

| App | How it works with the CRM |
|---|---|
| [Wave](#wave) | Connects directly |
| [Gmail, Yahoo, iCloud and other email](#email) | Connects directly |
| [Twilio](#twilio-automatic-texting) | Connects directly: texts are sent and received automatically |
| [Google Voice](#google-voice) | By hand: the CRM writes the text, you send it |
| [Your cell phone](#your-cell-phone) | By hand |
| [Quo (OpenPhone), RingCentral, Dialpad and others](#other-phone-services) | By hand for now |

**Connects directly** means you sign in once and the CRM does the rest. **By hand** works with any texting app, with no account to connect.

Menus in other companies' apps change. If a step here is out of date, please [open an issue](https://github.com/dookofcards/hometown-crm/issues).

## Wave

You need the Wave **Pro plan**.

1. Go to [developer.waveapps.com](https://developer.waveapps.com) and sign in with your Wave login.
2. Create an application. Any name works. If it asks for a redirect address, use `http://localhost:3600`.
3. Open the application and create a **Full Access token**. Copy it.
4. In the CRM, open **Settings > Wave**, paste the token and choose **Connect Wave**. If you have more than one business, pick one.

Customers, estimates and invoices load within a minute or so, then update every 15 minutes.

The token can see and change everything in your Wave account. Make your own, and never share it.

## Email

The CRM sends from your own address and shows replies from people in your contacts. It needs an **app password**, which is a separate password just for the CRM.

**Gmail**

1. Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/twosv).
2. Create an [app password](https://myaccount.google.com/apppasswords). Name it "CRM". Copy the 16 letters.
3. In the CRM, open **Settings > Email**, choose **Gmail**, and enter your address and the app password.

If you pay for Google Workspace and the app password page isn't available, your Google administrator has it turned off or your account doesn't allow it. See [Google's help page](https://support.google.com/accounts/answer/185833).

**Yahoo:** in your Yahoo account's security settings, generate an app password. In the CRM, choose **Yahoo**.

**iCloud:** at [account.apple.com](https://account.apple.com), under Sign-In and Security, create an app-specific password. In the CRM, choose **iCloud** and use your iCloud email address.

**Another provider:** choose **Other** and enter the SMTP (outgoing) and IMAP (incoming) servers your provider gives you.

**Outlook.com and Microsoft 365** mostly block this kind of sign-in, so they usually won't connect.

## Google Voice

Google Voice has no official way for other software to send texts, and [its rules](https://workspace.google.com/terms/hangouts/acceptable-use-policy) don't allow scripts or bulk messages. So the CRM doesn't sign in to it. You send each text yourself.

**Set up**

1. In the CRM, open **Settings > Texting** and choose **By hand**.
2. Open [voice.google.com](https://voice.google.com/messages) in another tab and sign in.

**Send a text**

1. Write it in the CRM as usual: a message, an estimate, an invoice or a follow-up. It goes to the **Sent** page under **Texts to send**.
2. Choose **Copy number**. In Google Voice, start a new message and paste it.
3. Back in the CRM, choose **Copy message**. Paste it in Google Voice and send.
4. In the CRM, choose **Mark sent**.

**When they reply**

Replies stay in Google Voice until you log them. Open the customer in the CRM, choose **Log a text they sent**, and paste what they said. This matters because:

- STOP opts them out, so the CRM won't write them another text.
- YES to your offers question saves their permission.
- Automatic follow-ups pause once the CRM knows they answered.

**Limits**

- Don't use Google Voice for text campaigns. Google can restrict or close accounts that send in bulk.
- Google Voice texts only reach US, Canadian and Puerto Rican numbers.

## Your cell phone

Choose **By hand**, then follow the Google Voice steps using your phone's texting app. **Open texting app** works if your computer is set up to text through your phone, such as with Messages on a Mac or Phone Link on Windows.

## Twilio (automatic texting)

Twilio is a paid service that gives you a phone number the CRM can text from by itself. Customers see the Twilio number, not your usual one.

1. Create an account at [twilio.com](https://www.twilio.com) and upgrade it from the free trial. Trial accounts can only text numbers you've verified.
2. Buy a phone number that can send texts (SMS).
3. **Register for business texting (A2P 10DLC).** US carriers block unregistered numbers. In the Twilio Console, start from your number and follow the checklist: first your business (the "Brand"), then what you'll text about (the "Campaign"). Approval can take from several days to more than a week, and there are fees. See [Twilio's guide](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc).
4. In the number's settings, check **A message comes in**. New numbers may have a Twilio demo address there that sends customers an automatic reply. Remove it.
5. Copy the **Account SID** and **Auth Token** from the Twilio Console home page.
6. In the CRM, open **Settings > Texting**, choose **Automatic (Twilio)** and paste them in.
7. Texting starts in **test mode**, which sends nothing. When your registration is approved, turn test mode off and send yourself a text first.

New texts show up in the CRM within about 2 minutes. If a text fails, the **Sent** page says why. Calls to the Twilio number don't appear in the CRM.

## Other phone services

Quo (formerly OpenPhone), RingCentral and Dialpad each offer a way for other software to send texts, but **Hometown CRM doesn't connect to them yet**. Use **By hand** with their app, following the Google Voice steps.

If you'd use a direct connection, [open an issue](https://github.com/dookofcards/hometown-crm/issues) and name the service. Developers can start from `src/providers/twilio.js` and `syncTwilio` in `src/sync.js`, and these docs:

- [Quo API](https://www.quo.com/docs/api-reference/messages/send-a-text-message)
- [RingCentral SMS API](https://developers.ringcentral.com/guide/messaging/sms/sending-sms)
- [Dialpad SMS API](https://developers.dialpad.com/docs/sms-api)

Sending automatically to US numbers generally needs the same carrier registration, whichever service you use.
