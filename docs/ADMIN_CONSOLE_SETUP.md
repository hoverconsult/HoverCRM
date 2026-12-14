# Staff console redesign: setup

The staff console (the Apps Script `/exec` link) now opens on a sign-in screen. After sign-in, staff get a backend with a left sidebar, a top bar showing their email and role with **Sign out**, and one section per area of the business.

Only `apps-script/Index.html` changed. No `.gs` file, script property, secret or server role check changed.

## 1. Paste into Apps Script

| File | Action |
|---|---|
| `apps-script/Index.html` | **Replace** the whole file in the live **Hover Consult CRM** project. |

Then go to **Deploy > Manage deployments > edit > Version: New version > Deploy**. The `/exec` URL stays the same.

## 2. Sections and who sees them

| Section | Roles | What it shows |
|---|---|---|
| Dashboard | everyone | Figures and "needs attention" items for the role, plus quick actions |
| Customers & leads | Owner | Customer list with search, add customer, add property, link to Solar Mall leads |
| Quotes & orders | Owner | Quotation list, create quotation, open a quotation (PDF and acceptance link per revision) |
| Customer portal | Owner, Supervisor | Existing panel: requests, problem reports, systems, commissions, referrers |
| Payments | Owner, Finance | Existing panel: verification, invoices, bank/MoMo accounts, payment settings |
| Technicians & work orders | Owner, Supervisor, Technician | Work orders, appointments, service tickets (owner), job actions |
| Stock & warehouse | Owner, Warehouse | Stock on hand, record a receipt, installation releases |
| Suppliers & vendors | Owner, Supervisor | Placeholder until the Suppliers update is installed (see section 4) |
| Packages & pricing | everyone | Package estimate; component catalogue (owner) |
| Staff & roles | Owner | Staff accounts, add staff (individual access key), role map |
| Settings | everyone | My account, shortcuts to business settings, service check, advanced operation runner |

Hiding a section is for convenience only. The server still checks the role on every operation, as before.

Other behaviour:
- On a phone, the sidebar opens from the menu button at the top left.
- When the 30-minute session ends, the next action returns to the sign-in screen with a message.
- The public package estimate is still available on the sign-in screen without signing in.
- Every earlier operation is still available under **Settings > Advanced: run any operation**.

## 3. Check after deploying

1. Open the `/exec` link and sign in as the owner. The dashboard should show figures from the portal and payments.
2. Open each sidebar item. Each should load without an error message.
3. Sign in as a finance or technician user, if one exists, and check that only their sections appear.

## 4. Merging the Suppliers update (pull request 6)

Pull request 6 also edits `Index.html`, so whichever merges second needs a small conflict fix:

1. Take this version of `Index.html`.
2. Put PR 6's `<section id="suppliers" hidden>…</section>` where the `<!--SUPPLIERS-PANEL…-->` comment is, inside `data-view="suppliers"`.
3. Add PR 6's supplier `<script>` block before the final shell `<script>` block.
4. Drop PR 6's edits to the old sign-in and sign-out code. The shell already shows the panel to the owner and supervisors, calls `vLoad()`, hides the placeholder and clears the panel on sign-out.
5. In PR 6's `tests/e2e/supplier-console.e2e.js`, click the section in the sidebar after signing in: `[data-nav=suppliers]`, and `[data-nav=payments]` before its finance check.

This merge was rehearsed locally: with PR 6's section and script placed as above, its owner and supervisor supplier tests pass in the new shell.
