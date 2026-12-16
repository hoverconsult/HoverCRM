# Payments setup: customer payment portal and finance verification

Covers master instruction sections 20–27, 32–33 and acceptance tests 11–17 and 19.

## 1. Paste into Apps Script

Do these in the live **Hover Consult CRM** Apps Script project. Copy each file's contents from this repository.

| File | Action |
|---|---|
| `apps-script/Payments.gs` | **Add** a new script file named `Payments` and paste the whole file. |
| `apps-script/Router.gs` | **Replace** the whole file. Adds the `pay` customer channel and routes `pay.*` staff operations. |
| `apps-script/Index.html` | **Replace** the whole file. Adds the **Payments and finance** panel and the FINANCE role in "Add staff". |
| `apps-script/Native.gs` | **Replace** the whole file. Allows inviting FINANCE staff. |
| `apps-script/Provision.gs` | **Replace** the whole file. Allows FINANCE staff to activate. |
| `appsscript.json` | **Do not replace.** Your live manifest has web-app settings this repo copy lacks. Add the two lines below to its `oauthScopes` list. |

Add these two scopes to the live `appsscript.json` (Project Settings > "Show appsscript.json" if it is hidden):

```json
"https://www.googleapis.com/auth/script.external_request",
"https://www.googleapis.com/auth/script.scriptapp"
```

The first lets the script call the Paystack API. The second lets it schedule the reconciliation job.

Then:

1. In the editor, choose `payInstallTrigger` and press **Run**. Accept the new permissions. It schedules `payReconcileJob` every 15 minutes. That job re-checks open Paystack claims and does nothing when no secret key is set.
2. Go to **Deploy > Manage deployments > edit > Version: New version > Deploy**. The `/exec` URL stays the same.
3. Merge the pull request. GitHub Pages republishes the Solar Mall with the payment page.

Tabs `Pay_Invoices`, `Pay_Links`, `Pay_Accounts`, `Pay_Submissions`, `Pay_Allocations` and `Pay_Receipts` are created on first use. None of the 59 existing tabs or the existing `Payments` tab change.

## 2. Facts only Hover Consult can supply

Nothing is invented. Until these are entered, customers see "being set up" for bank and MoMo, and can still pay with Paystack.

| What | Where it goes |
|---|---|
| Each official **bank account**: bank, account name, number, branch, instructions | Staff console > Payments > Bank and MoMo accounts > Add (owner). Wait 1 minute, then approve by re-typing the last 4 digits. |
| Each official **MoMo number**: network, registered name, number, merchant ID if any | Same place. The WhatsApp number 0244358113 is **not** used as a MoMo number unless you add it here yourself. |
| **Paystack secret key** (optional, for automatic verification) | Apps Script > Project Settings > Script Properties > add `PAYSTACK_SECRET_KEY`. Use `sk_live_…`, or `sk_test_…` with Environment = TEST. Never paste it into the console, the sheet or WhatsApp. |
| Finance staff emails | Owner console > Add staff > role FINANCE. Optionally list them in Payment settings > "Staff to notify". |

## 3. How it works

### Invoice and link

1. Finance or the owner issues an invoice in **Payments > Invoices**. They either give an accepted quotation ID, which copies its approved total, or enter the approved total.
2. Payment terms are set per invoice. These are the deposit % and the % needed before procurement, installation and dispatch. No terms are applied by default.
3. **Issue payment link** gives a `…/hovercrm/#/pay/<token>` URL and a "Send on WhatsApp" button.
   - The token is 43 random characters. Only its hash is stored.
   - The token sits in the URL fragment, so it is never sent to the web host.
   - The link expires after 90 days by default, and can be revoked.

### Customer page

The page shows:

- the invoice total, verified payments, outstanding balance, required deposit, terms and history,
- three ways to pay:
  - **Paystack, page mode** (default): the customer opens `https://paystack.shop/pay/hoverconsult-pay`, types the invoice number in the reference box, pays, then enters the Paystack reference on our page.
  - **Paystack, API mode**: available once the secret key is set and mode is switched to API. Checkout opens with the exact amount, GHS, a unique reference and the invoice ID in the metadata.
  - **Bank / MoMo**: the customer copies the account details, pays, then uploads proof. Proof can be a JPG, PNG or PDF up to 5 MB, with the amount, transaction reference, date and sender.

### What credits money (and what never does)

| Event | Effect on balance |
|---|---|
| Customer uploads a slip or MoMo screenshot | None. Status PENDING_VERIFICATION. Staff get an email. |
| Customer returns from Paystack or types a Paystack reference | None until the server calls Paystack's verify API. |
| Paystack verify API confirms success, GHS, live/test matches, payment tagged with this invoice, not already used | Credited at **Paystack's** amount. Receipt issued. |
| Paystack check finds any problem | UNDER_REVIEW with the reason. Never credited automatically. |
| Finance clicks **Verify** after checking the bank or MoMo statement | Credited at the amount finance confirms. Method and note recorded. Receipt issued. |
| A POST to `/exec` that looks like a Paystack webhook | Rejected (UNAUTHORIZED). |

**Why no webhook in Apps Script:** Paystack signs webhooks with the `x-paystack-signature` header. Apps Script `doPost` cannot read request headers, so it cannot check that signature. The system therefore uses option 2 of the brief: it verifies every transaction through the Paystack API, both when the customer reports one and every 15 minutes.

If you later want instant webhooks, put a small verifier in front, such as a Vercel or Cloudflare function. It would:

1. check the HMAC-SHA512 signature with the secret key,
2. pass only the reference on to Apps Script,
3. let Apps Script re-verify that reference through the API as it does now.

