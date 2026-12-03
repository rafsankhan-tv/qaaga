-- =========================================================================
-- QAAGA.COM FULL PRODUCTION DATABASE SCHEMA
-- Single Source of Truth for Furnished Apartment & Room Rentals
-- Compatible with Supabase PostgreSQL, RLS, Realtime & Storage
-- Super Admin: rafsankhan.tv@gmail.com
-- =========================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -------------------------------------------------------------------------
-- 1. PROFILES TABLE (Users, Roles & Verification)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL DEFAULT 'Member',
    phone TEXT,
    city TEXT DEFAULT 'Kuala Lumpur',
    country TEXT DEFAULT 'Malaysia',
    avatar_url TEXT,
    bio TEXT,
    role TEXT NOT NULL CHECK (role IN ('customer', 'guest', 'host', 'admin')) DEFAULT 'customer',
    status TEXT NOT NULL CHECK (status IN ('active', 'suspended', 'pending')) DEFAULT 'active',
    verified BOOLEAN DEFAULT false,
    identity_status TEXT NOT NULL CHECK (identity_status IN ('unverified', 'pending', 'verified', 'rejected')) DEFAULT 'unverified',
    emergency_contact TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- -------------------------------------------------------------------------
-- 2. IDENTITY VERIFICATIONS (Government ID & Document Uploads)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_id_verifications_status ON public.identity_verifications(status);
CREATE INDEX IF NOT EXISTS idx_id_verifications_email ON public.identity_verifications(user_email);

-- -------------------------------------------------------------------------
-- 3. PROPERTIES & LISTINGS TABLE
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.properties (
    id TEXT PRIMARY KEY,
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
    two_night_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 120.00,
    price_daily NUMERIC(10, 2) NOT NULL DEFAULT 60.00,
    price_weekly NUMERIC(10, 2) DEFAULT 380.00,
    price_monthly NUMERIC(10, 2) DEFAULT 1400.00,
    currency TEXT NOT NULL DEFAULT 'USD',
    max_guests INTEGER NOT NULL DEFAULT 2,
    bedrooms TEXT NOT NULL DEFAULT '1 bedroom',
    bathrooms INTEGER NOT NULL DEFAULT 1,
    beds INTEGER NOT NULL DEFAULT 1,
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
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_properties_host ON public.properties(host_email);
CREATE INDEX IF NOT EXISTS idx_properties_status ON public.properties(status);
CREATE INDEX IF NOT EXISTS idx_properties_category ON public.properties(category);
CREATE INDEX IF NOT EXISTS idx_properties_area ON public.properties(area);

-- Create backwards-compatible listings view / synonym if needed
CREATE OR REPLACE VIEW public.listings AS SELECT * FROM public.properties;

-- -------------------------------------------------------------------------
-- 4. PROPERTY AVAILABILITY & CALENDAR
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.property_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id TEXT NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    is_available BOOLEAN DEFAULT true,
    custom_price NUMERIC(10, 2),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    UNIQUE(property_id, date)
);

CREATE INDEX IF NOT EXISTS idx_availability_lookup ON public.property_availability(property_id, date);

