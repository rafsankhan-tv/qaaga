import { createClient, SupabaseClient } from '@supabase/supabase-js';

export function getSiteUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function getSupabaseConfig(): { url: string; key: string; configured: boolean } {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const validUrl = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || /^https?:\/\//i.test(url);
  const configured = Boolean(url && key && validUrl && !url.includes('your-project.supabase.co'));

  return {
    url: configured ? url : '',
    key: configured ? key : '',
    configured,
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().configured;
}

let cachedClient: SupabaseClient | null = null;
let lastUrl = '';
let lastKey = '';

function timeoutFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (init?.signal) {
    return fetch(input, init);
  }
  const signal =
    typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(8000)
      : undefined;
  return fetch(input, { ...init, signal });
}

export function getSupabase(): SupabaseClient | null {
  const { url, key, configured } = getSupabaseConfig();

  if (!configured || !url || !key) return null;

  if (cachedClient && url === lastUrl && key === lastKey) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      global: {
        fetch: timeoutFetch,
      },
    });
    lastUrl = url;
    lastKey = key;
    return cachedClient;
  } catch (err) {
    console.warn('Supabase client initialization notice:', err);
    return null;
  }
}

export async function getAccessToken(): Promise<string | null> {
  const client = getSupabase();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

export interface SupabaseTestResult {
  connected: boolean;
  configured: boolean;
  url: string;
  keyPrefix: string;
  latencyMs: number;
  message: string;
  details?: Record<string, unknown>;
}

export async function testSupabaseConnection(): Promise<SupabaseTestResult> {
  const { url, key, configured } = getSupabaseConfig();
  const startTime = Date.now();
  const keyPrefix = key ? `${key.slice(0, 12)}...` : 'Not configured';

  if (!configured || !url || !key) {
    return {
      connected: false,
      configured: false,
      url: 'Not configured',
      keyPrefix: 'Not configured',
      latencyMs: 0,
      message:
        'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY environment variables.',
    };
  }

  try {
    const res = await fetch('/api/health', {
      cache: 'no-store',
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(6000)
          : undefined,
    });
    const payload = await res.json().catch(() => ({}));
    const latencyMs = Date.now() - startTime;

    if (!res.ok || !payload?.supabase?.connected) {
      return {
        connected: false,
        configured: true,
        url,
        keyPrefix,
        latencyMs,
        message:
          payload?.supabase?.error ||
          payload?.message ||
          `Health probe returned HTTP ${res.status}`,
        details: payload,
      };
    }

    return {
      connected: true,
      configured: true,
      url,
      keyPrefix,
      latencyMs,
      message: `Live Supabase connected (${latencyMs}ms)`,
      details: payload,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startTime;
    const msg = err instanceof Error ? err.message : 'Network or timeout error';
    return {
      connected: false,
      configured: true,
      url,
      keyPrefix,
      latencyMs,
      message: `Connection failed: ${msg}`,
    };
  }
}
