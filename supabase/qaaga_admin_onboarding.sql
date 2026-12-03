-- =========================================================================
-- QAAGA.COM — CONTROLLED ADMIN ACCOUNT ONBOARDING & LINKING
-- Status: READY FOR REVIEW (DO NOT RUN UNTIL USER HAS COMPLETED REAL OTP AUTH)
--
-- Prerequisites before running this script:
--   1. supabase/qaaga_secure_initialization.sql has already succeeded.
--   2. The administrator (rafsankhan.tv@gmail.com) has completed real email OTP
--      signup/sign-in in Supabase Auth so auth.users contains a confirmed record.
--   3. This script MUST be executed by a privileged SQL Editor / postgres role.
--
-- Security Guarantee:
--   - Refuses (RAISE EXCEPTION) if auth.users does not have a confirmed user
--     with email_confirmed_at IS NOT NULL for 'rafsankhan.tv@gmail.com'.
--   - Links public.profiles.auth_user_id strictly to auth.users.id.
--   - Never grants admin privileges to unverified or nonexistent accounts.
-- =========================================================================

BEGIN;

DO $$
DECLARE
    v_auth_user_id UUID;
    v_confirmed_at TIMESTAMPTZ;
    v_target_email CONSTANT TEXT := 'rafsankhan.tv@gmail.com';
BEGIN
    SELECT u.id, u.email_confirmed_at
    INTO v_auth_user_id, v_confirmed_at
    FROM auth.users u
    WHERE LOWER(u.email) = v_target_email
    ORDER BY u.created_at ASC
    LIMIT 1;

    IF v_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'ABORTED: No auth.users record exists for %. User must sign in via Supabase OTP first.', v_target_email;
    END IF;

    IF v_confirmed_at IS NULL THEN
        RAISE EXCEPTION 'ABORTED: auth.users record (%) for % does not have a confirmed email (email_confirmed_at IS NULL).', v_auth_user_id, v_target_email;
    END IF;

    INSERT INTO public.profiles (
        auth_user_id,
        email,
        full_name,
        role,
        status,
        verified,
        identity_status,
        updated_at
    )
    VALUES (
        v_auth_user_id,
        v_target_email,
        'Rafsan Khan (Super Admin)',
        'admin',
        'active',
        true,
        'verified',
        TIMEZONE('utc', NOW())
    )
    ON CONFLICT (email) DO UPDATE SET
        auth_user_id = EXCLUDED.auth_user_id,
        role = 'admin',
        status = 'active',
        verified = true,
        identity_status = 'verified',
        updated_at = TIMEZONE('utc', NOW());

    INSERT INTO public.admin_activity_logs (
        actor_auth_user_id,
        actor_email,
        action,
        entity_type,
        entity_id,
        details
    )
    VALUES (
        v_auth_user_id,
        v_target_email,
        'ADMIN_ACCOUNT_LINKED',
        'profiles',
        v_auth_user_id::text,
        jsonb_build_object(
            'verified_email_confirmed_at', v_confirmed_at,
            'linked_via', 'qaaga_admin_onboarding.sql'
        )
    );
END $$;

-- Read-back check inside transaction before commit
SELECT
    p.id AS profile_id,
    p.auth_user_id,
    p.email,
    p.role,
    p.status,
    p.verified,
    u.email_confirmed_at
FROM public.profiles p
JOIN auth.users u ON u.id = p.auth_user_id
WHERE LOWER(p.email) = 'rafsankhan.tv@gmail.com';

COMMIT;
