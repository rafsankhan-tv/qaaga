import { NextRequest, NextResponse } from 'next/server';
import { createServerAnonClient, getServerSupabaseEnv } from '@/lib/supabaseAuth.server';
import { OtpSendSchema } from '@/lib/validations';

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
    const parsed = OtpSendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Valid email address is required.', details: parsed.error.format() },
        { status: 422 }
      );
    }

    const cleanEmail = parsed.data.email.toLowerCase();
    const supabase = createServerAnonClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase auth client unavailable.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        ...(env.siteUrl ? { emailRedirectTo: `${env.siteUrl}/auth/callback` } : {}),
        data: {
          full_name: parsed.data.fullName || cleanEmail.split('@')[0],
          requested_role: parsed.data.role,
        },
      },
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || 'Failed to dispatch OTP via Supabase Auth.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      email: cleanEmail,
      message: `A real 6-digit verification code has been emailed to ${cleanEmail}.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to dispatch OTP';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
