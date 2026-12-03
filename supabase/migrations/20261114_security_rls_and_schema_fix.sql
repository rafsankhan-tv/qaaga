-- =========================================================================
-- QAAGA.COM ADDITIVE SECURITY, RLS & SCHEMA MIGRATION
-- Safe to run on existing databases without dropping data.
-- Super Admin: rafsankhan.tv@gmail.com
-- =========================================================================

-- 1. Ensure missing ownership/attribution columns exist cleanly
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS reviewer_email TEXT;
ALTER TABLE public.threads ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE public.threads ADD COLUMN IF NOT EXISTS host_email TEXT;

CREATE INDEX IF NOT EXISTS idx_reviews_property ON public.reviews(property_id);
CREATE INDEX IF NOT EXISTS idx_reviews_listing ON public.reviews(listing_id);
CREATE INDEX IF NOT EXISTS idx_threads_customer ON public.threads(customer_email);
CREATE INDEX IF NOT EXISTS idx_threads_host ON public.threads(host_email);

-- 2. Authoritative Auth Helper Functions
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
    IF caller_email = '' THEN
        RETURN false;
    END IF;
    IF caller_email = 'rafsankhan.tv@gmail.com' THEN
        RETURN true;
    END IF;
    RETURN EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE LOWER(p.email) = caller_email
          AND p.role = 'admin'
          AND p.status = 'active'
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- 3. Trigger preventing non-admins from escalating role, verified, status, or identity_status
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER AS $$
BEGIN
    -- Allow service role or SQL editor migrations (no JWT email claim)
    IF public.current_user_email() = '' THEN
        RETURN NEW;
    END IF;

    -- Allow verified admins
    IF public.is_admin() THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.role = 'admin' THEN
            NEW.role := 'customer';
        END IF;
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
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- 4. Drop permissive USING (true) / WITH CHECK (true) policies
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

-- 5. Strict Row Level Security Policies
-- PROFILES
CREATE POLICY "profiles_select_self_or_admin" ON public.profiles
    FOR SELECT USING (
        LOWER(email) = public.current_user_email() OR public.is_admin()
    );
CREATE POLICY "profiles_insert_self" ON public.profiles
    FOR INSERT WITH CHECK (
        (LOWER(email) = public.current_user_email() AND role IN ('customer', 'guest', 'host') AND verified = false)
        OR public.is_admin()
    );
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
    FOR UPDATE USING (
        LOWER(email) = public.current_user_email() OR public.is_admin()
    ) WITH CHECK (
        LOWER(email) = public.current_user_email() OR public.is_admin()
    );

-- IDENTITY VERIFICATIONS
CREATE POLICY "id_verif_select_owner_or_admin" ON public.identity_verifications
    FOR SELECT USING (
        LOWER(user_email) = public.current_user_email() OR public.is_admin()
    );
CREATE POLICY "id_verif_insert_owner" ON public.identity_verifications
    FOR INSERT WITH CHECK (
        LOWER(user_email) = public.current_user_email()
    );
CREATE POLICY "id_verif_update_admin_only" ON public.identity_verifications
    FOR UPDATE USING (public.is_admin());

-- PROPERTIES
CREATE POLICY "properties_select_public_active_or_owner_admin" ON public.properties
    FOR SELECT USING (
        status = 'active'
        OR LOWER(host_email) = public.current_user_email()
        OR public.is_admin()
    );
CREATE POLICY "properties_insert_host_or_admin" ON public.properties
    FOR INSERT WITH CHECK (
        (LOWER(host_email) = public.current_user_email() AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE LOWER(p.email) = public.current_user_email()
              AND p.role IN ('host', 'admin')
              AND p.status = 'active'
        ))
        OR public.is_admin()
    );
CREATE POLICY "properties_update_owner_or_admin" ON public.properties
    FOR UPDATE USING (
        LOWER(host_email) = public.current_user_email() OR public.is_admin()
    ) WITH CHECK (
        LOWER(host_email) = public.current_user_email() OR public.is_admin()
    );
CREATE POLICY "properties_delete_owner_or_admin" ON public.properties
    FOR DELETE USING (
        LOWER(host_email) = public.current_user_email() OR public.is_admin()
    );

-- PROPERTY AVAILABILITY
CREATE POLICY "availability_select_public" ON public.property_availability
    FOR SELECT USING (true);
CREATE POLICY "availability_manage_owner_or_admin" ON public.property_availability
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.properties pr
            WHERE pr.id = property_availability.property_id
              AND LOWER(pr.host_email) = public.current_user_email()
        )
        OR public.is_admin()
    );

-- BOOKINGS
CREATE POLICY "bookings_select_participants_or_admin" ON public.bookings
    FOR SELECT USING (
        LOWER(customer_email) = public.current_user_email()
        OR LOWER(COALESCE(guest_email, '')) = public.current_user_email()
        OR LOWER(host_email) = public.current_user_email()
        OR public.is_admin()
    );
CREATE POLICY "bookings_insert_authenticated_customer" ON public.bookings
    FOR INSERT WITH CHECK (
        LOWER(customer_email) = public.current_user_email()
        OR public.is_admin()
    );
CREATE POLICY "bookings_update_participants_or_admin" ON public.bookings
    FOR UPDATE USING (
        LOWER(customer_email) = public.current_user_email()
        OR LOWER(host_email) = public.current_user_email()
        OR public.is_admin()
    ) WITH CHECK (
        LOWER(customer_email) = public.current_user_email()
        OR LOWER(host_email) = public.current_user_email()
        OR public.is_admin()
    );
CREATE POLICY "bookings_delete_participants_or_admin" ON public.bookings
    FOR DELETE USING (
        LOWER(customer_email) = public.current_user_email()
        OR LOWER(host_email) = public.current_user_email()
        OR public.is_admin()
    );

