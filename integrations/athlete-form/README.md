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
