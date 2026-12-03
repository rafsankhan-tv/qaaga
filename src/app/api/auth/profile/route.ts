import { NextRequest, NextResponse } from 'next/server';
import { ProfileSchema } from '@/lib/validations';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

function mapProfile(data: Record<string, unknown>, isAdmin: boolean) {
  const role = isAdmin
    ? 'admin'
    : data.role === 'admin'
    ? 'guest'
    : String(data.role || 'guest');

  return {
    fullName: String(data.full_name || ''),
    email: String(data.email || ''),
    city: String(data.city || 'Kuala Lumpur'),
    phone: String(data.phone || ''),
    bio: String(data.bio || ''),
    avatarUrl: String(data.avatar_url || ''),
    emergencyContact: String(data.emergency_contact || ''),
    role,
    status: String(data.status || 'active'),
    verified: Boolean(data.verified),
    identityStatus: String(data.identity_status || 'unverified'),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const requestedEmail = (searchParams.get('email') || auth.ctx.email).trim().toLowerCase();

  if (requestedEmail !== auth.ctx.email && !auth.ctx.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: You can only view your own profile.' },
      { status: 403 }
    );
  }

  const db = auth.ctx.adminClient || auth.ctx.client;
  try {
    let { data, error } = await db
      .from('profiles')
      .select('*')
      .eq('email', requestedEmail)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // A verified login always gets a DB-backed guest profile on first access.
    if (!data && requestedEmail === auth.ctx.email) {
      const { data: created, error: createError } = await db
        .from('profiles')
        .insert({
          id: auth.ctx.user.id,
          email: auth.ctx.email,
          full_name: auth.ctx.fullName || auth.ctx.email.split('@')[0],
          city: 'Kuala Lumpur',
          role: 'guest',
          status: 'active',
          verified: false,
          identity_status: 'unverified',
          updated_at: new Date().toISOString(),
        })
        .select('*')
        .single();

      if (createError || !created) {
        return NextResponse.json(
          { error: createError?.message || 'Unable to create guest profile.' },
          { status: 500 }
        );
      }
      data = created;
    }

    if (!data) {
      return NextResponse.json({ error: 'Profile record not found in Supabase.' }, { status: 404 });
    }

    const isLinkedActiveAdmin =
      data.role === 'admin' &&
      data.status === 'active' &&
      requestedEmail === auth.ctx.email &&
      auth.ctx.isAdmin &&
      data.id === auth.ctx.user.id;

    return NextResponse.json({ profile: mapProfile(data as Record<string, unknown>, isLinkedActiveAdmin) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const validated = ProfileSchema.safeParse(await req.json().catch(() => null));
    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid profile data', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { fullName, email, city, phone, bio, avatarUrl, emergencyContact } = validated.data;
    const targetEmail = email.trim().toLowerCase();

    if (targetEmail !== auth.ctx.email && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: You can only update your own profile.' },
        { status: 403 }
      );
    }

    const db = auth.ctx.adminClient || auth.ctx.client;
    const payload = {
      full_name: fullName,
      city,
      phone: phone || null,
      bio: bio || null,
      avatar_url: avatarUrl || null,
      emergency_contact: emergencyContact || null,
      updated_at: new Date().toISOString(),
    };

    const { data: existing, error: lookupError } = await db
      .from('profiles')
      .select('id')
      .eq('email', targetEmail)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }

    let data: Record<string, unknown> | null = null;
    let error: { message: string } | null = null;

    if (existing) {
      const result = await db
        .from('profiles')
        .update(payload)
        .eq('email', targetEmail)
        .select('*')
        .single();
      data = result.data as Record<string, unknown> | null;
      error = result.error;
    } else if (targetEmail === auth.ctx.email) {
      const result = await db
        .from('profiles')
        .insert({
          id: auth.ctx.user.id,
          email: auth.ctx.email,
          ...payload,
          role: 'guest',
          status: 'active',
          verified: false,
          identity_status: 'unverified',
        })
        .select('*')
        .single();
      data = result.data as Record<string, unknown> | null;
      error = result.error;
    } else {
      return NextResponse.json({ error: 'Profile record not found.' }, { status: 404 });
    }

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to save profile in Supabase.' },
        { status: 500 }
      );
    }

    const isOwnAdmin =
      targetEmail === auth.ctx.email &&
      auth.ctx.isAdmin &&
      data.id === auth.ctx.user.id &&
      data.role === 'admin';

    return NextResponse.json({
      success: true,
      profile: mapProfile(data, isOwnAdmin),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
