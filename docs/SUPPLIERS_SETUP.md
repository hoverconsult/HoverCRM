# Suppliers setup: vendor price and stock portal

Each supplier (vendor) gets a private link where they list their components, prices and stock, and confirm them on a schedule. Staff review everything before it counts. Nothing a supplier sends changes customer prices.

## 1. Paste into Apps Script

Do these in the live **Hover Consult CRM** Apps Script project. Copy each file's contents from this repository.

| File | Action |
|---|---|
| `apps-script/Suppliers.gs` | **Add** a new script file named `Suppliers` and paste the whole file. |
| `apps-script/Router.gs` | **Replace** the whole file. Adds the `supplier` channel and routes `sup.*` staff operations. It also has the payments routes from the payments update. |
| `apps-script/Index.html` | **Replace** the whole file. Adds the **Suppliers, prices and stock** panel for OWNER and SUPERVISOR. It also has the payments panel. |
| `appsscript.json` | **Do not replace.** Check that the live manifest's `oauthScopes` includes `https://www.googleapis.com/auth/script.scriptapp` and `https://www.googleapis.com/auth/script.send_mail`. Both are already in the payments update. |

If the payments update (`docs/PAYMENTS_SETUP.md`) is not pasted yet, paste it first or at the same time. `Router.gs` and `Index.html` contain both features. The supplier part works without payments, but the payments panel would show errors until `Payments.gs` is in.

Then:

1. **Authorise scheduling once.** In the editor, choose `supConfirmationJob` and press **Run**. Accept the permissions. When run by hand it only returns `{ignored:true}` and sends nothing. If you already ran `payInstallTrigger`, this is already done.
2. **Deploy.** Go to **Deploy > Manage deployments > edit > Version: New version > Deploy**. The `/exec` URL stays the same.
3. **Publish the supplier page.** Merge the pull request. GitHub Pages publishes `https://hoverconsult.github.io/hovercrm/supplier.html` and the templates.

Tabs are created on first use: `Suppliers`, `Supplier_Links`, `Supplier_Products`, `Supplier_Submissions`, `Supplier_Prices`, `Supplier_Stock`, `Supplier_Confirmations`, `Supplier_Runs`. No existing tab changes. The old `Procurement_Costs` tab is not touched.

## 2. First use (about 10 minutes)

1. Sign in to the staff console as owner. Open **Suppliers > Suppliers and links > Add a supplier**. Add Menshark, RT, Rabai and the others, each with an email, a phone number, or both.
2. On each supplier's card, press **Issue link**. Then press **Send on WhatsApp**, or **Send by email**. The link looks like `…/hovercrm/supplier.html#<43 characters>`.
3. The supplier opens the link and does one of three things:
   - adds items one by one,
   - downloads the Excel template, fills it and uploads it,
   - or, on later visits, changes a price or stock figure, or presses **Everything is still the same**.
4. Open **Suppliers > To review**. Check each line and press **Approve** or **Reject**. A rejection needs a reason, and the supplier sees it.
   - Price changes of 10% or more are flagged in red.
   - The quotation, if attached, opens in the console.
   - Pick the matching Hover item (for example `HC-INV-5K48`) before approving. Then the item appears under **Availability by item**.
5. Optional: switch on automatic requests under **Suppliers > Confirmation requests** (owner only). See section 4.

**Loading an existing price list for a supplier.** Issue the supplier's link and open it yourself. Upload their filled template on the **List many items at once** card. The **price book** (`customer-app/templates/Hover_Supplier_Price_Book_Template.xlsx`, rebuilt with `python3 tools/build_supplier_price_book.py <out.xlsx>`) pre-lists every hardware SKU of the 168 packages; suppliers fill quantity and price only, plus a Supplier details tab for procurement (not loaded by the portal: copy what changed into the Suppliers tab). Pre-listed lines left blank are skipped; a line without an item code updates the product it created earlier (same Hover code, else same item name). The lines arrive as PENDING, like any other submission, and you approve them in **To review**. When `Hover_Consult_Supplier_Price_Book_Updated.xlsx` is uploaded to the project, it can be converted into one template per supplier.

## 3. Rules the system enforces

