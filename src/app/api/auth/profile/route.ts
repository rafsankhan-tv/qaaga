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
      (requestedEmail === auth.ctx.email
        ? auth.ctx.isAdmin && data.id === auth.ctx.user.id
        : auth.ctx.isAdmin);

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

    const { fullName, email, city, phone, bio, avatarUrl, emergencyContact } = validated.data;
    const targetEmail = email.toLowerCase();

    if (targetEmail !== auth.ctx.email && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: You can only update your own profile.' },
        { status: 403 }
      );
    }

    const db = auth.ctx.adminClient || auth.ctx.client;
    const { data: existingProfile, error: lookupError } = await db
      .from('profiles')
      .select('id, email, role, status')
      .eq('email', targetEmail)
      .maybeSingle();

    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }
    if (!existingProfile) {
      return NextResponse.json(
        { error: 'Your QAAGA account profile was not found. Please verify your email again.' },
        { status: 404 }
      );
    }

    // Do not upsert or change role/status/identity flags here. New accounts are
    // created by OTP verification; host elevation uses its guarded RPC.
    const { data, error } = await db
      .from('profiles')
      .update({
        full_name: fullName,
        city,
        phone: phone || null,
        bio: bio || null,
        avatar_url: avatarUrl || null,
        emergency_contact: emergencyContact || null,
        updated_at: new Date().toISOString(),
      })
      .eq('email', targetEmail)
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
