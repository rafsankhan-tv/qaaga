import { NextRequest, NextResponse } from 'next/server';
import { ReviewSchema } from '@/lib/validations';
import {
  createServerAnonClient,
  getServerSupabaseEnv,
  requireAuthenticatedUser,
} from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const listingId = searchParams.get('listingId')?.trim();

  if (!listingId || !/^[A-Za-z0-9_-]{1,120}$/.test(listingId)) {
    return NextResponse.json({ error: 'Invalid or missing listingId' }, { status: 400 });
  }

  const env = getServerSupabaseEnv();
  const supabase = env.configured ? createServerAnonClient() : null;
  if (!supabase) {
    return NextResponse.json(
      { reviews: [], status: 'error', error: 'Supabase not configured' },
      { status: 503 }
    );
  }

  try {
    const { data, error } = await supabase
      .from('reviews')
      .select('id, property_id, listing_id, author, rating, comment, created_at')
      .or(`property_id.eq.${listingId},listing_id.eq.${listingId}`)
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json(
        { reviews: [], status: 'error', error: error.message },
        { status: 503 }
      );
    }

    const reviews = Array.isArray(data)
      ? data.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          author: String(r.author || 'Guest'),
          date: new Date(String(r.created_at || Date.now())).toLocaleDateString('en-US', {
            month: 'short',
            year: 'numeric',
          }),
          rating: Number(r.rating) || 5,
          comment: String(r.comment || ''),
        }))
      : [];

    return NextResponse.json({ reviews, status: reviews.length > 0 ? 'ok' : 'empty' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch reviews';
    return NextResponse.json({ reviews: [], status: 'error', error: message }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = ReviewSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid review payload', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { listingId, author, rating, comment } = validated.data;
    const db = auth.ctx.adminClient || auth.ctx.client;

    const { data, error } = await db
      .from('reviews')
      .insert({
        property_id: listingId,
        listing_id: listingId,
        reviewer_email: auth.ctx.email,
        author: author || auth.ctx.fullName,
        rating,
        comment,
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to save review' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        review: {
          id: String(data.id),
          author: String(data.author),
          date: new Date(String(data.created_at || Date.now())).toLocaleDateString('en-US', {
            month: 'short',
            year: 'numeric',
          }),
          rating: Number(data.rating),
          comment: String(data.comment),
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to submit review';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
