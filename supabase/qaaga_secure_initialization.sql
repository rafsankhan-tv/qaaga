-- =========================================================================
-- QAAGA.COM — HARDENED DATABASE INITIALIZATION & SECURITY MIGRATION
-- Target: Supabase PostgreSQL, Auth, RLS, Storage & Realtime
-- Status: READY FOR REVIEW (DO NOT RUN WITHOUT EXPLICIT APPROVAL)
--
-- Security Guarantees:
--   1. NO hardcoded/unlinked admin profile seed or email-only admin bypass.
--   2. profiles.auth_user_id strictly linked to auth.users(id) ON DELETE CASCADE.
--   3. current_user_email() returns NULL (never '') when unauthenticated.
--   4. Zero COALESCE(col, '') ownership comparisons across all RLS policies.
--   5. public.listings view enforces WITH (security_invoker = true).
--   6. Preserves existing private Storage bucket "qaaga store" and all existing rows.
--
-- Rollback Guidance:
--   - Statements run atomically inside BEGIN ... COMMIT. Any error aborts cleanly.
--   - If needed after commit, drop newly created policies/functions or restore
--     prior snapshot without touching existing unrelated buckets ("qaaga store").
-- =========================================================================

BEGIN;

-- -------------------------------------------------------------------------
-- 0. EXTENSIONS
-- -------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -------------------------------------------------------------------------
-- 1. PROFILES TABLE (Linked to auth.users.id — NO Unlinked Admin Seed)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL DEFAULT 'Member',
    phone TEXT,
    city TEXT DEFAULT 'Kuala Lumpur',
    country TEXT DEFAULT 'Malaysia',
    avatar_url TEXT,
    bio TEXT,
    role TEXT NOT NULL CHECK (role IN ('customer', 'guest', 'host', 'admin')) DEFAULT 'customer',
    status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'pending')) DEFAULT 'active',
    verified BOOLEAN NOT NULL DEFAULT false,
    identity_status TEXT NOT NULL CHECK (identity_status IN ('unverified', 'pending', 'verified', 'rejected')) DEFAULT 'unverified',
    emergency_contact TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