-- -------------------------------------------------------------------------
-- 5. BOOKINGS & RESERVATIONS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
    id TEXT PRIMARY KEY,
    confirmation_code TEXT UNIQUE NOT NULL,
    property_id TEXT NOT NULL,
    listing_id TEXT, -- backwards compatibility
    title TEXT NOT NULL,
    area TEXT NOT NULL,
    image TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    guest_email TEXT, -- backwards compatibility
    customer_name TEXT NOT NULL,
    guest_name TEXT, -- backwards compatibility
    customer_phone TEXT,
    host_email TEXT NOT NULL,
    host_name TEXT NOT NULL,
    check_in DATE NOT NULL,
    check_out DATE NOT NULL,
    check_in_label TEXT,
    nights INTEGER NOT NULL DEFAULT 1,
    guests INTEGER NOT NULL DEFAULT 1,
    adults INTEGER DEFAULT 1,
    children INTEGER DEFAULT 0,
    infants INTEGER DEFAULT 0,
    pets INTEGER DEFAULT 0,
    total_usd NUMERIC(10, 2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL CHECK (status IN ('Pending', 'Confirmed', 'Accepted', 'Rejected', 'Cancelled', 'Completed')) DEFAULT 'Pending',
    cancellation_reason TEXT,
    cancelled_by TEXT,
    cancelled_at TIMESTAMPTZ,
    special_requests TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_bookings_customer ON public.bookings(customer_email);
CREATE INDEX IF NOT EXISTS idx_bookings_host ON public.bookings(host_email);
CREATE INDEX IF NOT EXISTS idx_bookings_property ON public.bookings(property_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status);

-- -------------------------------------------------------------------------
-- 6. PAYMENT RECORDS & PROOFS (Direct Guest-to-Provider Payments)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id TEXT NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
    amount NUMERIC(10, 2) NOT NULL,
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
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_payment_records_booking ON public.payment_records(booking_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_status ON public.payment_records(status);

-- -------------------------------------------------------------------------
-- 7. REVIEWS & RATINGS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id TEXT,
    listing_id TEXT, -- compatibility
    reviewer_email TEXT,
    author TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

-- -------------------------------------------------------------------------
-- 8. MESSAGES & INBOX
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.threads (
    id TEXT PRIMARY KEY,
    customer_email TEXT,
    host_email TEXT,
    host_name TEXT NOT NULL,
    listing_title TEXT NOT NULL,
    listing_image TEXT NOT NULL,
    unread BOOLEAN DEFAULT false,
    last_message TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id TEXT NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
    sender TEXT NOT NULL CHECK (sender IN ('host', 'guest', 'admin')),
    text TEXT NOT NULL,
    time TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

-- -------------------------------------------------------------------------
-- 9. NOTIFICATIONS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_email TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'system',
    link TEXT,
    read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_email);

-- -------------------------------------------------------------------------
-- 10. SITE BRANDING (Cloud Synced Logo & Favicon)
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
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

-- -------------------------------------------------------------------------
-- 11. ADMIN ACTIVITY LOGS
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details JSONB,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

-- -------------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY (RLS) POLICIES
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

-- Helper functions: Caller identity & Admin RBAC
CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT AS $$
BEGIN
    RETURN LOWER(COALESCE(auth.jwt() ->> 'email', ''));
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION public.is_super_admin(email_input TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN LOWER(COALESCE(email_input, '')) = 'rafsankhan.tv@gmail.com';
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
DECLARE
    caller_email TEXT := public.current_user_email();
BEGIN
    IF caller_email = '' THEN RETURN false; END IF;
    IF caller_email = 'rafsankhan.tv@gmail.com' THEN RETURN true; END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE LOWER(p.email) = caller_email AND p.role = 'admin' AND p.status = 'active'
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER AS $$
BEGIN
    IF public.current_user_email() = '' OR public.is_admin() THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.role = 'admin' THEN NEW.role := 'customer'; END IF;
        NEW.verified := false;
        NEW.status := 'active';
        NEW.identity_status := 'unverified';
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.role IS DISTINCT FROM OLD.role AND NEW.role = 'admin' THEN
            RAISE EXCEPTION 'Forbidden: Only administrators can assign admin role.';
        END IF;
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
    FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Profiles: Self read/write (no admin escalation), Admin full access
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
    FOR SELECT USING (LOWER(email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "profiles_insert_self" ON public.profiles
    FOR INSERT WITH CHECK ((LOWER(email) = public.current_user_email() AND role IN ('customer', 'guest', 'host') AND verified = false) OR public.is_admin());
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
    FOR UPDATE USING (LOWER(email) = public.current_user_email() OR public.is_admin())
    WITH CHECK (LOWER(email) = public.current_user_email() OR public.is_admin());

-- Properties: Active properties public read, Host manages own, Admin manages all
CREATE POLICY "properties_select_public_active_or_owner_admin" ON public.properties
    FOR SELECT USING (status = 'active' OR LOWER(host_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "properties_insert_host_or_admin" ON public.properties
    FOR INSERT WITH CHECK ((LOWER(host_email) = public.current_user_email() AND EXISTS (SELECT 1 FROM public.profiles p WHERE LOWER(p.email) = public.current_user_email() AND p.role IN ('host', 'admin') AND p.status = 'active')) OR public.is_admin());
CREATE POLICY "properties_update_owner_or_admin" ON public.properties
    FOR UPDATE USING (LOWER(host_email) = public.current_user_email() OR public.is_admin())
    WITH CHECK (LOWER(host_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "properties_delete_owner_or_admin" ON public.properties
    FOR DELETE USING (LOWER(host_email) = public.current_user_email() OR public.is_admin());

-- Availability
CREATE POLICY "availability_select_public" ON public.property_availability FOR SELECT USING (true);
CREATE POLICY "availability_manage_owner_or_admin" ON public.property_availability
    FOR ALL USING (EXISTS (SELECT 1 FROM public.properties pr WHERE pr.id = property_availability.property_id AND LOWER(pr.host_email) = public.current_user_email()) OR public.is_admin());

-- Bookings
CREATE POLICY "bookings_select_participants_or_admin" ON public.bookings
    FOR SELECT USING (LOWER(customer_email) = public.current_user_email() OR LOWER(COALESCE(guest_email, '')) = public.current_user_email() OR LOWER(host_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "bookings_insert_authenticated_customer" ON public.bookings
    FOR INSERT WITH CHECK (LOWER(customer_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "bookings_update_participants_or_admin" ON public.bookings
    FOR UPDATE USING (LOWER(customer_email) = public.current_user_email() OR LOWER(host_email) = public.current_user_email() OR public.is_admin())
    WITH CHECK (LOWER(customer_email) = public.current_user_email() OR LOWER(host_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "bookings_delete_participants_or_admin" ON public.bookings
    FOR DELETE USING (LOWER(customer_email) = public.current_user_email() OR LOWER(host_email) = public.current_user_email() OR public.is_admin());

-- Payment Records
CREATE POLICY "payments_select_participants_or_admin" ON public.payment_records
    FOR SELECT USING (LOWER(payer_email) = public.current_user_email() OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = payment_records.booking_id AND (LOWER(b.host_email) = public.current_user_email() OR LOWER(b.customer_email) = public.current_user_email())) OR public.is_admin());
CREATE POLICY "payments_insert_payer" ON public.payment_records
    FOR INSERT WITH CHECK (LOWER(payer_email) = public.current_user_email());
CREATE POLICY "payments_update_host_or_admin" ON public.payment_records
    FOR UPDATE USING (EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = payment_records.booking_id AND LOWER(b.host_email) = public.current_user_email()) OR public.is_admin());

-- Identity Verifications
CREATE POLICY "id_verif_select_owner_or_admin" ON public.identity_verifications
    FOR SELECT USING (LOWER(user_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "id_verif_insert_owner" ON public.identity_verifications
    FOR INSERT WITH CHECK (LOWER(user_email) = public.current_user_email());
CREATE POLICY "id_verif_update_admin_only" ON public.identity_verifications
    FOR UPDATE USING (public.is_admin());

-- Reviews
CREATE POLICY "reviews_select_public" ON public.reviews FOR SELECT USING (true);
CREATE POLICY "reviews_insert_authenticated" ON public.reviews
    FOR INSERT WITH CHECK (public.current_user_email() <> '' AND (reviewer_email IS NULL OR LOWER(reviewer_email) = public.current_user_email()));
CREATE POLICY "reviews_delete_owner_or_admin" ON public.reviews
    FOR DELETE USING (LOWER(COALESCE(reviewer_email, '')) = public.current_user_email() OR public.is_admin());

-- Threads & Messages
CREATE POLICY "threads_select_participants_or_admin" ON public.threads
    FOR SELECT USING (LOWER(COALESCE(customer_email, '')) = public.current_user_email() OR LOWER(COALESCE(host_email, '')) = public.current_user_email() OR public.is_admin());
CREATE POLICY "threads_insert_authenticated" ON public.threads
    FOR INSERT WITH CHECK (public.current_user_email() <> '' AND (LOWER(COALESCE(customer_email, '')) = public.current_user_email() OR LOWER(COALESCE(host_email, '')) = public.current_user_email() OR public.is_admin()));
CREATE POLICY "threads_update_participants_or_admin" ON public.threads
    FOR UPDATE USING (LOWER(COALESCE(customer_email, '')) = public.current_user_email() OR LOWER(COALESCE(host_email, '')) = public.current_user_email() OR public.is_admin());

CREATE POLICY "messages_select_participants_or_admin" ON public.messages
    FOR SELECT USING (EXISTS (SELECT 1 FROM public.threads t WHERE t.id = messages.thread_id AND (LOWER(COALESCE(t.customer_email, '')) = public.current_user_email() OR LOWER(COALESCE(t.host_email, '')) = public.current_user_email())) OR public.is_admin());
CREATE POLICY "messages_insert_participants_or_admin" ON public.messages
    FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.threads t WHERE t.id = messages.thread_id AND (LOWER(COALESCE(t.customer_email, '')) = public.current_user_email() OR LOWER(COALESCE(t.host_email, '')) = public.current_user_email())) OR public.is_admin());

-- Notifications
CREATE POLICY "notifications_select_recipient_or_admin" ON public.notifications
    FOR SELECT USING (LOWER(recipient_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "notifications_update_recipient_or_admin" ON public.notifications
    FOR UPDATE USING (LOWER(recipient_email) = public.current_user_email() OR public.is_admin());
CREATE POLICY "notifications_insert_authenticated" ON public.notifications
    FOR INSERT WITH CHECK (public.current_user_email() <> '');

-- Site Branding
CREATE POLICY "site_branding_select_public" ON public.site_branding FOR SELECT USING (true);
CREATE POLICY "site_branding_admin_write" ON public.site_branding FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Admin Activity Logs
CREATE POLICY "admin_logs_select_admin_only" ON public.admin_activity_logs FOR SELECT USING (public.is_admin());
CREATE POLICY "admin_logs_insert_admin_only" ON public.admin_activity_logs FOR INSERT WITH CHECK (public.is_admin());

-- -------------------------------------------------------------------------
-- 13. SEED SUPER ADMIN PROFILE & INITIAL DATA
-- -------------------------------------------------------------------------
INSERT INTO public.profiles (email, full_name, role, status, verified, identity_status)
VALUES ('rafsankhan.tv@gmail.com', 'Rafsan Khan (Super Admin)', 'admin', 'active', true, 'verified')
ON CONFLICT (email) DO UPDATE SET role = 'admin', status = 'active', verified = true, identity_status = 'verified';

INSERT INTO public.site_branding (id, logo_url, favicon_url, alt_text, fallback_text, fallback_domain)
VALUES ('default_branding', NULL, NULL, 'qaaga.com', 'qaaga', '.com')
ON CONFLICT (id) DO NOTHING;
