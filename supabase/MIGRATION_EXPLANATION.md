# QAAGA.com — Consolidated Secure Database Initialization & Onboarding Guide

> **Notice:** No SQL has been executed against the live Supabase database yet. Review these scripts first and approve execution when ready. Existing private bucket `"qaaga store"` and its contents are preserved untouched.

---

## 1. Generated Files

1. `supabase/qaaga_secure_initialization.sql`
   - Atomic (`BEGIN; ... COMMIT;`) initialization of all 12 application tables, indexes, foreign keys, `public.listings` view (`WITH (security_invoker = true)`), hardened RLS helper functions & triggers, strict RLS policies, 4 QAAGA Storage buckets (10 MB limit & MIME allowlists), Storage object policies, and `supabase_realtime` publication membership.
   - **Does NOT seed any admin user** and contains **zero hardcoded email admin bypasses**.
2. `supabase/qaaga_admin_onboarding.sql`
   - Post-OTP verification script to strictly link a confirmed `auth.users(id)` record (`email_confirmed_at IS NOT NULL`) to `public.profiles.auth_user_id`, assign `role = 'admin'`, and record an entry in `public.admin_activity_logs`.
   - Aborts immediately via `RAISE EXCEPTION` if the Auth user does not exist or has not verified their email.
3. `supabase/qaaga_readonly_verification.sql`
   - Strictly `SELECT`-only verification queries to confirm RLS enablement, `security_invoker`, constraints, policies, trigger hardening, Storage buckets (including preserved `"qaaga store"`), Realtime publication membership, and verified admin linkage.
4. Original reference files (`supabase/schema.sql` and `supabase/migrations/20261114_security_rls_and_schema_fix.sql`) were **not overwritten**.

---

## 2. Security Remediation Summary (Fixes Verified in Generated SQL)

| Finding | Original Vulnerability | Hardened Fix Implemented |
| :--- | :--- | :--- |
| **Unlinked Admin Seed** | `schema.sql` inserted `rafsankhan.tv@gmail.com` as `admin` before `auth.users` existed, with no `auth_user_id` FK. | Removed unlinked seed from initialization; added `auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE` and `qaaga_admin_onboarding.sql`. |
| **Hardcoded Email Bypass** | `is_admin()` returned `true` solely if `jwt.email = 'rafsankhan.tv@gmail.com'`. | Removed email bypass. `is_admin()` requires `auth.uid() IS NOT NULL`, `auth.users.email_confirmed_at IS NOT NULL`, `profiles.auth_user_id = auth.uid()`, `role = 'admin'`, and `status = 'active'`. |
| **Empty-String Anon Leak** | `current_user_email()` returned `''`, causing `COALESCE(col, '') = current_user_email()` to evaluate `'' = ''` (`TRUE`) for unauthenticated requests on `bookings`, `threads`, `messages`, and `reviews`. | `current_user_email()` now returns `NULL` when unauthenticated. Removed all `COALESCE(col, '')` comparisons and added explicit `auth.uid() IS NOT NULL` + `IS NOT NULL` checks. |
| **View RLS Bypass** | `public.listings` view lacked `security_invoker = true`, bypassing RLS on `public.properties`. | Recreated `public.listings` with `WITH (security_invoker = true)`. |
| **Booking Price / Status Tampering** | Customers could insert `'Accepted'` bookings, forge `host_email`, or edit `total_usd` via PostgREST. | `bookings_insert_authenticated_pending_only` enforces `status = 'Pending'` and verifies active `properties.host_email`; `trg_enforce_booking_update_rules` prevents non-hosts/non-admins from modifying price/dates/host or approving bookings. |
| **Payment & KYC Self-Approval** | Customers could insert `payment_records.status = 'verified'` or `identity_verifications.status = 'approved'`. | Enforced `status = 'pending_review'` on payment insert (requiring booking ownership) and `status = 'pending' AND reviewed_by IS NULL` on KYC insert. |
| **Message Impersonation & Notification Spam** | Any participant could insert `sender = 'admin'` or `'host'`; any user could insert notifications for other users. | `messages_insert_verified_sender_role` ties `sender = 'guest'` strictly to `customer` and `sender = 'host'` strictly to `host`; `notifications_insert_admin_only` restricts inserts to verified admins / server secret key, and `trg_enforce_notification_update_rules` limits recipient updates to `read`. |
| **Storage KYC Folder Spoofing** | Authenticated users could upload into another user's folder inside `qaaga-verifications`; buckets lacked size/MIME limits. | Scoped `qaaga_storage_insert`/`read` on `qaaga-verifications` strictly to `(storage.foldername(name))[1] = auth.uid()::text` (or caller's email); configured 10 MB limit (`10485760`) and strict MIME allowlists while preserving `"qaaga store"`. |
| **Privilege Trigger Bypass** | `prevent_profile_privilege_escalation()` skipped checks when `current_user_email() = ''`. | Replaced with explicit `is_service_context()` checking `auth.role() = 'service_role'` or privileged migration roles (`postgres`, `supabase_admin`). |
| **Realtime CDC Missing** | `supabase_realtime` publication did not include QAAGA tables. | Added `properties`, `bookings`, `messages`, and `notifications` idempotently to `supabase_realtime`. |

---

## 3. Safe Execution Order (Manual Approval Required)

1. **Initialize Schema, Hardened RLS, Buckets & Realtime**:
   Run `supabase/qaaga_secure_initialization.sql` in the Supabase SQL Editor.
2. **Verify Empty Hardened Database**:
   Run `supabase/qaaga_readonly_verification.sql` (Sections 1–8) to confirm 12 tables, RLS enabled, `security_invoker`, 4 new buckets + preserved `"qaaga store"`, and 4 Realtime publication tables.
3. **Create Real Confirmed Admin User**:
   Have `rafsankhan.tv@gmail.com` sign up / verify email via Supabase Auth OTP (`/login` or `signInWithOtp`), creating a verified row in `auth.users` (`email_confirmed_at IS NOT NULL`).
4. **Link & Promote Admin Account**:
   Run `supabase/qaaga_admin_onboarding.sql` in the Supabase SQL Editor. It aborts unless `auth.users` has a confirmed record for `rafsankhan.tv@gmail.com`, links `profiles.auth_user_id`, and writes an entry to `admin_activity_logs`.
5. **Final Read-Only Verification**:
   Run Section 9 of `supabase/qaaga_readonly_verification.sql` and test `GET /api/health` (`HTTP 200`).

---

## 4. Rollback Guidance

- **During execution**: Both initialization and onboarding scripts are wrapped in `BEGIN; ... COMMIT;`. Any SQL error automatically rolls back the entire transaction with zero partial changes.
- **After initialization (before live traffic)**: Because no user data exists prior to launch (`0` tables, `0` auth users), only the 4 newly added QAAGA buckets and 12 new `public` tables exist alongside your preserved `"qaaga store"` bucket. Reverting requires dropping only the newly created `public.*` tables/view/functions or restoring a Supabase point-in-time backup—leaving `"qaaga store"` completely intact.
- **Revoking admin access cleanly**:
  ```sql
  UPDATE public.profiles SET role = 'customer', updated_at = NOW()
  WHERE LOWER(email) = 'rafsankhan.tv@gmail.com';
  ```
  Because the email bypass was removed from `is_admin()`, demoting or suspending the DB row immediately revokes admin access across all RLS policies and server APIs.
