import { NextRequest, NextResponse } from 'next/server';
import { createServerAnonClient, getServerSupabaseEnv } from '@/lib/supabaseAuth.server';
import { OtpSendSchema } from '@/lib/validations';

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

    const parsed = OtpSendSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid email address is required.' }, { status: 422 });
    }

    const cleanEmail = parsed.data.email.trim().toLowerCase();
    const supabase = createServerAnonClient();
    if (!supabase) {
      return NextResponse.json(
        { error: 'Supabase auth client unavailable.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      );
    }

    // Signup role is never accepted from the browser. New accounts are always guests.
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        // If the configured Supabase template sends a magic link instead of a numeric OTP,
        // return to the real app root where the Supabase client can complete the auth session.
        ...(env.siteUrl ? { emailRedirectTo: env.siteUrl } : {}),
        data: {
          full_name: parsed.data.fullName || cleanEmail.split('@')[0],
          requested_role: 'guest',
        },
      },
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || 'Failed to send a sign-in email.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      email: cleanEmail,
      message: `Check your email for the QAAGA sign-in code or link: ${cleanEmail}`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to send sign-in email';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
