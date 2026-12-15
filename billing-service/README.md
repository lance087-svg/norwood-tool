# Norwood invoice email

The pricing tool sends confirmed invoices through the office Gmail account. The Google Apps Script service archives the customer copy in private Drive files, maintains a private delivery ledger, and closes each month on its first hourly run after midnight in Jacksonville. It includes current-month sales, payments and credits, plus earlier unpaid balances. Statements carry itemized invoice copies and include customers who paid in full.

## Install in the office account

1. Create one standalone Google Apps Script project. Add the contents of `Model.gs`, `Invoice.gs` and `Service.gs` as script files. Use the V8 runtime and America/New_York project time zone.
2. Deploy a web app that executes as the office mailbox owner. Select **Anyone** so customers can open their individually signed document links without signing in. The staff API requires a separate device credential. Keep the script project, delivery spreadsheet and archive folder private.
3. Run `installNorwoodBilling` once from the script editor as office@norwoodsupply.com and authorize the Google services it uses. The installation verifies Firestore read access, registers existing invoice accounts for future statements and installs the dispatcher and monthly clock. It does not send historical invoices individually.
4. From the private **Norwood billing delivery history** spreadsheet, copy the device connection on the **Setup** sheet. In the pricing tool, open **Invoices → Invoice email history → Connect this device**. Repeat for staff browsers used to confirm invoices. Reuse the same deployment URL when releasing script updates.

## At the counter

The confirmation dialog displays the billing email. A paired device queues the confirmed invoice even if payment is outstanding. When offline, the request stays on that device and retries when the pricing tool is open and online. Missing addresses and invoices confirmed before pairing can be sent from the saved invoice after correction. Opening or printing an existing invoice never generates an automatic email.

Staff can search **Invoice email history** or open **Invoice email** on a saved invoice to see its recipient, status, email image loads, first and latest online document views, and archived copies. Staff previews do not count. Email-image requests are estimates, and PDF opens cannot be observed.

The dispatcher reuses the original Gmail draft when retrying. An ambiguous send is held for review if Gmail cannot confirm the original message. The Setup sheet and delivery history identify month-end invoices needing customer or address review. Account matching uses the billing company (or name) together with the billing email. A staff-confirmed address associates new records with their billing account. A change to a saved recipient requires staff review.

## Invoice layout

New invoice emails and requested paid copies use the same archived HTML for the online view and the PDF. The invoice renderer adapts the pricing tool’s banner, seal, watermark, item and door details, payment colors, terms and signature block. Keep it aligned with nsShowInvoiceNow and door-render.js when changing the pricing tool. Only embedded product images and generated door drawings are used. Payment notes stay internal.

Update the existing deployment in place. Existing delivery records retain their original documents. A layout update needs no queue replay, new triggers or account setup.
