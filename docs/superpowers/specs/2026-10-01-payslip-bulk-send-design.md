# Payslip bulk upload & LINE send — design

Date: 2026-10-01

## Goal

A new admin menu "สลิปเงินเดือน" (`/admin/payslips`). An admin picks a month, sees every active
employee, attaches a payslip file (PDF or image) per employee, then presses one button to send the
payslips to each employee over LINE, looping one employee at a time.

## Existing pieces reused

- `payslips` table: one row per (`person_id`, `pay_period`), private `payslips` storage bucket.
- `lib/payslips.ts`: `upload()`, `getDownloadUrl()`.
- `lib/line.ts`: `notifyPerson()` (text push), `line_links` (employee LINE link + `notify_enabled`).
- `components/ui/date-picker.tsx`, `components/ui/table.tsx`, `components/ui/alert-dialog.tsx`.
- Permission resource `employees`: `read` to view the page, `update` to upload/delete/send.
  No new permission resource.

## UI

Route `/admin/payslips`, entry in the admin sidebar.

1. **Month picker** (native month input, default current month). `pay_period` is the first day of the month.
2. **Employee list** for the chosen month: all active employees ("active" means employment status `probation` or `active`), showing employee code, name,
   department, LINE status (linked / not linked), and payslip status.
3. **Attach button** per row: accepts PDF, JPG, PNG; PDF max 10 MB, image max 1 MB (LINE preview limit). Uploads immediately. Signed links live 7 days, after which images stop loading in chat. Attaching to a
   row that already has a file replaces it.
4. **Status marker** per row:
   - none (grey ○): no file attached
   - attached (green ✓): shows file name, with preview and delete actions
   - sent (✉): shows sent date/time
   - failed (⚠): shows the reason
   Replacing the file clears `sent_at` and `send_error`, returning the row to "attached".
5. **Send button** at the top: "ส่งสลิปเงินเดือน (N คน)", N = rows with a file and no `sent_at`.
   Opens a confirmation dialog first. A "ส่งซ้ำเฉพาะที่ล้มเหลว" action resends only failed rows.

## Send behavior

The loop runs on the client, calling `sendOne(personId, payPeriod)` sequentially per eligible row,
so progress shows per row and no single request approaches serverless timeouts.

`sendOne`:
- Not LINE-linked, or `notify_enabled = false`: record `send_error` ("ยังไม่เชื่อม LINE" /
  "ปิดการแจ้งเตือน LINE"), skip.
- Image: push a text message "สลิปเงินเดือน {เดือน ปี}" followed by an `image` message. LINE needs a
  public HTTPS URL, so use a short-lived signed URL of the private bucket object.
- PDF: push a text message containing a signed download link valid 7 days. (LINE cannot push PDF files.)
- On success set `sent_at = now()`, clear `send_error`. On failure set `send_error`; never throw to the
  rest of the loop.
- An unlinked employee never aborts the batch; the final summary lists sent / failed / skipped.

## Data changes (migration)

`payslips`:
- `file_type text not null default 'pdf' check (file_type in ('pdf','image'))`
- `file_mime text` (e.g. `image/jpeg`)
- `file_name text`
- `sent_at timestamptz`
- `send_error text`

Storage bucket `payslips`: `allowed_mime_types` extended with `image/jpeg`, `image/png`.

## Code changes

- `lib/payslip-storage.ts`: accept PDF/JPEG/PNG, 10 MB limit; return path, type, mime, name.
- `lib/payslips.ts`:
  - `upload()` no longer calls `notifyPerson` (**behavior change**: the existing Employee edit dialog
    upload also stops auto-notifying; sending now happens only from the new page).
  - Add `listForPeriod(supabase, payPeriod)` (active employees joined with payslip + LINE link),
    `deleteFor(...)`, `sendOne(...)`.
- `lib/line.ts`: add `pushMessages(personId, messages)` returning a result (`sent` | `skipped` |
  `failed` with reason) instead of swallowing errors; `notifyPerson` keeps its never-throws contract.
- Employee App payslip list/download endpoints continue to work; the list should include image
  payslips (include `file_type` in the response, additive).
- `app/admin/payslips/{page.tsx, actions.ts, payslip-table.tsx}` following existing admin page patterns.

## Error handling

- File type/size rejected with Thai messages (reuse existing wording).
- Upload failure leaves the previous file intact (existing upload-then-swap order is kept).
- Send failures are per row and retryable; the page never shows a whole-batch failure for one row.

## Testing

- Message building: image vs PDF payloads.
- `sendOne`: unlinked, notifications off, LINE API error, success.
- Replacing a file resets `sent_at`/`send_error`.
- Eligible-count logic (file attached and not yet sent) and inactive employees excluded.
- Permission checks: `read` for list, `update` for upload/delete/send.

## Out of scope

Payroll calculation, scheduling/automatic sending, sending to channels other than LINE,
PDF-to-image conversion.
