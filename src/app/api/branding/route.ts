import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_BRANDING,
  DEFAULT_FAVICON_URL,
  DEFAULT_SITE_LOGO_URL,
  SiteBranding,
} from '@/data/listings';
import {
  readServerBranding,
  sanitizeBranding,
  writeServerBranding,
} from '@/lib/brandingStorage.server';
import {
  createServerAnonClient,
  getServerSupabaseEnv,
  requireAdminUser,
} from '@/lib/supabaseAuth.server';
import { BrandingUpdateSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
};

async function readBrandingWithSupabaseSync(): Promise<SiteBranding> {
  const local = await readServerBranding();
  const env = getServerSupabaseEnv();
  if (!env.configured) return local;

  const supabase = createServerAnonClient();
  if (!supabase) return local;

  try {
    const { data, error } = await supabase
      .from('site_branding')
      .select('*')
      .eq('id', 'default_branding')
      .maybeSingle();

    if (!error && data) {
      const dbRevision = Number(data.revision) || 0;
      if (dbRevision >= local.revision) {
        return sanitizeBranding({
          logoUrl: data.logo_url ?? null,
          faviconUrl: data.favicon_url ?? null,
          altText: data.alt_text || 'qaaga.com',
          fallbackText: data.fallback_text || 'qaaga',
          fallbackDomain: data.fallback_domain || '.com',
          showTextWhenRemoved: data.show_text_when_removed ?? true,
          size: data.size || 'md',
          blendMultiply: Boolean(data.blend_multiply),
          revision: dbRevision,
          updatedAt: data.updated_at || new Date().toISOString(),
        });
      }
    }
  } catch {
    // Fallback cleanly to local server file store
  }

  return local;
}

async function persistBrandingToSupabase(
  client: NonNullable<ReturnType<typeof createServerAnonClient>>,
  branding: SiteBranding
) {
  await client.from('site_branding').upsert(
    {
      id: 'default_branding',
      logo_url: branding.logoUrl,
      favicon_url: branding.faviconUrl,
      alt_text: branding.altText,
      fallback_text: branding.fallbackText,
      fallback_domain: branding.fallbackDomain,
      show_text_when_removed: branding.showTextWhenRemoved,
      size: branding.size,
      blend_multiply: branding.blendMultiply,
      revision: branding.revision,
      updated_at: branding.updatedAt,
    },
    { onConflict: 'id' }
  );
}

export async function GET() {
  const branding = await readBrandingWithSupabaseSync();
  return NextResponse.json({ branding }, { headers: NO_STORE_HEADERS });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = BrandingUpdateSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid branding payload', details: validated.error.format() },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const current = await readBrandingWithSupabaseSync();
    const payload = validated.data;
    const nextRevision = Math.max(Date.now(), current.revision + 1);

    const merged = sanitizeBranding({
      ...current,
      ...payload,
      logoUrl:
        payload.logoUrl === null
          ? null
          : typeof payload.logoUrl === 'string'
          ? payload.logoUrl.trim() || null
          : current.logoUrl,
      faviconUrl:
        payload.faviconUrl === null
          ? null
          : typeof payload.faviconUrl === 'string'
          ? payload.faviconUrl.trim() || null
          : current.faviconUrl,
      revision: nextRevision,
      updatedAt: new Date().toISOString(),
    });

    const saved = await writeServerBranding(merged);
    await persistBrandingToSupabase(auth.ctx.adminClient || auth.ctx.client, saved);
    return NextResponse.json({ branding: saved }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update branding';
    return NextResponse.json({ error: message }, { status: 400, headers: NO_STORE_HEADERS });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if (!auth.ok) return auth.response;

  const reset = req.nextUrl.searchParams.get('reset') === 'true';
  const target = req.nextUrl.searchParams.get('target');
  const current = await readBrandingWithSupabaseSync();
  const nextRevision = Math.max(Date.now(), current.revision + 1);
  const db = auth.ctx.adminClient || auth.ctx.client;

  if (target === 'favicon') {
    const updatedFavicon = await writeServerBranding({
      ...current,
      faviconUrl: reset ? DEFAULT_FAVICON_URL : null,
      revision: nextRevision,
      updatedAt: new Date().toISOString(),
    });
    await persistBrandingToSupabase(db, updatedFavicon);
    return NextResponse.json({ branding: updatedFavicon }, { headers: NO_STORE_HEADERS });
  }

  if (target === 'logo') {
    const updatedLogo = await writeServerBranding({
      ...current,
      logoUrl: reset ? DEFAULT_SITE_LOGO_URL : null,
      revision: nextRevision,
      updatedAt: new Date().toISOString(),
    });
    await persistBrandingToSupabase(db, updatedLogo);
    return NextResponse.json({ branding: updatedLogo }, { headers: NO_STORE_HEADERS });
  }

  const nextState = reset
    ? { ...DEFAULT_BRANDING, revision: nextRevision, updatedAt: new Date().toISOString() }
    : { ...current, logoUrl: null, revision: nextRevision, updatedAt: new Date().toISOString() };

  const saved = await writeServerBranding(nextState);
  await persistBrandingToSupabase(db, saved);
  return NextResponse.json({ branding: saved }, { headers: NO_STORE_HEADERS });
}