-- PAYMENT RECORDS
CREATE POLICY "payments_select_participants_or_admin" ON public.payment_records
    FOR SELECT USING (
        LOWER(payer_email) = public.current_user_email()
        OR EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.id = payment_records.booking_id
              AND (LOWER(b.host_email) = public.current_user_email() OR LOWER(b.customer_email) = public.current_user_email())
        )
        OR public.is_admin()
    );
CREATE POLICY "payments_insert_payer" ON public.payment_records
    FOR INSERT WITH CHECK (
        LOWER(payer_email) = public.current_user_email()
    );
CREATE POLICY "payments_update_host_or_admin" ON public.payment_records
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.id = payment_records.booking_id
              AND LOWER(b.host_email) = public.current_user_email()
        )
        OR public.is_admin()
    );

-- REVIEWS
CREATE POLICY "reviews_select_public" ON public.reviews
    FOR SELECT USING (true);
CREATE POLICY "reviews_insert_authenticated" ON public.reviews
    FOR INSERT WITH CHECK (
        public.current_user_email() <> ''
        AND (reviewer_email IS NULL OR LOWER(reviewer_email) = public.current_user_email())
    );
CREATE POLICY "reviews_delete_owner_or_admin" ON public.reviews
    FOR DELETE USING (
        LOWER(COALESCE(reviewer_email, '')) = public.current_user_email() OR public.is_admin()
    );

-- THREADS & MESSAGES
CREATE POLICY "threads_select_participants_or_admin" ON public.threads
    FOR SELECT USING (
        LOWER(COALESCE(customer_email, '')) = public.current_user_email()
        OR LOWER(COALESCE(host_email, '')) = public.current_user_email()
        OR public.is_admin()
    );
CREATE POLICY "threads_insert_authenticated" ON public.threads
    FOR INSERT WITH CHECK (
        public.current_user_email() <> ''
        AND (
            LOWER(COALESCE(customer_email, '')) = public.current_user_email()
            OR LOWER(COALESCE(host_email, '')) = public.current_user_email()
            OR public.is_admin()
        )
    );
CREATE POLICY "threads_update_participants_or_admin" ON public.threads
    FOR UPDATE USING (
        LOWER(COALESCE(customer_email, '')) = public.current_user_email()
        OR LOWER(COALESCE(host_email, '')) = public.current_user_email()
        OR public.is_admin()
    );

CREATE POLICY "messages_select_participants_or_admin" ON public.messages
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.threads t
            WHERE t.id = messages.thread_id
              AND (
                  LOWER(COALESCE(t.customer_email, '')) = public.current_user_email()
                  OR LOWER(COALESCE(t.host_email, '')) = public.current_user_email()
              )
        )
        OR public.is_admin()
    );
CREATE POLICY "messages_insert_participants_or_admin" ON public.messages
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.threads t
            WHERE t.id = messages.thread_id
              AND (
                  LOWER(COALESCE(t.customer_email, '')) = public.current_user_email()
                  OR LOWER(COALESCE(t.host_email, '')) = public.current_user_email()
              )
        )
        OR public.is_admin()
    );

-- NOTIFICATIONS
CREATE POLICY "notifications_select_recipient_or_admin" ON public.notifications
    FOR SELECT USING (
        LOWER(recipient_email) = public.current_user_email() OR public.is_admin()
    );
CREATE POLICY "notifications_update_recipient_or_admin" ON public.notifications
    FOR UPDATE USING (
        LOWER(recipient_email) = public.current_user_email() OR public.is_admin()
    );
CREATE POLICY "notifications_insert_authenticated" ON public.notifications
    FOR INSERT WITH CHECK (
        public.current_user_email() <> ''
    );

-- SITE BRANDING
CREATE POLICY "site_branding_select_public" ON public.site_branding
    FOR SELECT USING (true);
CREATE POLICY "site_branding_admin_write" ON public.site_branding
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ADMIN ACTIVITY LOGS
CREATE POLICY "admin_logs_select_admin_only" ON public.admin_activity_logs
    FOR SELECT USING (public.is_admin());
CREATE POLICY "admin_logs_insert_admin_only" ON public.admin_activity_logs
    FOR INSERT WITH CHECK (public.is_admin());

-- 6. Storage Buckets & Object Policies
INSERT INTO storage.buckets (id, name, public)
VALUES
    ('qaaga-listings', 'qaaga-listings', true),
    ('qaaga-avatars', 'qaaga-avatars', true),
    ('qaaga-branding', 'qaaga-branding', true),
    ('qaaga-verifications', 'qaaga-verifications', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "qaaga_public_buckets_read" ON storage.objects;
CREATE POLICY "qaaga_public_buckets_read" ON storage.objects
    FOR SELECT USING (
        bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-branding')
        OR (bucket_id = 'qaaga-verifications' AND (
            (storage.foldername(name))[1] = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
            OR public.is_admin()
        ))
    );

DROP POLICY IF EXISTS "qaaga_authenticated_upload" ON storage.objects;
CREATE POLICY "qaaga_authenticated_upload" ON storage.objects
    FOR INSERT WITH CHECK (
        auth.role() = 'authenticated'
        AND (
            bucket_id IN ('qaaga-listings', 'qaaga-avatars', 'qaaga-verifications')
            OR (bucket_id = 'qaaga-branding' AND public.is_admin())
        )
    );

DROP POLICY IF EXISTS "qaaga_authenticated_delete" ON storage.objects;
CREATE POLICY "qaaga_authenticated_delete" ON storage.objects
    FOR DELETE USING (
        auth.role() = 'authenticated'
        AND (
            owner = auth.uid()
            OR public.is_admin()
        )
    );
