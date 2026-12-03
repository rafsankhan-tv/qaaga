import { NextRequest, NextResponse } from 'next/server';
import { HostActivationSchema } from '@/lib/validations';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const parsed = HostActivationSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please provide a valid host name and city.', details: parsed.error.format() },
      { status: 422 }
    );
  }

  const { fullName, city, phone, bio, avatarUrl } = parsed.data;
  const { data, error } = await auth.ctx.client.rpc('activate_my_host_profile', {
    p_full_name: fullName,
    p_city: city,
    p_phone: phone || null,
    p_bio: bio || null,
    p_avatar_url: avatarUrl || null,
  });

  if (error || !data || typeof data !== 'object') {
    return NextResponse.json(
      { error: error?.message || 'Unable to activate the host profile.' },
      { status: 400 }
    );
  }

  const row = data as Record<string, unknown>;
  return NextResponse.json({
    success: true,
    profile: {
      fullName: String(row.full_name || fullName),
      email: String(row.email || auth.ctx.email),
      city: String(row.city || city),
      phone: String(row.phone || ''),
      bio: String(row.bio || ''),
      avatarUrl: String(row.avatar_url || ''),
      role: String(row.role || auth.ctx.role),
      status: String(row.status || 'active'),
      verified: Boolean(row.verified),
      identityStatus: String(row.identity_status || 'unverified'),
    },
  });
}
