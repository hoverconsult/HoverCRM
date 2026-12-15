# Phase 3 setup: field jobs, work orders and customer notifications

A problem report from Solar Mall becomes a work order when a supervisor or the owner approves it. The technician runs the job from their phone in the staff console. The customer is told at each step.

```
Customer files problem report (Solar Mall)  ──►  customer: "we received it" (email + WhatsApp to send)
                                                  staff: alert email with a one-tap WhatsApp reply
Supervisor/owner: Customer portal > Problem reports > Approve as work order (technician + date)
                                            ──►  customer: "technician assigned, planned visit …"
                                                  technician: job email
Technician: Field jobs > Start job > Log work / Add photos > Mark done (summary for the customer)
                                            ──►  customer: "work completed, what was done"
                                                  staff: "job done" email with WhatsApp link
Customer can check progress any time: Solar Mall > Report a problem > Track my report
```

## 1. Paste into Apps Script

In the live **Hover Consult CRM** Apps Script project:

| File | Action |
|---|---|
| `apps-script/WorkOrders.gs` | **Add** a new script file named `WorkOrders` and paste the whole file. |
| `apps-script/CustomerPortal.gs` | **Replace** the whole file. Sends the "report received" messages and adds the public `portal.ticketStatus` lookup. |
| `apps-script/Router.gs` | **Replace** the whole file. Routes `wo.*` staff operations. |
| `apps-script/Index.html` | **Replace** the whole file. Adds **Field jobs**, the **Approve as work order** button and dashboard tiles. |
| `appsscript.json` | **Do not replace.** It already has `script.send_mail` (email) and `drive` (photos). |

Then **Deploy > Manage deployments > edit > Version: New version > Deploy**. The `/exec` URL stays the same. Merge the pull request so GitHub Pages publishes the **Track my report** tab.

Tabs are created on first use: `Portal_Work_Orders`, `Portal_Work_Logs`, `Portal_Work_Photos`, `Customer_Notifications`. No existing tab changes. The older `Work_Orders` / `Service_Tickets` tabs (installation and asset service flow) are untouched and still shown under **Technicians & work orders**.

## 2. Before first use

1. **Technicians need a staff login.** Owner: **Staff & roles > Add staff**, role `TECHNICIAN`. Give them the email and access key (or set a password: `docs/OWNER_PASSWORD.md`). Only ACTIVE technicians appear in the assign list.
2. **Supervisors get staff alerts.** New-report and job-done emails go to `OWNER_EMAIL` and every ACTIVE `SUPERVISOR`.
3. Optional script property `CUSTOMER_APP_URL` (default `https://hoverconsult.github.io/hovercrm/`) sets the tracking link in customer messages.

## 3. Daily use

**Supervisor or owner**
- **Customer portal > Problem reports**: open reports show **Approve as work order…**. Pick the technician and visit date (both can be added later), add a note for the technician, press **Create work order**.
- **Field jobs**: change technician or date (**Save assignment**, the customer is told again), **Cancel job** (reason required; the report goes back to OPEN and can be approved again), **Reopen job** after DONE.
- **Field jobs > Customer messages to send on WhatsApp**: press **Open in WhatsApp**, send, then **Mark sent** (or **Skip**).

**Technician** (opens straight on Field jobs; sees only their own jobs)
- **Start job** on arrival. **Log work…** with optional minutes. **Add photos** opens the camera; photos are resized on the phone and stored in the private Drive folder `Portal/WorkOrders/<HC-W-…>`.
- **Mark done…** asks for a short work summary. That summary is sent to the customer; the internal note is not.
- **Details & photos** shows the history, the job photos and the photos the customer sent with the report.

## 4. Rules the server enforces

- Only OWNER and SUPERVISOR approve, assign, cancel, reopen and see the message queue. A technician cannot see or change another technician's job (it answers "not found").
- One live work order per report. Status order: PENDING → IN_PROGRESS → DONE; managers can cancel from PENDING or IN_PROGRESS and reopen DONE.
- A job cannot start without a technician. DONE needs a customer summary. CANCELLED needs a reason.
- Report status follows the job: approved → ASSIGNED, done → RESOLVED, cancelled → OPEN.
- **Track my report** needs the reference and the same phone number, is rate limited, and never shows staff names or emails.
- Messages never block the work: if email fails, the job still saves and the email row shows FAILED in `Customer_Notifications`.

## 5. Notifications: what is and is not automatic

| Event | Email to customer | WhatsApp to customer | Staff / technician |
|---|---|---|---|
| Report received | Automatic if the customer gave an email | Queued for staff to send (wa.me link) | Email to owner + supervisors, with a one-tap WhatsApp reply |
| Work order assigned (or re-scheduled) | Automatic if email given | Queued | Email to the technician with the job details |
| Work done | Automatic if email given | Queued | Email to owner + supervisors with WhatsApp link |

**SMS is not supported.** The system has no SMS provider. Sending SMS automatically needs an account with a Ghana SMS gateway (for example Hubtel, Arkesel or mNotify), its API key in Script Properties, and a small addition to `woSend_`. WhatsApp sending is manual for the same reason (no WhatsApp Business API).

## 6. Tests

`npm test` (includes `tests/workorders.test.js`) and `npm run test:e2e` with `npm run serve` running (includes `tests/e2e/field-jobs.e2e.js`). These use stand-ins for Google services; the live run after pasting is still to be done.
