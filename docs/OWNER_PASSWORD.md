# Set a password you can remember (staff console)

The console accepts either the generated 43-character access key or a password you choose (12 to 128 characters).
Passwords are never stored in the Users sheet. They are stored only as an HMAC-SHA256 hash in Script Properties
under `nativeCredential:<user_id>`.

## Steps (run once, in the Apps Script editor)

1. Paste the updated `Native.gs` and `Index.html` into the project and save.
2. Project Settings (gear icon) > Script properties > Add script property:
   - Property `SET_PASSWORD`, value = your new password (at least 12 characters, spaces allowed).
   - Optional: `SET_PASSWORD_EMAIL` = a staff member's email to reset their password instead. Default is `OWNER_EMAIL`.
3. Editor > pick `setPasswordFromProperty` in the function list > Run. Approve permissions if asked.
4. The Execution log shows `Password set for <email> (OWNER)`. Both `SET_PASSWORD` properties are deleted automatically.
5. Deploy > Manage deployments > edit the web app > Version: New version > Deploy (keeps the same /exec link).
6. Open the /exec link and sign in with your email and the new password.

Errors leave the old key in place:
- `Add the script property SET_PASSWORD first`: step 2 was skipped.
- `Password must be 12 to 128 characters`: choose a longer password.
- `No single ACTIVE user with email ...`: the Users sheet has no ACTIVE row for that email (check spelling and status).

Setting a password replaces the old key and signs out every open session for that user.
Login is limited to 8 attempts per 5 minutes per email.
