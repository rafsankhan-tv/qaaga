import { NextRequest, NextResponse } from 'next/server';
import {
  createServerAdminClient,
  createServerAnonClient,
  createServerUserClient,
  getServerSupabaseEnv,
} from '@/lib/supabaseAuth.server';
import { OtpVerifySchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const env = getServerSupabaseEnv();
    if (!env.configured) {
      return NextResponse.json(
        {
          error:
            'Supabase authentication is not configured. Please set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
          code: 'SUPABASE_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = OtpVerifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Valid email and exactly 8-digit verification code are required.',
          details: parsed.error.format(),
        },
        { status: 422 }
      );
    }

    const cleanEmail = parsed.data.email.toLowerCase();
    const cleanCode = parsed.data.code;
    const supabase = createServerAnonClient();

    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase auth client unavailable.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanCode,
      type: 'email',
    });

    if (error || !data?.user || !data?.session) {
      return NextResponse.json(
        { error: error?.message || 'Invalid or expired verification code.' },
        { status: 401 }
      );
    }

    if (!data.user.email_confirmed_at) {
      return NextResponse.json(
        { error: 'Your email address has not been confirmed by Supabase Auth. Request a new verification code.' },
        { status: 401 }
      );
    }

    const accessToken = data.session.access_token;
    const userClient = createServerUserClient(accessToken);
    const adminClient = createServerAdminClient();
    const dbClient = adminClient || userClient;

    if (!dbClient) {
      return NextResponse.json(
        { error: 'QAAGA could not connect to the profile database.', code: 'PROFILE_DATABASE_UNAVAILABLE' },
        { status: 503 }
      );
    }

    // The live QAAGA schema links Auth users through profiles.id = auth.users.id.
    // Initial self-registration requires id = auth.uid() and role = guest.
    const { data: existingProfile, error: lookupError } = await dbClient
      .from('profiles')
      .select('*')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json(
        { error: `Unable to read your QAAGA profile: ${lookupError.message}`, code: 'PROFILE_LOOKUP_FAILED' },
        { status: 500 }
      );
    }

    let profileRow: Record<string, unknown> | null =
      (existingProfile as Record<string, unknown> | null) || null;

    if (profileRow?.status === 'suspended') {
      return NextResponse.json(
        { error: 'This QAAGA account is suspended. Please contact support.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403 }
      );
    }

    if (profileRow?.status === 'pending') {
      return NextResponse.json(
        { error: 'Your email is verified, but this account is still awaiting QAAGA approval.', code: 'ACCOUNT_PENDING' },
        { status: 403 }
      );
    }

    if (!profileRow) {
      const metadataName =
        typeof data.user.user_metadata?.full_name === 'string'
          ? data.user.user_metadata.full_name.trim()
          : '';
      const insertPayload = {
        id: data.user.id,
        email: cleanEmail,
        full_name: parsed.data.fullName || metadataName || cleanEmail.split('@')[0],
        role: 'guest',
        status: 'active',
        verified: false,
        identity_status: 'unverified',
        updated_at: new Date().toISOString(),
      };

      const { data: createdProfile, error: createError } = await dbClient
        .from('profiles')
        .insert(insertPayload)
        .select('*')
        .single();

      if (createError) {
        // A parallel verification request may have created the profile first.
        if (createError.code === '23505') {
          const { data: racedProfile, error: raceLookupError } = await dbClient
            .from('profiles')
            .select('*')
            .eq('email', cleanEmail)
            .maybeSingle();

          if (raceLookupError || !racedProfile) {
            return NextResponse.json(
              { error: raceLookupError?.message || createError.message, code: 'PROFILE_CREATE_FAILED' },
              { status: 500 }
            );
          }
          profileRow = racedProfile as Record<string, unknown>;
        } else {
          return NextResponse.json(
            { error: `Email verified, but QAAGA could not activate the account profile: ${createError.message}`, code: 'PROFILE_CREATE_FAILED' },
            { status: 500 }
          );
        }
      } else if (createdProfile) {
        profileRow = createdProfile as Record<string, unknown>;
      }
    }

    if (!profileRow) {
      return NextResponse.json(
        { error: 'Email was verified, but QAAGA did not create an account profile.', code: 'PROFILE_NOT_CREATED' },
        { status: 500 }
      );
    }

    if (profileRow.status === 'suspended') {
      return NextResponse.json(
        { error: 'This QAAGA account is suspended. Please contact support.', code: 'ACCOUNT_SUSPENDED' },
        { status: 403 }
      );
    }

    if (profileRow.status === 'pending') {
      return NextResponse.json(
        { error: 'Your email is verified, but this account is still awaiting QAAGA approval.', code: 'ACCOUNT_PENDING' },
        { status: 403 }
      );
    }

    const isLinkedActiveAdmin =
      Boolean(data.user.email_confirmed_at) &&
      profileRow.id === data.user.id &&
      profileRow.role === 'admin' &&
      profileRow.status === 'active';

    // Normal OTP registration creates a guest profile. Host elevation is handled
    // by QAAGA's separate, email-confirmed host activation RPC.
    const effectiveRole =
      isLinkedActiveAdmin
        ? 'admin'
        : profileRow.role === 'admin'
          ? 'guest'
          : String(profileRow.role || 'guest');

    return NextResponse.json({
      success: true,
      email: cleanEmail,
      emailVerified: true,
      isAdmin: effectiveRole === 'admin',
      role: effectiveRole,
      user: data.user,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      },
      profile: {
        fullName: String(profileRow.full_name || cleanEmail.split('@')[0]),
        email: cleanEmail,
        city: String(profileRow.city || 'Kuala Lumpur'),
        phone: String(profileRow.phone || ''),
        role: effectiveRole,
        // This is identity/KYC verification, not email OTP verification.
        verified: Boolean(profileRow.verified),
        status: String(profileRow.status || 'active'),
        identityStatus: String(profileRow.identity_status || 'unverified'),
      },
      message:
        effectiveRole === 'admin'
          ? 'Administrator verified via Supabase Auth.'
          : 'Email verified and QAAGA account activated.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Verification error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