| Rule | How |
|---|---|
| A supplier sees only its own items | Every supplier request is tied to its link token. The supplier page never returns other suppliers, Hover selling prices, margins or customer data. Hover item **names** are shown for matching, never prices. |
| Links are secure and can be revoked | The token is a 43-character HMAC. Only its hash is stored. It sits in the URL fragment, so it never reaches the web host. Issuing a new link ends the old one. **Revoke** or **Suspend** (owner) works immediately. Links expire after 180 days by default. |
| Nothing counts until a person approves it | All submissions are PENDING. Approved values go into `Supplier_Prices` and `Supplier_Stock`, which are append-only history. A newer pending update from the same supplier for the same item replaces the older one, so you review only the latest. |
| Unverified or stale stock is never "confirmed" | Stock counts as confirmed only if an **approved** record is younger than 7 days. You can change that limit. Older records are STALE, and no record means UNVERIFIED. Pending lines never count. Prices older than 30 days, or past their "valid until" date, are flagged too. |
| Customers never see costs | Supplier prices are procurement costs and are never shown to customers. Once approved, `PackagePrices.gs` turns them into selling prices (cost × owner markup, owner-fixed prices win). Quotations already issued never change. See `docs/SELLING_PRICES.md`. |
| Auto-accept is narrow and owner-controlled | By default, only **Everything is still the same** is accepted automatically. It re-confirms values you already approved. The owner can also allow stock-only changes, or price changes up to a set % (0 to 20). New items, "stopped selling", bulk files and staff imports always wait for review. |
| Files are safe | A quotation can be a PDF, JPG or PNG up to 5 MB, checked by its bytes rather than its name. It is stored privately in Drive under `Procurement/Supplier Quotations/<supplier code>/<year>`. |
| Audit | Link issue and revoke, approvals and rejections, mapping, settings changes and quotation views are written to `Audit_Log`. |

Roles: OWNER and SUPERVISOR can add suppliers, issue and revoke links, and review. Only OWNER can suspend a supplier, change settings or send requests by hand. FINANCE, TECHNICIAN and WAREHOUSE do not see the panel.

## 4. Where prices are requested on a trigger

The request is sent by the time-driven trigger `supConfirmationJob` in `Suppliers.gs`. It is **off** until the owner switches it on in **Suppliers > Confirmation requests**:

- **Requests:** On or Off. Saving creates or removes the trigger, and there is never more than one.
- **How often:** every day, every 2 days, or weekly on Monday.
- **Hour:** Ghana time, 08:00 by default.

Each run:

1. Takes every ACTIVE supplier. It skips suppliers already asked in this period, and suppliers who updated in the last day. Running twice therefore sends nothing twice.
2. Emails each supplier their **current** link, with a list of what Hover has on record for them and which items need confirming. If a supplier has no link, one is created, unless the owner turns that off.
3. Lists suppliers who have no email in one digest email to staff, with one-tap **WhatsApp** links. WhatsApp cannot be sent automatically without a WhatsApp Business API account.
4. Logs everything in `Supplier_Runs` and `Supplier_Confirmations` (SENT, FAILED, SKIPPED, WHATSAPP_PENDING, then RESPONDED when the supplier replies). You can see this under **Confirmation requests**.

**Send requests now** (owner) runs the same job on demand. The trigger handler only runs when called by this project's own trigger, so the public web page cannot start it. Free Gmail accounts can email about 100 recipients a day.

## 5. Facts needed from Hover Consult

| What | Why |
|---|---|
| Menshark, RT, Rabai (and any others): company name, contact person, email, phone or WhatsApp | To add them and send their links. Nothing is invented. |
| Are supplier prices quoted **with or without VAT/levies**? | The page currently asks for "price to Hover Consult, GHS per unit, as on your quotation". The wording can be changed to state the basis. |
| Request schedule: daily at 08:00, or another time? | The trigger is off until you choose. |
| Auto-accept preferences | The default accepts only "everything is still the same". |
| `Hover_Consult_Supplier_Price_Book_Updated.xlsx` | Not in the project files yet. Once uploaded, it can be split into per-supplier templates for the first load. |

## 6. What was tested

- `npm test`: `tests/suppliers.test.js` runs 12 backend scenarios against an in-memory stand-in for Sheets, Drive, Cache, Properties, ScriptApp and Mail. They cover links, isolation, validation, approval and history, staleness, auto-rules, the job's idempotency, WhatsApp fallback, a forged trigger call, suspension and roles. `tests/supplier-lib.test.mjs` checks the CSV and XLSX reader against the real template and a filled Excel file.
- `npm run test:e2e`: `supplier-page.e2e.js` (the supplier page in Chromium) and `supplier-console.e2e.js` (the staff panel with roles).
- **Not yet run against the live Apps Script and Google Sheet.** After pasting, add one test supplier with your own email, issue a link, list one item, approve it, then press **Send requests now** and check the email arrives.
