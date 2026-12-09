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

    const accessToken = data.session.access_token;
    const userClient = createServerUserClient(accessToken);
    const adminClient = createServerAdminClient();
    const dbClient = adminClient || userClient;

    let profileRow: Record<string, unknown> | null = null;
    if (dbClient) {
      const { data: existingProfile } = await dbClient
        .from('profiles')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (existingProfile) {
        if (!existingProfile.auth_user_id) {
          const { data: linked } = await dbClient
            .from('profiles')
            .update({ auth_user_id: data.user.id, updated_at: new Date().toISOString() })
            .eq('email', cleanEmail)
            .select('*')
            .maybeSingle();
          profileRow = (linked as Record<string, unknown> | null) || (existingProfile as Record<string, unknown>);
        } else {
          profileRow = existingProfile as Record<string, unknown>;
        }
      } else {
        const defaultRole = parsed.data.role === 'host' ? 'host' : 'customer';
        const insertPayload = {
          auth_user_id: data.user.id,
          email: cleanEmail,
          full_name: parsed.data.fullName || cleanEmail.split('@')[0],
          role: defaultRole,
          status: 'active',
          verified: false,
          identity_status: 'unverified',
          updated_at: new Date().toISOString(),
        };
        const { data: created } = await dbClient
          .from('profiles')
          .upsert(insertPayload, { onConflict: 'email' })
          .select('*')
          .maybeSingle();
        profileRow = (created as Record<string, unknown> | null) || insertPayload;
      }
    }

    const isLinkedActiveAdmin =
      Boolean(data.user.email_confirmed_at) &&
      profileRow?.auth_user_id === data.user.id &&
      profileRow?.role === 'admin' &&
      profileRow?.status === 'active';

    const effectiveRole = isLinkedActiveAdmin
      ? 'admin'
      : profileRow?.role === 'admin'
      ? 'customer'
      : String(profileRow?.role || (parsed.data.role === 'host' ? 'host' : 'customer'));

    return NextResponse.json({
      success: true,
      email: cleanEmail,
      verified: Boolean(profileRow?.verified),
      isAdmin: effectiveRole === 'admin',
      role: effectiveRole,
      user: data.user,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at,
      },
      profile: {
        fullName: String(
          profileRow?.full_name || parsed.data.fullName || cleanEmail.split('@')[0]
        ),
        email: cleanEmail,
        city: String(profileRow?.city || 'Kuala Lumpur'),
        phone: String(profileRow?.phone || ''),
        role: effectiveRole,
        verified: Boolean(profileRow?.verified),
        status: String(profileRow?.status || 'active'),
        identityStatus: String(profileRow?.identity_status || 'unverified'),
      },
      message:
        effectiveRole === 'admin'
          ? 'Administrator verified via Supabase Auth.'
          : 'Email verified via Supabase Auth.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Verification error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
