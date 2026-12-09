import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

export const SUPER_ADMIN_EMAIL = 'rafsankhan.tv@gmail.com';

export interface ServerSupabaseEnv {
  url: string;
  publishableKey: string;
  secretKey: string;
  siteUrl: string;
  configured: boolean;
}

export function getServerSupabaseEnv(): ServerSupabaseEnv {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const validUrl = /^https?:\/\/[a-z0-9.-]+/i.test(url) && !url.includes('your-project.supabase.co');
  const configured = Boolean(url && publishableKey && validUrl);

  return {
    url: configured ? url : '',
    publishableKey: configured ? publishableKey : '',
    secretKey: configured ? secretKey : '',
    siteUrl,
    configured,
  };
}

function serverTimeoutFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (init?.signal) {
    return fetch(input, init);
  }
  const signal =
    typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(6000)
      : undefined;
  return fetch(input, { ...init, signal });
}

export function createServerAnonClient(): SupabaseClient | null {
  const { url, publishableKey, configured } = getServerSupabaseEnv();
  if (!configured) return null;
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: serverTimeoutFetch },
  });
}

export const createServerPublicClient = createServerAnonClient;

export function createServerUserClient(accessToken: string): SupabaseClient | null {
  const { url, publishableKey, configured } = getServerSupabaseEnv();
  if (!configured || !accessToken) return null;
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: serverTimeoutFetch,
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function createServerAdminClient(): SupabaseClient | null {
  const { url, secretKey, configured } = getServerSupabaseEnv();
  if (!configured || !secretKey) return null;
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: serverTimeoutFetch },
  });
}

export function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export interface AuthenticatedContext {
  token: string;
  user: User;
  email: string;
  role: 'customer' | 'guest' | 'host' | 'admin';
  status: 'active' | 'suspended' | 'pending';
  verified: boolean;
  fullName: string;
  isAdmin: boolean;
  client: SupabaseClient;
  adminClient: SupabaseClient | null;
}

export type AuthFailure = {
  ok: false;
  response: NextResponse;
  ctx: AuthenticatedContext;
};

export type AuthSuccess = {
  ok: true;
  ctx: AuthenticatedContext;
  response: NextResponse;
};

export async function requireAuthenticatedUser(
  req: NextRequest
): Promise<AuthSuccess | AuthFailure> {
  const env = getServerSupabaseEnv();
  if (!env.configured) {
    return {
      ok: false,
      ctx: undefined as unknown as AuthenticatedContext,
      response: NextResponse.json(
        {
          error:
            'Supabase is not configured on the server. Set SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
          code: 'SUPABASE_NOT_CONFIGURED',
        },
        { status: 503 }
      ),
    };
  }

  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      ctx: undefined as unknown as AuthenticatedContext,
      response: NextResponse.json(
        { error: 'Authentication required. Missing Bearer access token.', code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    };
  }

  const anon = createServerAnonClient();
  if (!anon) {
    return {
      ok: false,
      ctx: undefined as unknown as AuthenticatedContext,
      response: NextResponse.json(
        { error: 'Supabase client unavailable.', code: 'SUPABASE_NOT_CONFIGURED' },
        { status: 503 }
      ),
    };
  }

  try {
    const { data, error } = await anon.auth.getUser(token);
    if (error || !data?.user?.email) {
      return {
        ok: false,
        ctx: undefined as unknown as AuthenticatedContext,
        response: NextResponse.json(
          { error: 'Invalid or expired authentication session.', code: 'INVALID_SESSION' },
          { status: 401 }
        ),
      };
    }

    const email = data.user.email.trim().toLowerCase();
    const userClient = createServerUserClient(token)!;
    const adminClient = createServerAdminClient();
    const lookupClient = adminClient || userClient;

    const { data: profile, error: profileError } = await lookupClient
      .from('profiles')
      .select('id, email, full_name, role, status, verified')
      .eq('email', email)
      .maybeSingle();

    if (profileError) {
      return {
        ok: false,
        ctx: undefined as unknown as AuthenticatedContext,
        response: NextResponse.json(
          { error: 'Unable to load your QAAGA account profile.', code: 'PROFILE_LOOKUP_FAILED' },
          { status: 503 }
        ),
      };
    }

    if (profile?.status === 'suspended') {
      return {
        ok: false,
        ctx: undefined as unknown as AuthenticatedContext,
        response: NextResponse.json(
          { error: 'Your account has been suspended.', code: 'ACCOUNT_SUSPENDED' },
          { status: 403 }
        ),
      };
    }

    const dbRole = (profile?.role || 'guest') as 'customer' | 'guest' | 'host' | 'admin';
    const hasConfirmedEmail = Boolean(data.user.email_confirmed_at);
    const isLinkedActiveAdmin =
      hasConfirmedEmail &&
      dbRole === 'admin' &&
      profile?.status === 'active' &&
      profile?.id === data.user.id;

    const effectiveRole: 'customer' | 'guest' | 'host' | 'admin' = isLinkedActiveAdmin
      ? 'admin'
      : dbRole === 'admin'
      ? 'customer'
      : dbRole;

    return {
      ok: true,
      response: undefined as unknown as NextResponse,
      ctx: {
        token,
        user: data.user,
        email,
        role: effectiveRole,
        status: (profile?.status || 'active') as 'active' | 'suspended' | 'pending',
        verified: Boolean(profile?.verified),
        fullName:
          profile?.full_name ||
          (typeof data.user.user_metadata?.full_name === 'string'
            ? data.user.user_metadata.full_name
            : '') ||
          email.split('@')[0],
        isAdmin: effectiveRole === 'admin',
        client: userClient,
        adminClient,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Authentication verification failed';
    return {
      ok: false,
      ctx: undefined as unknown as AuthenticatedContext,
      response: NextResponse.json(
        { error: message, code: 'AUTH_VERIFICATION_FAILED' },
        { status: 503 }
      ),
    };
  }
}

export async function requireAdminUser(req: NextRequest): Promise<AuthSuccess | AuthFailure> {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth;

  if (!auth.ctx.isAdmin) {
    return {
      ok: false,
      ctx: undefined as unknown as AuthenticatedContext,
      response: NextResponse.json(
        { error: 'Forbidden: Administrator role required.', code: 'FORBIDDEN' },
        { status: 403 }
      ),
    };
  }

  return auth;
}
