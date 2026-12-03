import { NextRequest, NextResponse } from 'next/server';
import { ProfileSchema } from '@/lib/validations';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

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
    const { data, error } = await db
      .from('profiles')
      .select('*')
      .eq('email', requestedEmail)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json(
        { error: 'Profile record not found in Supabase.' },
        { status: 404 }
      );
    }

    const isLinkedActiveAdmin =
      data.role === 'admin' &&
      data.status === 'active' &&
      (requestedEmail === auth.ctx.email ? auth.ctx.isAdmin : Boolean(data.auth_user_id));

    return NextResponse.json({
      profile: {
        fullName: data.full_name,
        email: data.email,
        city: data.city || 'Kuala Lumpur',
        phone: data.phone || '',
        bio: data.bio || '',
        avatarUrl: data.avatar_url || '',
        emergencyContact: data.emergency_contact || '',
        role: isLinkedActiveAdmin ? 'admin' : data.role === 'admin' ? 'customer' : data.role || 'customer',
        status: data.status || 'active',
        verified: Boolean(data.verified),
        identityStatus: data.identity_status || 'unverified',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = ProfileSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid profile data', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { fullName, email, city, phone, bio, avatarUrl, emergencyContact, role } = validated.data;
    const targetEmail = email.toLowerCase();

    if (targetEmail !== auth.ctx.email && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: You can only update your own profile.' },
        { status: 403 }
      );
    }

    // Admin role is never assignable from self-service updates or email alone
    const requestedSafeRole = role === 'host' ? 'host' : role === 'guest' ? 'guest' : 'customer';
    const safeRole =
      auth.ctx.isAdmin && auth.ctx.email === targetEmail ? 'admin' : requestedSafeRole;

    const db = auth.ctx.adminClient || auth.ctx.client;
    const upsertPayload: Record<string, unknown> = {
      full_name: fullName,
      email: targetEmail,
      city,
      phone: phone || null,
      bio: bio || null,
      avatar_url: avatarUrl || null,
      emergency_contact: emergencyContact || null,
      role: safeRole,
      updated_at: new Date().toISOString(),
    };
    if (targetEmail === auth.ctx.email) {
      upsertPayload.auth_user_id = auth.ctx.user.id;
    }

    const { data, error } = await db
      .from('profiles')
      .upsert(upsertPayload, { onConflict: 'email' })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to save profile in Supabase' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      profile: {
        fullName: data.full_name,
        email: data.email,
        city: data.city || 'Kuala Lumpur',
        phone: data.phone || '',
        bio: data.bio || '',
        avatarUrl: data.avatar_url || '',
        emergencyContact: data.emergency_contact || '',
        role: data.role,
        status: data.status || 'active',
        verified: Boolean(data.verified),
        identityStatus: data.identity_status || 'unverified',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update profile';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
