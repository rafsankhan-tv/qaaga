import { NextResponse } from 'next/server';
import { createServerAnonClient, getServerSupabaseEnv } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const env = getServerSupabaseEnv();
  const timestamp = new Date().toISOString();

  if (!env.configured) {
    return NextResponse.json(
      {
        status: 'degraded',
        service: 'qaaga.com',
        timestamp,
        supabase: {
          configured: false,
          connected: false,
          latencyMs: 0,
          error:
            'Missing SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY environment variables.',
        },
      },
      { status: 503 }
    );
  }

  const supabase = createServerAnonClient();
  if (!supabase) {
    return NextResponse.json(
      {
        status: 'degraded',
        service: 'qaaga.com',
        timestamp,
        supabase: {
          configured: true,
          connected: false,
          latencyMs: 0,
          error: 'Unable to construct Supabase client.',
        },
      },
      { status: 503 }
    );
  }

  const started = Date.now();
  try {
    let { error } = await supabase.from('public_property_feed').select('id').limit(1);
    if (error) {
      const fallback = await supabase.from('properties').select('id').limit(1);
      error = fallback.error;
    }
    const latencyMs = Date.now() - started;

    if (error) {
      return NextResponse.json(
        {
          status: 'degraded',
          service: 'qaaga.com',
          timestamp,
          supabase: {
            configured: true,
            connected: false,
            latencyMs,
            error: error.message,
          },
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      status: 'ok',
      service: 'qaaga.com',
      timestamp,
      supabase: {
        configured: true,
        connected: true,
        latencyMs,
      },
    });
  } catch (err: unknown) {
    const latencyMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'Supabase probe failed';
    return NextResponse.json(
      {
        status: 'degraded',
        service: 'qaaga.com',
        timestamp,
        supabase: {
          configured: true,
          connected: false,
          latencyMs,
          error: message,
        },
      },
      { status: 503 }
    );
  }
}
