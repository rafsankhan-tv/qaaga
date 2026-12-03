-- Mirrors the production migration applied directly to the QAAGA Supabase project.
-- Guests are the only self-service signup role; Host activation is via activate_my_host_profile().
-- Database function / RLS definitions are applied by migration qaaga_guest_host_role_guard.

DROP POLICY IF EXISTS profiles_insert_own_non_admin ON public.profiles;
CREATE POLICY profiles_insert_own_guest
ON public.profiles
FOR INSERT TO authenticated
WITH CHECK (
  (lower(email) = public.current_user_email() AND id = auth.uid() AND role = 'guest')
  OR public.is_platform_admin()
);

CREATE OR REPLACE FUNCTION private.qaaga_block_self_profile_role_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF OLD.role IS DISTINCT FROM NEW.role
     AND current_user IN ('anon', 'authenticated')
     AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'A profile role can only be changed through the QAAGA host activation workflow.';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS qaaga_profiles_role_guard ON public.profiles;
CREATE TRIGGER qaaga_profiles_role_guard
BEFORE UPDATE OF role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION private.qaaga_block_self_profile_role_change();

REVOKE ALL ON FUNCTION private.qaaga_block_self_profile_role_change()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.activate_my_host_profile(
  p_full_name text,
  p_city text DEFAULT 'Kuala Lumpur',
  p_phone text DEFAULT NULL,
  p_bio text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text := lower(auth.jwt() ->> 'email');
  v_is_confirmed boolean := false;
  v_profile public.profiles%rowtype;
BEGIN
  IF v_user_id IS NULL OR coalesce(v_email, '') = '' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication is required.';
  END IF;
  IF coalesce(length(btrim(p_full_name)), 0) < 2 OR length(btrim(p_full_name)) > 80
     OR coalesce(length(btrim(p_city)), 0) < 2 OR length(btrim(p_city)) > 60 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A valid host name and city are required.';
  END IF;
  IF length(coalesce(p_phone, '')) > 30 OR length(coalesce(p_bio, '')) > 600
     OR length(coalesce(p_avatar_url, '')) > 2048 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Host profile details exceed the allowed length.';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = v_user_id AND lower(u.email) = v_email AND u.email_confirmed_at IS NOT NULL
  ) INTO v_is_confirmed;
  IF NOT v_is_confirmed THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Verify your email before activating a host profile.';
  END IF;
  SELECT * INTO v_profile FROM public.profiles p WHERE lower(p.email) = v_email FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.profiles (
      id, email, full_name, city, phone, bio, avatar_url, role, status,
      verified, identity_status, created_at, updated_at
    ) VALUES (
      v_user_id, v_email, btrim(p_full_name), coalesce(nullif(btrim(p_city), ''), 'Kuala Lumpur'),
      nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_bio, '')), ''),
      nullif(btrim(coalesce(p_avatar_url, '')), ''), 'host', 'active', false,
      'unverified', timezone('utc', now()), timezone('utc', now())
    ) RETURNING * INTO v_profile;
  ELSE
    IF v_profile.status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This profile is not active.';
    END IF;
    IF v_profile.role NOT IN ('guest', 'customer', 'host', 'admin') THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This profile cannot be converted to a host.';
    END IF;
    UPDATE public.profiles SET
      full_name = btrim(p_full_name),
      city = coalesce(nullif(btrim(p_city), ''), 'Kuala Lumpur'),
      phone = nullif(btrim(coalesce(p_phone, '')), ''),
      bio = nullif(btrim(coalesce(p_bio, '')), ''),
      avatar_url = nullif(btrim(coalesce(p_avatar_url, '')), ''),
      role = CASE WHEN role IN ('guest', 'customer') THEN 'host' ELSE role END,
      updated_at = timezone('utc', now())
    WHERE id = v_profile.id RETURNING * INTO v_profile;
  END IF;
  RETURN jsonb_build_object(
    'id', v_profile.id, 'email', v_profile.email, 'full_name', v_profile.full_name,
    'city', v_profile.city, 'phone', v_profile.phone, 'bio', v_profile.bio,
    'avatar_url', v_profile.avatar_url, 'role', v_profile.role, 'status', v_profile.status,
    'verified', v_profile.verified, 'identity_status', v_profile.identity_status
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.activate_my_host_profile(text, text, text, text, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_my_host_profile(text, text, text, text, text)
TO authenticated;

DROP POLICY IF EXISTS properties_insert_own_pending ON public.properties;
CREATE POLICY properties_insert_host_pending ON public.properties
FOR INSERT TO authenticated
WITH CHECK (
  (lower(host_email) = public.current_user_email() AND status = 'pending_approval'
   AND EXISTS (
     SELECT 1 FROM public.profiles p
     WHERE lower(p.email) = public.current_user_email() AND p.role = 'host' AND p.status = 'active'
   ))
  OR public.is_platform_admin()
);

DROP POLICY IF EXISTS properties_update_own_or_admin ON public.properties;
CREATE POLICY properties_update_host_own_or_admin ON public.properties
FOR UPDATE TO authenticated
USING (
  (lower(host_email) = public.current_user_email()
   AND EXISTS (
     SELECT 1 FROM public.profiles p
     WHERE lower(p.email) = public.current_user_email() AND p.role = 'host' AND p.status = 'active'
   ))
  OR public.is_platform_admin()
)
WITH CHECK (
  (lower(host_email) = public.current_user_email()
   AND EXISTS (
     SELECT 1 FROM public.profiles p
     WHERE lower(p.email) = public.current_user_email() AND p.role = 'host' AND p.status = 'active'
   ))
  OR public.is_platform_admin()
);

DROP POLICY IF EXISTS properties_delete_own_or_admin ON public.properties;
CREATE POLICY properties_delete_host_own_or_admin ON public.properties
FOR DELETE TO authenticated
USING (
  (lower(host_email) = public.current_user_email()
   AND EXISTS (
     SELECT 1 FROM public.profiles p
     WHERE lower(p.email) = public.current_user_email() AND p.role = 'host' AND p.status = 'active'
   ))
  OR public.is_platform_admin()
);


-- Keep the privileged activation implementation outside the exposed public API schema.
ALTER FUNCTION public.activate_my_host_profile(text, text, text, text, text)
  SET SCHEMA private;
ALTER FUNCTION private.activate_my_host_profile(text, text, text, text, text)
  RENAME TO qaaga_activate_my_host_profile;

REVOKE ALL ON FUNCTION private.qaaga_activate_my_host_profile(text, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.qaaga_activate_my_host_profile(text, text, text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.activate_my_host_profile(
  p_full_name text,
  p_city text DEFAULT 'Kuala Lumpur',
  p_phone text DEFAULT NULL,
  p_bio text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.qaaga_activate_my_host_profile($1, $2, $3, $4, $5);
$function$;

REVOKE ALL ON FUNCTION public.activate_my_host_profile(text, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_my_host_profile(text, text, text, text, text)
  TO authenticated;