The URL of such a verifier can be noted under Payment settings > webhook endpoint.

### Finance verification (Payments > To verify)

On each payment, finance can:

- open the evidence inline (it is never shared as a link),
- enter the amount actually received, how it was checked, and a note,
- **Verify and issue receipt**,
- or **Mark under review**, **Ask customer for more evidence** (that note is shown to the customer), **Reject** or **Flag duplicate**.

Owner only:

- **Refund** and **Reverse**. These add negative adjustment lines; originals are never deleted.
- Cancelling an unpaid invoice.
- Bank and MoMo accounts.
- Payment settings.

One payment can be split across several invoices of the same customer. Invoice status (UNPAID, PARTIALLY_PAID, PAID, OVERPAID, REFUNDED) comes only from verified allocations.

### Controls

- **Duplicates.** Three checks stop double counting:
  - The same idempotency key returns the same submission.
  - The same transaction reference on the same account, or the same evidence file hash, is auto-flagged DUPLICATE.
  - A Paystack reference can be credited once only.
- **Locking.** Invoice and receipt numbers (`HC-INV-2026-000001`, `HC-RCT-2026-000001`), allocation and status changes run under LockService.
- **Evidence storage.** Files go to the private Drive root at `Finance/Payment Evidence/YYYY/MM/<invoice>/<submission-id>.ext`. The file type is checked from its bytes, and each file is forced to PRIVATE.
- **Receipts.** Branded PDF receipts are made only on verification, stored in `Finance/Receipts/YYYY/` and emailed to the customer if they have an email address. The customer can also download them from their page.
- **Stage gates.** `pay.gate` and `payStageAuthorized_(invoiceId, stage)` answer whether procurement, installation or dispatch may start. They count verified allocations only.
- **Beneficiary accounts.** Adding one emails the owner. It is hidden from customers until it is approved, after a 1-minute wait, by re-typing its last 4 digits. Every change is in Audit_Log.
- **Secrets.** The Paystack secret is read only from Script Properties and is never returned to any page.

### Roles

| Role | Payments access |
|---|---|
| OWNER | Everything |
| FINANCE | Issue invoices and links, view evidence, verify, reject, request evidence, flag duplicates, run Paystack checks. Cannot change accounts or settings, refund or reverse. Cannot hand-verify a Paystack payment while the API key is set. |
| SUPERVISOR, TECHNICIAN, WAREHOUSE | No payments access |

## 4. Test results

`npm test` runs `tests/payments.test.js` against an in-memory stand-in for Sheets, Drive, Cache, Properties, Mail and the Paystack API:

- 11: an unverified deposit slip does not reduce the balance. PASS
- 12: duplicate submissions do not credit twice. These are checked by idempotency key, transaction reference, file hash and double-verify. PASS
- 13: a verified partial payment updates the balance correctly. PASS
- 14: only a verified allocation that meets the threshold authorizes the stage. Being 1 pesewa short is refused. PASS
- 15: non-owners cannot add, approve, deactivate or set default accounts, or change settings. PASS
- 16: a forged webhook, an unknown reference, a failed charge, another invoice's charge, a test-mode charge and a replayed reference are all refused. PASS
- 17: evidence is stored PRIVATE with no link exposed to the customer. Finance sees it only through the console. PASS
- 19: invoice numbers, IDs, altered tokens and revoked tokens give no access. PASS
- Also tested: file-signature checks, the 5 MB limit, split allocation, overpayment, refund and reversal ledger, invoice-from-quote price lock, and secret never returned.

The browser tests (`npm run test:e2e`) cover the customer payment page and the finance panel, both with mocked backends.

**Not tested live:**

- real Google Sheets, Drive, Mail and LockService behaviour,
- real Paystack API responses (the stand-in follows Paystack's documented `initialize`/`verify` shapes),
- the PDF rendering of receipts,
- the 15-minute trigger.

Check these after pasting with a GHS 1 test invoice:

1. Issue an invoice for GHS 1.00 to your own phone, then issue its link.
2. Open the link and pay GHS 1 on the Paystack page with the invoice number in the reference box. Enter the Paystack reference.
3. With no secret key: verify it by hand in the console, using method PAYSTACK_DASHBOARD. With a key: it should verify itself.
4. Confirm the receipt PDF opens and the balance shows GHS 0.00.

## 5. Rollback

1. Restore the previous `Router.gs`, `Index.html`, `Native.gs` and `Provision.gs` from main before this PR.
2. Delete `Payments.gs`, then redeploy a new version.
3. Delete the `payReconcileJob` trigger (Triggers page).

The `Pay_*` tabs can stay. They are not read by anything else.

## Pay now from the Solar Mall basket (component orders)

When a customer sends a component order, the portal also creates an invoice for the server-side estimate (source `PORTAL_REQUEST`, source ref = the order reference) and a pay link. The confirmation screen then shows **Pay GHS … with Paystack**.

1. Paste the updated `apps-script/CustomerPortal.gs` and deploy a **new version** of the web app (same deployment ID).
2. For checkout to open with the exact order value: set Script Property `PAYSTACK_SECRET_KEY` (`sk_live_…`), then in the console Payment settings set Paystack mode to **API** and Environment to **LIVE**.
3. Until step 2 is done, the button opens the customer payment page instead (page-mode Paystack, bank or MoMo), with the amount shown.
4. Payments are verified by `payReconcileJob` (every 15 min) and on the customer's return from Paystack.
5. To turn Pay now off: Script Property `PORTAL_PAY_NOW` = `OFF`. Orders still save; staff send links manually.

Packages are excluded: they still need an engineered quotation before payment.
