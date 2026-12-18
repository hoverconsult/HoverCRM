# Website notifications, careers, gallery and branches — setup

What this adds (see `docs/WEBSITE_AUDIT.md` for the page audit):

| Where | What |
|---|---|
| Every hoverconsult.com page | `/site-addons/hc-site.js` sends a **copy** of each website form (consultation booking, technical review, quote verification, EV assessment, Clinic submission/comment, product review, newsletter) to the CRM, plus the first load-estimator use per visit and every Power Clinic article read. The site's own Apps Script still receives the forms exactly as before. Uploaded files are not copied, only their names. |
| `/careers/` | Open job posts, application form with CV (PDF/DOC/DOCX ≤ 2.5 MB, or a link), status check by reference + e-mail. |
| `/our-work/` + home page | "Jobs delivered" photo grid (illustrative photos until staff upload real ones), Facebook page feed loaded on request. |
| `/branches/` + home page | Accra (head office), Kumasi, Tamale from `website/branches.json`. |
| Staff console → **Website & careers** (OWNER, SUPERVISOR) | Inbox (all form copies, unread badge, call/WhatsApp/e-mail links), Activity (calculator sessions, most-read Clinic articles), Job posts, Applications (status, CV download, notes, e-mail the applicant, message selected applicants), Jobs delivered uploads, Alert settings (OWNER). |
| E-mail | Instant alert to the owner for each form copy and job application (reply-to = the visitor), daily summary of activity at a set hour. Applicants get an acknowledgement and, when staff tick it, status-change e-mails. |

## 1. Apps Script (CRM project "Hover Consult CRM")
1. Add a script file **Website** and paste `apps-script/Website.gs`.
2. Replace **Router.gs** and **Index.html** with the versions in this PR (Router adds the `site` channel and `web.*` operations; Index.html adds the console section).
3. **Deploy → Manage deployments → Edit → New version** (same /exec URL, access "Anyone").
4. Run **webInstallDigest** once from the editor and accept the permission prompt (it needs Drive, Mail and trigger access, which the project already uses).
5. Sign in to the console → Website & careers → **Alert settings**: enter the address(es) that should receive website alerts, tick what should e-mail you instantly, set the daily summary hour, **Save**, then **Send a test email**. Until you save, alerts go to the `OWNER_EMAIL` Script Property.

New tabs are created automatically on first use: `Site_Events`, `Site_Jobs`, `Job_Applications`, `Applicant_Messages`, `Site_Gallery`. CVs are stored privately in the CRM Drive folder `Website/Careers/<job reference>`; gallery photos in `Website/Gallery` (each photo — not the folder — is set to "anyone with the link can view" so the website can show it).

Optional Script Property: `CONSOLE_URL` = `https://hoverconsult.com/solarmallgh/crm` so alert e-mails link to the console on the domain.

## 2. Vercel (hoverconsult.com)
Nothing new to configure: the pages, `/site-addons/` and the `site` channel on `/api/public` deploy with the next build of `main`. The gateway env vars from `docs/VERCEL_DEPLOYMENT.md` must already be set (`GAS_WEB_APP_URL`, `APP_BASE_URL`).

The additions run only on hoverconsult.com (Vercel). The GitHub Pages copy of the corporate site is unchanged.

## 3. Branch details
Edit `website/branches.json`. Any value still containing `[TO BE UPDATED]` is **not shown** on the site (the card shows the area, "Call head office for directions" and the head-office number) and the build log lists what is missing. Only use confirmed numbers.

## 4. Check it works
1. Open hoverconsult.com, use the load estimator, read a Power Clinic article, submit the technical-review form with your own details.
2. Console → Website & careers: the submission is in **Inbox**, the calculator session and article read in **Activity**; the alert e-mail arrives within a minute.
3. Post a test job (status Draft first, then Open) → it appears on `/careers/`. Apply with a small PDF → applicant acknowledgement e-mail, owner alert, CV downloads in **Applications**. Close or delete the test job afterwards.
4. Upload one completed-job photo → it replaces the illustrative photos on the home page and `/our-work/`.

## Limits and notes
- MailApp quota: 100 e-mails/day on a consumer Gmail account (1,500 on Workspace). If spent, submissions are still saved; the Inbox shows "Email alert failed".
- Activity is counted once per visitor per page every 6 hours, capped at 120 events a minute.
- Applicant messages are e-mail only (no SMS provider is configured in this CRM).
- Tests: `npm test` (includes `tests/website.test.js`) and `npm run test:e2e` (includes `website-console.e2e.js`, `site-addons.e2e.js`).
