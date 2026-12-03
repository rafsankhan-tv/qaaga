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
        { error: 'Supabase authentication is not configured.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const parsed = OtpVerifySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Valid email and 6-to-8 digit verification code are required.' },
        { status: 422 }
      );
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const supabase = createServerAnonClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase auth client unavailable.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: parsed.data.code,
      type: 'email',
    });

    if (error || !data?.user || !data?.session) {
      return NextResponse.json(
        { error: error?.message || 'Invalid or expired verification code.' },
        { status: 401 }
      );
    }

    const user = data.user;
    const userClient = createServerUserClient(data.session.access_token);
    const adminClient = createServerAdminClient();
    const db = adminClient || userClient;

    if (!db) {
      return NextResponse.json({ error: 'Profile database connection unavailable.' }, { status: 503 });
    }

    const { data: existing, error: lookupError } = await db
      .from('profiles')
      .select('*')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }

    let profileRow: Record<string, unknown> | null = existing as Record<string, unknown> | null;
    if (!profileRow) {
      const insertPayload = {
        id: user.id,
        email: cleanEmail,
        full_name: parsed.data.fullName || cleanEmail.split('@')[0],
        city: 'Kuala Lumpur',
        role: 'guest',
        status: 'active',
        verified: false,
        identity_status: 'unverified',
        updated_at: new Date().toISOString(),
      };
      const { data: created, error: createError } = await db
        .from('profiles')
        .insert(insertPayload)
        .select('*')
        .single();

      if (createError || !created) {
        return NextResponse.json(
          { error: createError?.message || 'Unable to create your guest profile.' },
          { status: 500 }
        );
      }
      profileRow = created as Record<string, unknown>;
    }

    const hasConfirmedEmail = Boolean(user.email_confirmed_at);
    const isLinkedActiveAdmin =
      hasConfirmedEmail &&
      user.app_metadata?.role === 'admin' &&
      profileRow.role === 'admin' &&
      profileRow.status === 'active' &&
      profileRow.id === user.id &&
      String(profileRow.email || '').trim().toLowerCase() === cleanEmail;

    const profileRole = String(profileRow.role || 'guest');
    const effectiveRole =
      isLinkedActiveAdmin
        ? 'admin'
        : profileRole === 'admin'
        ? 'guest'
        : ['guest', 'customer', 'host'].includes(profileRole)
        ? profileRole
        : 'guest';

    return NextResponse.json({
      success: true,
      email: cleanEmail,
      verified: Boolean(profileRow.verified),
      isAdmin: effectiveRole === 'admin',
      role: effectiveRole,
      user,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      },
      profile: {
        fullName: String(profileRow.full_name || parsed.data.fullName || cleanEmail.split('@')[0]),
        email: cleanEmail,
        city: String(profileRow.city || 'Kuala Lumpur'),
        phone: String(profileRow.phone || ''),
        role: effectiveRole,
        verified: Boolean(profileRow.verified),
        status: String(profileRow.status || 'active'),
        identityStatus: String(profileRow.identity_status || 'unverified'),
      },
      message: effectiveRole === 'admin'
        ? 'Administrator authenticated.'
        : 'Email verified. Your guest account is ready.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Verification error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
