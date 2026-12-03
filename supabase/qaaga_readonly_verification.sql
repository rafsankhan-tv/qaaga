-- =========================================================================
-- QAAGA.COM — STRICTLY READ-ONLY VERIFICATION SUITE
-- Safe to run after qaaga_secure_initialization.sql and/or qaaga_admin_onboarding.sql.
-- Performs SELECT queries ONLY. Zero writes or mutations.
-- =========================================================================

-- 1. Verify all 12 tables exist in public schema with Row Level Security enabled
SELECT
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
      'profiles', 'identity_verifications', 'properties', 'property_availability',
      'bookings', 'payment_records', 'reviews', 'threads', 'messages',
      'notifications', 'site_branding', 'admin_activity_logs'
  )
ORDER BY tablename;

-- 2. Verify public.listings view exists and enforces security_invoker = true
SELECT
    c.relname AS view_name,
    c.relkind,
    c.reloptions
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'listings';

-- 3. Verify foreign keys and unique constraints on profiles/properties/bookings/messages
SELECT
    tc.table_name,
    tc.constraint_name,
    tc.constraint_type
FROM information_schema.table_constraints tc
WHERE tc.table_schema = 'public'
  AND tc.table_name IN (
      'profiles', 'identity_verifications', 'properties', 'property_availability',
      'bookings', 'payment_records', 'reviews', 'threads', 'messages', 'notifications'
  )
ORDER BY tc.table_name, tc.constraint_type, tc.constraint_name;

-- 4. Audit all RLS policies (ensure zero unrestricted USING (true) write policies or '' fallbacks)
SELECT
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, cmd, policyname;

-- 5. Verify helper functions & triggers (check prosecdef and fixed search_path)
SELECT
    p.proname AS function_name,
    p.prosecdef AS security_definer,
    p.proconfig AS config_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'current_user_email',
      'is_admin',
      'is_service_context',
      'prevent_profile_privilege_escalation',
      'enforce_booking_update_rules',
      'enforce_notification_update_rules'
  )
ORDER BY p.proname;

SELECT
    event_object_table AS table_name,
    trigger_name,
    event_manipulation,
    action_timing
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

-- 6. Verify Storage buckets (4 QAAGA buckets + preserved private 'qaaga store')
SELECT
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
FROM storage.buckets
ORDER BY id;

-- 7. Verify Storage object RLS policies
SELECT
    policyname,
    cmd,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
ORDER BY policyname;

-- 8. Verify Supabase Realtime publication membership
SELECT
    pubname,
    schemaname,
    tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND schemaname = 'public'
ORDER BY tablename;

-- 9. Verify zero orphan unlinked admin profiles exist prior to admin onboarding
-- (After onboarding, confirms admin is strictly linked to a confirmed auth.users record)
SELECT
    p.id AS profile_id,
    p.auth_user_id,
    p.email,
    p.role,
    p.status,
    p.verified,
    u.email_confirmed_at
FROM public.profiles p
LEFT JOIN auth.users u ON u.id = p.auth_user_id
WHERE p.role = 'admin';
