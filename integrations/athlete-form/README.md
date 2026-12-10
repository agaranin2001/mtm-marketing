# Athlete onboarding form backend

The `/athlete-form` page posts each submission to a Google Apps Script web app (`Code.gs`).
The script writes into the **TEMPLATE Athlete check | info, onboarding** sheet and emails the
submission to `NOTIFY_EMAIL`.

## Where rows go

| Form step | Sheet tab | Rows |
| --- | --- | --- |
| About you, Body, Work, Training and travel | Personal info | one |
| Injury history | Injuries history | one per injury |
| Goals | Goals | one per goal |
| Competitions | Upcoming competitions & Results analysis | one per competition |
| How to reach you (email, phone, messengers) | Personal info, columns P–R | same row as above |

- Each row starts with the athlete's name in column B, with the template's columns after it.
- Rows go below everything already in a tab. The Injuries history and Goals tabs keep their
  dropdown option lists in the first data rows, and those rows are never written over.
- Dates are written as dates, formatted `dd.mm.yyyy`.
- The template has no contact columns, so the script puts them after Upcoming travel and writes
  the headers **Email**, **Phone** and **Messengers** into row 2 if those cells are empty.
- The notification email's reply-to is the athlete's email, so you can answer them directly.
- The hidden **Training & Dieting journal** tab is a daily log, so the form doesn't fill it.

## One-time setup

1. Open the onboarding sheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with this folder's `Code.gs`, then save.
3. **Deploy → New deployment →** type **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Approve the permission prompt. The script needs access to the sheet and to send email as you.
5. Copy the web app URL (`https://script.google.com/macros/s/…/exec`) into `.env` at the repo root:
   ```
   VITE_ATHLETE_FORM_ENDPOINT=https://script.google.com/macros/s/…/exec
   ```
6. Rebuild and redeploy the site (`npm run build`). The URL is baked in at build time.

When you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version**.
This keeps the same URL.

## Troubleshooting

- **"Something went wrong and your details were not sent"**: the browser console shows
  `Submission rejected: <code>`. `invalid` means the name or email didn't pass the script's
  checks; `server` means the script failed. Open the script → **Executions** to see the error.
- **Rows arrive but no email**: the script logs "Saved, but the notification email failed" in
  **Executions**. Usually the script isn't authorized to send mail (run `doGet` once from the
  editor and accept the permissions, then deploy a new version) or the daily mail quota is used up.
- After editing `Code.gs`, deploy it as a **new version** of the existing deployment
  (Deploy → Manage deployments → Edit → Version: New version) so the URL stays the same.

## Fill by voice

Each step (except the review) has a **Voice** button in the footer. It opens a recorder: the
athlete speaks in any language, and when they stop talking (or tap stop) the step fills in by
itself, and the form stays on that step. The fields are then filled in for them to check.
Speaking again corrects or adds to what's there ("actually it's 74 kilos").

- The browser records the audio and `server/voice-fill.js` sends it to OpenAI: first
  `gpt-transcribe` turns it into text (the language is detected automatically), then
  `gpt-6.2-sol` updates the step's fields from that text and the step's current values.
  Requests are sent with `store: false`, so OpenAI doesn't keep the fill request.
- The endpoint is `POST /api/athlete-form/voice-fill`, served by `server.js` in production and
  by the Vite dev server locally. It allows 30 requests per visitor per 10 minutes and
  recordings up to two minutes.
- It needs **`OPENAI_API_KEY`** in the server's environment at runtime (Hostinger →
  Environment variables). `OPENAI_MODEL` and `OPENAI_TRANSCRIBE_MODEL` optionally pick other
  models. Without the key, the recorder says voice fill isn't available.
- Recording needs HTTPS (or localhost) and the athlete's permission to use the microphone.
