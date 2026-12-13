# Phase 2 setup: staff portal panel and ticket photos

Do the [Phase 1 steps](PHASE1_SETUP.md) first, if they are not done yet. Paste the **latest** files from this repo. They contain Phase 1 and Phase 2 together.

## Paste into Apps Script

| File | Action |
|---|---|
| `apps-script/CustomerPortal.gs` | Replace the whole file |
| `apps-script/Router.gs` | Replace the whole file (adds 3 staff operations) |
| `apps-script/Index.html` | Replace the whole file (adds the **Customer portal** panel) |

Then go to **Deploy > Manage deployments > edit > Version: New version > Deploy**. The `/exec` URL stays the same, so `config.js` needs no change.

Nothing else is needed. The `Portal_Ticket_Photos` tab is created on the first photo upload. Photos go to the private Drive root under `Portal/Tickets/<reference>/`.

## What staff get

Sign in to the staff console (the `/exec` link). Owners and supervisors see **Customer portal** under the operations area.

- A summary line: new requests, open problem reports (with emergencies counted), systems to verify, referrers, commission pending and approved-unpaid.
- Tabs: **Requests**, **Problem reports**, **Registered systems**, **Commissions** and **Referrers**. Each has a status filter.
- On each record, staff can **Update status** and **WhatsApp customer**. On problem reports, **View photos** shows the customer's photos inline.
- Commissions (owner only):
  - **Save final sale value** recalculates the commission once the customer has paid the actual invoice amount.
  - Set the status to APPROVED, then PAID.
  - The **Referral commission rate** box changes the rate for new referrals. Existing rows keep the rate they were created with.

Technicians and warehouse staff do not see the panel.

| Role | Can do |
|---|---|
| Owner | Everything above |
| Supervisor | View all tabs, update request/ticket/system status, view photos. Cannot change commissions or the rate. |
| Technician, warehouse | No portal access |

## What customers get

In **Report a problem**, customers can attach up to 3 photos, such as the inverter screen, an error code or the breaker board. The app shrinks each photo on the phone to under about 1 MB before sending. Photos are accepted only:

- with the reference of a report sent from the same phone number,
- within 24 hours of sending that report,
- as JPEG or PNG under 2 MB.

## Not in this phase

**Multi-vendor price list:** this needs the *Hover Consult Supplier Price Book* named in the brief, which is not in the project files. Upload it and the vendor comparison can be built. Supplier costs would stay staff-only. Customers would see only the selling price for each vendor.