-- Idempotent additive column if migrating an older table
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_profiles_auth_user_id ON public.profiles(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- -------------------------------------------------------------------------
-- 2. IDENTITY VERIFICATIONS (Private KYC Documents)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    user_email TEXT NOT NULL REFERENCES public.profiles(email) ON DELETE CASCADE,
    user_name TEXT NOT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN ('passport', 'national_id', 'driving_license')),
    document_front_url TEXT NOT NULL,
    document_back_url TEXT,
    selfie_url TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
    rejection_reason TEXT,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.identity_verifications
    ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_id_verifications_auth_uid ON public.identity_verifications(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_id_verifications_email_lower ON public.identity_verifications(LOWER(user_email));
CREATE INDEX IF NOT EXISTS idx_id_verifications_status ON public.identity_verifications(status);

-- -------------------------------------------------------------------------
-- 3. PROPERTIES & LISTINGS TABLE
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.properties (
    id TEXT PRIMARY KEY,
    host_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    host_email TEXT NOT NULL,
    host_name TEXT NOT NULL DEFAULT 'Verified Host',
    title TEXT NOT NULL,
    description TEXT,
    property_type TEXT NOT NULL DEFAULT 'Apartment' CHECK (property_type IN ('Apartment', 'Studio', 'Private Room', 'Sky Condo', 'Villa', 'Suite', 'Penthouse')),
    room_type TEXT DEFAULT 'Entire place' CHECK (room_type IN ('Entire place', 'Private room', 'Shared room')),
    category TEXT NOT NULL DEFAULT 'stay' CHECK (category IN ('stay', 'experiences', 'services')),
    city TEXT NOT NULL DEFAULT 'Kuala Lumpur',
    area TEXT NOT NULL DEFAULT 'Bukit Bintang',
    address TEXT,
    latitude DOUBLE PRECISION DEFAULT 3.1466,
    longitude DOUBLE PRECISION DEFAULT 101.7115,
    two_night_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 120.00 CHECK (two_night_price_usd >= 0),
    price_daily NUMERIC(10, 2) NOT NULL DEFAULT 60.00 CHECK (price_daily >= 0),
    price_weekly NUMERIC(10, 2) DEFAULT 380.00,
    price_monthly NUMERIC(10, 2) DEFAULT 1400.00,
    currency TEXT NOT NULL DEFAULT 'USD',
    max_guests INTEGER NOT NULL DEFAULT 2 CHECK (max_guests >= 1),
    bedrooms TEXT NOT NULL DEFAULT '1 bedroom',
    bathrooms INTEGER NOT NULL DEFAULT 1 CHECK (bathrooms >= 0),
    beds INTEGER NOT NULL DEFAULT 1 CHECK (beds >= 0),
    square_feet INTEGER DEFAULT 650,
    rating NUMERIC(3, 2) DEFAULT 5.00,
    reviews_count INTEGER DEFAULT 0,
    guest_favorite BOOLEAN DEFAULT false,
    in_popular_kl BOOLEAN DEFAULT true,
    is_featured BOOLEAN DEFAULT false,
    status TEXT NOT NULL CHECK (status IN ('active', 'inactive', 'pending_approval', 'rejected')) DEFAULT 'active',
    image TEXT NOT NULL,
    gallery TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    amenities TEXT[] NOT NULL DEFAULT ARRAY['High-speed WiFi', 'Air conditioning', 'Furnished kitchen', 'Washing machine']::TEXT[],
    facilities JSONB DEFAULT '{"wifi": true, "ac": true, "kitchen": true, "pool": true, "gym": true, "parking": false}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.properties
    ADD COLUMN IF NOT EXISTS host_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_properties_host_uid ON public.properties(host_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_properties_host_email_lower ON public.properties(LOWER(host_email));
CREATE INDEX IF NOT EXISTS idx_properties_status ON public.properties(status);
CREATE INDEX IF NOT EXISTS idx_properties_category ON public.properties(category);
CREATE INDEX IF NOT EXISTS idx_properties_area ON public.properties(area);

-- Hardened View: security_invoker = true ensures caller's RLS applies on public.properties
CREATE OR REPLACE VIEW public.listings
WITH (security_invoker = true) AS
SELECT * FROM public.properties;

-- -------------------------------------------------------------------------
-- 4. PROPERTY AVAILABILITY & CALENDAR
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.property_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    is_available BOOLEAN NOT NULL DEFAULT true,
    custom_price NUMERIC(10, 2),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    UNIQUE(property_id, date)
);

CREATE INDEX IF NOT EXISTS idx_availability_lookup ON public.property_availability(property_id, date);

-- -------------------------------------------------------------------------
-- 5. BOOKINGS & RESERVATIONS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
    id TEXT PRIMARY KEY,
    confirmation_code TEXT UNIQUE NOT NULL,
    property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
    listing_id TEXT,
    title TEXT NOT NULL,
    area TEXT NOT NULL,
    image TEXT NOT NULL,
    customer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    customer_email TEXT NOT NULL,
    guest_email TEXT,
    customer_name TEXT NOT NULL,
    guest_name TEXT,
    customer_phone TEXT,
    host_email TEXT NOT NULL,
    host_name TEXT NOT NULL,
    check_in DATE NOT NULL,
    check_out DATE NOT NULL,
    check_in_label TEXT,
    nights INTEGER NOT NULL DEFAULT 1 CHECK (nights >= 1),
    guests INTEGER NOT NULL DEFAULT 1 CHECK (guests >= 1),
    adults INTEGER DEFAULT 1,
    children INTEGER DEFAULT 0,
    infants INTEGER DEFAULT 0,
    pets INTEGER DEFAULT 0,
    total_usd NUMERIC(10, 2) NOT NULL CHECK (total_usd >= 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL CHECK (status IN ('Pending', 'Confirmed', 'Accepted', 'Rejected', 'Cancelled', 'Completed')) DEFAULT 'Pending',
    cancellation_reason TEXT,
    cancelled_by TEXT,
    cancelled_at TIMESTAMPTZ,
    special_requests TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    CHECK (check_out > check_in)
);

ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS customer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_customer_uid ON public.bookings(customer_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_customer_lower ON public.bookings(LOWER(customer_email));
CREATE INDEX IF NOT EXISTS idx_bookings_host_lower ON public.bookings(LOWER(host_email));
CREATE INDEX IF NOT EXISTS idx_bookings_property ON public.bookings(property_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status);

-- -------------------------------------------------------------------------
-- 6. PAYMENT RECORDS & PROOFS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id TEXT NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    payer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    payment_method TEXT NOT NULL CHECK (payment_method IN ('bank_transfer', 'wise', 'tng_ewallet', 'cash_checkin', 'card', 'other')),
    transaction_reference TEXT,
    proof_image_url TEXT NOT NULL,
    payer_name TEXT NOT NULL,
    payer_email TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending_review', 'verified', 'rejected')) DEFAULT 'pending_review',
    host_notes TEXT,
    admin_notes TEXT,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.payment_records
    ADD COLUMN IF NOT EXISTS payer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payment_records_booking ON public.payment_records(booking_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_payer_lower ON public.payment_records(LOWER(payer_email));
CREATE INDEX IF NOT EXISTS idx_payment_records_status ON public.payment_records(status);

-- -------------------------------------------------------------------------
-- 7. REVIEWS & RATINGS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id TEXT REFERENCES public.properties(id) ON DELETE CASCADE,
    listing_id TEXT,
    reviewer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewer_email TEXT NOT NULL,
    author TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.reviews
    ADD COLUMN IF NOT EXISTS reviewer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.reviews
    ADD COLUMN IF NOT EXISTS reviewer_email TEXT;

CREATE INDEX IF NOT EXISTS idx_reviews_property ON public.reviews(property_id);
CREATE INDEX IF NOT EXISTS idx_reviews_listing ON public.reviews(listing_id);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewer_uid ON public.reviews(reviewer_auth_user_id);

-- -------------------------------------------------------------------------
-- 8. THREADS & MESSAGES
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.threads (
    id TEXT PRIMARY KEY,
    customer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    host_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    customer_email TEXT NOT NULL,
    host_email TEXT NOT NULL,
    host_name TEXT NOT NULL,
    listing_title TEXT NOT NULL,
    listing_image TEXT NOT NULL,
    unread BOOLEAN NOT NULL DEFAULT false,
    last_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.threads
    ADD COLUMN IF NOT EXISTS customer_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.threads
    ADD COLUMN IF NOT EXISTS host_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.threads
    ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE public.threads
    ADD COLUMN IF NOT EXISTS host_email TEXT;

CREATE INDEX IF NOT EXISTS idx_threads_customer_uid ON public.threads(customer_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_threads_host_uid ON public.threads(host_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_threads_customer_lower ON public.threads(LOWER(customer_email));
CREATE INDEX IF NOT EXISTS idx_threads_host_lower ON public.threads(LOWER(host_email));

CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id TEXT NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
    sender_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    sender TEXT NOT NULL CHECK (sender IN ('host', 'guest', 'admin')),
    text TEXT NOT NULL,
    time TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS sender_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_messages_thread ON public.messages(thread_id, created_at);

-- -------------------------------------------------------------------------
-- 9. NOTIFICATIONS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'system',
    link TEXT,
    read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS recipient_auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_uid ON public.notifications(recipient_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_lower ON public.notifications(LOWER(recipient_email));

-- -------------------------------------------------------------------------
-- 10. SITE BRANDING
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_branding (
    id TEXT PRIMARY KEY DEFAULT 'default_branding',
    logo_url TEXT,
    favicon_url TEXT,
    alt_text TEXT DEFAULT 'qaaga.com',
    fallback_text TEXT DEFAULT 'qaaga',
    fallback_domain TEXT DEFAULT '.com',
    show_text_when_removed BOOLEAN DEFAULT true,
    size TEXT DEFAULT 'md',
    blend_multiply BOOLEAN DEFAULT false,
    revision BIGINT DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

-- Safe non-privileged default branding row
INSERT INTO public.site_branding (id, logo_url, favicon_url, alt_text, fallback_text, fallback_domain)
VALUES ('default_branding', NULL, NULL, 'qaaga.com', 'qaaga', '.com')
ON CONFLICT (id) DO NOTHING;

-- -------------------------------------------------------------------------
-- 11. ADMIN ACTIVITY LOGS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON public.admin_activity_logs(created_at DESC);

-- -------------------------------------------------------------------------
-- 12. ENABLE ROW LEVEL SECURITY ON ALL 12 TABLES
-- -------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

-- -------------------------------------------------------------------------
-- 13. HARDENED SECURITY HELPER FUNCTIONS & TRIGGERS
-- -------------------------------------------------------------------------
-- Returns NULL (NEVER '') for unauthenticated callers so `col = current_user_email()` is never TRUE for anon.
CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT AS $$
BEGIN
    RETURN NULLIF(LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', ''))), '');
END;
$$ LANGUAGE plpgsql STABLE SET search_path = public;

-- Checks active admin authority ONLY via linked auth.users(id) + confirmed email + active DB admin role.
-- ZERO hardcoded email bypasses.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN false;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN auth.users u ON u.id = p.auth_user_id
        WHERE p.auth_user_id = auth.uid()
          AND u.email_confirmed_at IS NOT NULL
          AND LOWER(p.email) = LOWER(u.email)
          AND p.role = 'admin'
          AND p.status = 'active'
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Helper: true only when running as privileged server service_role or DB owner migration
CREATE OR REPLACE FUNCTION public.is_service_context()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN auth.role() = 'service_role'
        OR current_user IN ('postgres', 'supabase_admin');
END;
$$ LANGUAGE plpgsql STABLE SET search_path = public;

-- Trigger 1: Prevent self-service role escalation, email spoofing, or status tampering on profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER AS $$
BEGIN
    IF public.is_service_context() OR public.is_admin() THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required to modify profiles.';
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.auth_user_id := auth.uid();
        IF NEW.role = 'admin' THEN
            RAISE EXCEPTION 'Forbidden: Only verified administrators can assign admin role.';
        END IF;
        NEW.verified := false;
        NEW.status := 'active';
        NEW.identity_status := 'unverified';
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.role IS DISTINCT FROM OLD.role AND NEW.role = 'admin' THEN
            RAISE EXCEPTION 'Forbidden: Only verified administrators can assign admin role.';
        END IF;
        NEW.auth_user_id := OLD.auth_user_id;
        NEW.email := OLD.email;
        NEW.verified := OLD.verified;
        NEW.status := OLD.status;
        NEW.identity_status := OLD.identity_status;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Trigger 2: Prevent customers from approving their own bookings or altering price/host ownership
CREATE OR REPLACE FUNCTION public.enforce_booking_update_rules()
RETURNS TRIGGER AS $$
DECLARE
    caller_uid UUID := auth.uid();
    caller_email TEXT := public.current_user_email();
    is_host_owner BOOLEAN := false;
    is_customer_owner BOOLEAN := false;
BEGIN
    IF public.is_service_context() OR public.is_admin() THEN
        RETURN NEW;
    END IF;

    IF caller_uid IS NULL OR caller_email IS NULL THEN
        RAISE EXCEPTION 'Authentication required to update bookings.';
    END IF;

    is_customer_owner := (OLD.customer_auth_user_id = caller_uid OR LOWER(OLD.customer_email) = caller_email);
    is_host_owner := EXISTS (
        SELECT 1 FROM public.properties pr
        WHERE pr.id = OLD.property_id
          AND (pr.host_auth_user_id = caller_uid OR LOWER(pr.host_email) = caller_email)
    );

    -- Immutable core fields for all non-admins
    IF NEW.property_id IS DISTINCT FROM OLD.property_id
       OR LOWER(NEW.customer_email) IS DISTINCT FROM LOWER(OLD.customer_email)
       OR LOWER(NEW.host_email) IS DISTINCT FROM LOWER(OLD.host_email)
       OR NEW.total_usd IS DISTINCT FROM OLD.total_usd
       OR NEW.check_in IS DISTINCT FROM OLD.check_in
       OR NEW.check_out IS DISTINCT FROM OLD.check_out
       OR NEW.nights IS DISTINCT FROM OLD.nights
       OR NEW.guests IS DISTINCT FROM OLD.guests THEN
        RAISE EXCEPTION 'Forbidden: Core booking terms, pricing, and host ownership are immutable.';
    END IF;

    IF is_customer_owner AND NOT is_host_owner THEN
        IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'Cancelled' THEN
            RAISE EXCEPTION 'Forbidden: Customers can only cancel bookings, not approve or complete them.';
        END IF;
    ELSIF NOT is_host_owner THEN
        RAISE EXCEPTION 'Forbidden: Only booking participants may update booking status.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_booking_update_rules ON public.bookings;
CREATE TRIGGER trg_enforce_booking_update_rules
    BEFORE UPDATE ON public.bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_booking_update_rules();

-- Trigger 3: Restrict non-admin notification updates strictly to marking `read`
CREATE OR REPLACE FUNCTION public.enforce_notification_update_rules()
RETURNS TRIGGER AS $$
BEGIN
    IF public.is_service_context() OR public.is_admin() THEN
        RETURN NEW;
    END IF;

    IF NEW.recipient_email IS DISTINCT FROM OLD.recipient_email
       OR NEW.recipient_auth_user_id IS DISTINCT FROM OLD.recipient_auth_user_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.message IS DISTINCT FROM OLD.message
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.link IS DISTINCT FROM OLD.link THEN
        RAISE EXCEPTION 'Forbidden: Recipients can only update notification read status.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_enforce_notification_update_rules ON public.notifications;
CREATE TRIGGER trg_enforce_notification_update_rules
    BEFORE UPDATE ON public.notifications
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_notification_update_rules();

-- -------------------------------------------------------------------------
-- 14. DROP ANY EXISTING POLICIES ON QAAGA TABLES FOR IDEMPOTENCY
-- -------------------------------------------------------------------------
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN (
              'profiles', 'identity_verifications', 'properties', 'property_availability',
              'bookings', 'payment_records', 'reviews', 'threads', 'messages',
              'notifications', 'site_branding', 'admin_activity_logs'
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;

-- -------------------------------------------------------------------------
-- 15. HARDENED ROW LEVEL SECURITY POLICIES
-- -------------------------------------------------------------------------

-- A. PROFILES
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                auth_user_id = auth.uid()
                OR (auth_user_id IS NULL AND public.current_user_email() IS NOT NULL AND LOWER(email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "profiles_insert_self" ON public.profiles
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND auth_user_id = auth.uid()
            AND public.current_user_email() IS NOT NULL
            AND LOWER(email) = public.current_user_email()
            AND role IN ('customer', 'guest', 'host')
            AND verified = false
            AND status = 'active'
            AND identity_status = 'unverified'
        )
        OR public.is_admin()
    );

CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND auth_user_id = auth.uid()
            AND public.current_user_email() IS NOT NULL
            AND LOWER(email) = public.current_user_email()
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND auth_user_id = auth.uid()
            AND public.current_user_email() IS NOT NULL
            AND LOWER(email) = public.current_user_email()
            AND role IN ('customer', 'guest', 'host')
        )
        OR public.is_admin()
    );

-- B. IDENTITY VERIFICATIONS
CREATE POLICY "id_verif_select_owner_or_admin" ON public.identity_verifications
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(user_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "id_verif_insert_owner_pending_only" ON public.identity_verifications
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND public.current_user_email() IS NOT NULL
            AND LOWER(user_email) = public.current_user_email()
            AND (auth_user_id IS NULL OR auth_user_id = auth.uid())
            AND status = 'pending'
            AND reviewed_by IS NULL
            AND reviewed_at IS NULL
        )
        OR public.is_admin()
    );

CREATE POLICY "id_verif_update_admin_only" ON public.identity_verifications
    FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- C. PROPERTIES
CREATE POLICY "properties_select_public_active_or_owner_admin" ON public.properties
    FOR SELECT USING (
        status = 'active'
        OR (
            auth.uid() IS NOT NULL
            AND (
                host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(host_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "properties_insert_host_or_admin" ON public.properties
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND public.current_user_email() IS NOT NULL
            AND LOWER(host_email) = public.current_user_email()
            AND (host_auth_user_id IS NULL OR host_auth_user_id = auth.uid())
            AND EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.auth_user_id = auth.uid()
                  AND LOWER(p.email) = public.current_user_email()
                  AND p.role IN ('host', 'admin')
                  AND p.status = 'active'
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "properties_update_owner_or_admin" ON public.properties
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(host_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND (
                host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(host_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "properties_delete_owner_or_admin" ON public.properties
    FOR DELETE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(host_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

-- D. PROPERTY AVAILABILITY
CREATE POLICY "availability_select_visible_properties" ON public.property_availability
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.properties pr
            WHERE pr.id = property_availability.property_id
              AND (
                  pr.status = 'active'
                  OR (
                      auth.uid() IS NOT NULL
                      AND (
                          pr.host_auth_user_id = auth.uid()
                          OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                      )
                  )
                  OR public.is_admin()
              )
        )
    );

CREATE POLICY "availability_insert_owner_or_admin" ON public.property_availability
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.properties pr
                WHERE pr.id = property_availability.property_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "availability_update_owner_or_admin" ON public.property_availability
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.properties pr
                WHERE pr.id = property_availability.property_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.properties pr
                WHERE pr.id = property_availability.property_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "availability_delete_owner_or_admin" ON public.property_availability
    FOR DELETE USING (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.properties pr
                WHERE pr.id = property_availability.property_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    );

-- E. BOOKINGS (Zero NULL/empty-string matches; Pending-only on customer insert)
CREATE POLICY "bookings_select_participants_or_admin" ON public.bookings
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND (
                    LOWER(customer_email) = public.current_user_email()
                    OR (guest_email IS NOT NULL AND LOWER(guest_email) = public.current_user_email())
                ))
                OR EXISTS (
                    SELECT 1 FROM public.properties pr
                    WHERE pr.id = bookings.property_id
                      AND (
                          pr.host_auth_user_id = auth.uid()
                          OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                      )
                )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "bookings_insert_authenticated_pending_only" ON public.bookings
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND public.current_user_email() IS NOT NULL
            AND LOWER(customer_email) = public.current_user_email()
            AND (customer_auth_user_id IS NULL OR customer_auth_user_id = auth.uid())
            AND status = 'Pending'
            AND EXISTS (
                SELECT 1 FROM public.properties pr
                WHERE pr.id = bookings.property_id
                  AND pr.status = 'active'
                  AND LOWER(pr.host_email) = LOWER(bookings.host_email)
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "bookings_update_participants_or_admin" ON public.bookings
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(customer_email) = public.current_user_email())
                OR EXISTS (
                    SELECT 1 FROM public.properties pr
                    WHERE pr.id = bookings.property_id
                      AND (
                          pr.host_auth_user_id = auth.uid()
                          OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                      )
                )
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(customer_email) = public.current_user_email())
                OR EXISTS (
                    SELECT 1 FROM public.properties pr
                    WHERE pr.id = bookings.property_id
                      AND (
                          pr.host_auth_user_id = auth.uid()
                          OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                      )
                )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "bookings_delete_admin_only" ON public.bookings
    FOR DELETE USING (public.is_admin());

-- F. PAYMENT RECORDS (Pending review on insert; host of property or admin verifies)
CREATE POLICY "payments_select_participants_or_admin" ON public.payment_records
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                payer_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(payer_email) = public.current_user_email())
                OR EXISTS (
                    SELECT 1
                    FROM public.bookings b
                    JOIN public.properties pr ON pr.id = b.property_id
                    WHERE b.id = payment_records.booking_id
                      AND (
                          b.customer_auth_user_id = auth.uid()
                          OR pr.host_auth_user_id = auth.uid()
                          OR (public.current_user_email() IS NOT NULL AND (
                              LOWER(b.customer_email) = public.current_user_email()
                              OR LOWER(pr.host_email) = public.current_user_email()
                          ))
                      )
                )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "payments_insert_payer_pending_only" ON public.payment_records
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND public.current_user_email() IS NOT NULL
            AND LOWER(payer_email) = public.current_user_email()
            AND (payer_auth_user_id IS NULL OR payer_auth_user_id = auth.uid())
            AND status = 'pending_review'
            AND EXISTS (
                SELECT 1 FROM public.bookings b
                WHERE b.id = payment_records.booking_id
                  AND (b.customer_auth_user_id = auth.uid() OR LOWER(b.customer_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "payments_update_host_or_admin" ON public.payment_records
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1
                FROM public.bookings b
                JOIN public.properties pr ON pr.id = b.property_id
                WHERE b.id = payment_records.booking_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1
                FROM public.bookings b
                JOIN public.properties pr ON pr.id = b.property_id
                WHERE b.id = payment_records.booking_id
                  AND (
                      pr.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND LOWER(pr.host_email) = public.current_user_email())
                  )
            )
        )
        OR public.is_admin()
    );

-- G. REVIEWS
CREATE POLICY "reviews_select_public" ON public.reviews
    FOR SELECT USING (true);

CREATE POLICY "reviews_insert_authenticated" ON public.reviews
    FOR INSERT WITH CHECK (
        auth.uid() IS NOT NULL
        AND public.current_user_email() IS NOT NULL
        AND reviewer_email IS NOT NULL
        AND LOWER(reviewer_email) = public.current_user_email()
        AND (reviewer_auth_user_id IS NULL OR reviewer_auth_user_id = auth.uid())
    );

CREATE POLICY "reviews_delete_owner_or_admin" ON public.reviews
    FOR DELETE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                reviewer_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND reviewer_email IS NOT NULL AND LOWER(reviewer_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

-- H. THREADS & MESSAGES (Strict participant checks; blocks sender impersonation)
CREATE POLICY "threads_select_participants_or_admin" ON public.threads
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND (
                    (customer_email IS NOT NULL AND LOWER(customer_email) = public.current_user_email())
                    OR (host_email IS NOT NULL AND LOWER(host_email) = public.current_user_email())
                ))
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "threads_insert_authenticated_participant" ON public.threads
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND public.current_user_email() IS NOT NULL
            AND customer_email IS NOT NULL
            AND host_email IS NOT NULL
            AND (
                LOWER(customer_email) = public.current_user_email()
                OR LOWER(host_email) = public.current_user_email()
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "threads_update_participants_or_admin" ON public.threads
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND (
                    (customer_email IS NOT NULL AND LOWER(customer_email) = public.current_user_email())
                    OR (host_email IS NOT NULL AND LOWER(host_email) = public.current_user_email())
                ))
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND (
                customer_auth_user_id = auth.uid()
                OR host_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND (
                    (customer_email IS NOT NULL AND LOWER(customer_email) = public.current_user_email())
                    OR (host_email IS NOT NULL AND LOWER(host_email) = public.current_user_email())
                ))
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "messages_select_participants_or_admin" ON public.messages
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM public.threads t
                WHERE t.id = messages.thread_id
                  AND (
                      t.customer_auth_user_id = auth.uid()
                      OR t.host_auth_user_id = auth.uid()
                      OR (public.current_user_email() IS NOT NULL AND (
                          (t.customer_email IS NOT NULL AND LOWER(t.customer_email) = public.current_user_email())
                          OR (t.host_email IS NOT NULL AND LOWER(t.host_email) = public.current_user_email())
                      ))
                  )
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "messages_insert_verified_sender_role" ON public.messages
    FOR INSERT WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND (sender_auth_user_id IS NULL OR sender_auth_user_id = auth.uid())
            AND EXISTS (
                SELECT 1 FROM public.threads t
                WHERE t.id = messages.thread_id
                  AND (
                      (
                          sender = 'guest'
                          AND (
                              t.customer_auth_user_id = auth.uid()
                              OR (public.current_user_email() IS NOT NULL AND t.customer_email IS NOT NULL AND LOWER(t.customer_email) = public.current_user_email())
                          )
                      )
                      OR (
                          sender = 'host'
                          AND (
                              t.host_auth_user_id = auth.uid()
                              OR (public.current_user_email() IS NOT NULL AND t.host_email IS NOT NULL AND LOWER(t.host_email) = public.current_user_email())
                          )
                      )
                  )
            )
        )
        OR public.is_admin()
    );

-- I. NOTIFICATIONS (Only admins/service_role can dispatch; recipients only read/mark read)
CREATE POLICY "notifications_select_recipient_or_admin" ON public.notifications
    FOR SELECT USING (
        (
            auth.uid() IS NOT NULL
            AND (
                recipient_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(recipient_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "notifications_update_recipient_or_admin" ON public.notifications
    FOR UPDATE USING (
        (
            auth.uid() IS NOT NULL
            AND (
                recipient_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(recipient_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    ) WITH CHECK (
        (
            auth.uid() IS NOT NULL
            AND (
                recipient_auth_user_id = auth.uid()
                OR (public.current_user_email() IS NOT NULL AND LOWER(recipient_email) = public.current_user_email())
            )
        )
        OR public.is_admin()
    );

CREATE POLICY "notifications_insert_admin_only" ON public.notifications
    FOR INSERT WITH CHECK (public.is_admin());

-- J. SITE BRANDING
CREATE POLICY "site_branding_select_public" ON public.site_branding
    FOR SELECT USING (true);

CREATE POLICY "site_branding_admin_write" ON public.site_branding
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- K. ADMIN ACTIVITY LOGS
CREATE POLICY "admin_logs_select_admin_only" ON public.admin_activity_logs
    FOR SELECT USING (public.is_admin());

CREATE POLICY "admin_logs_insert_admin_only" ON public.admin_activity_logs
    FOR INSERT WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------
-- 16. STORAGE BUCKETS & HARDENED OBJECT POLICIES
-- Preserves existing private bucket "qaaga store" and all its contents.
-- -------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('qaaga-listings', 'qaaga-listings', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
    ('qaaga-avatars', 'qaaga-avatars', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
    ('qaaga-branding', 'qaaga-branding', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon']),
    ('qaaga-verifications', 'qaaga-verifications', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "qaaga_public_buckets_read" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_authenticated_upload" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_authenticated_delete" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_storage_read" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_storage_insert" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_storage_update" ON storage.objects;
DROP POLICY IF EXISTS "qaaga_storage_delete" ON storage.objects;

CREATE POLICY "qaaga_storage_read" ON storage.objects
    FOR SELECT USING (
        bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-branding')
        OR (
            bucket_id = 'qaaga-verifications'
            AND auth.uid() IS NOT NULL
            AND (
                (storage.foldername(name))[1] = auth.uid()::text
                OR (public.current_user_email() IS NOT NULL AND (storage.foldername(name))[1] = public.current_user_email())
                OR public.is_admin()
            )
        )
    );

CREATE POLICY "qaaga_storage_insert" ON storage.objects
    FOR INSERT WITH CHECK (
        auth.role() = 'authenticated'
        AND auth.uid() IS NOT NULL
        AND (
            (
                bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-verifications')
                AND (
                    (storage.foldername(name))[1] = auth.uid()::text
                    OR (public.current_user_email() IS NOT NULL AND (storage.foldername(name))[1] = public.current_user_email())
                )
            )
            OR (bucket_id = 'qaaga-branding' AND public.is_admin())
        )
    );

CREATE POLICY "qaaga_storage_update" ON storage.objects
    FOR UPDATE USING (
        (
            auth.role() = 'authenticated'
            AND auth.uid() IS NOT NULL
            AND owner = auth.uid()
            AND bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-verifications')
        )
        OR (
            bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-branding', 'qaaga-verifications')
            AND public.is_admin()
        )
    ) WITH CHECK (
        (
            auth.role() = 'authenticated'
            AND auth.uid() IS NOT NULL
            AND owner = auth.uid()
            AND bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-verifications')
        )
        OR (
            bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-branding', 'qaaga-verifications')
            AND public.is_admin()
        )
    );

CREATE POLICY "qaaga_storage_delete" ON storage.objects
    FOR DELETE USING (
        (
            auth.role() = 'authenticated'
            AND auth.uid() IS NOT NULL
            AND owner = auth.uid()
            AND bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-verifications')
        )
        OR (
            bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-branding', 'qaaga-verifications')
            AND public.is_admin()
        )
    );

-- -------------------------------------------------------------------------
-- 17. SUPABASE REALTIME PUBLICATION MEMBERSHIP (Idempotent)
-- -------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['properties', 'bookings', 'messages', 'notifications']
    LOOP
        BEGIN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        EXCEPTION
            WHEN duplicate_object THEN
                NULL;
        END;
    END LOOP;
END $$;

COMMIT;
