import { NextRequest, NextResponse } from 'next/server';
import { QaagaListing } from '@/data/listings';
import { ListingSchema, ListingUpdateSchema } from '@/lib/validations';
import {
  createServerAnonClient,
  getServerSupabaseEnv,
  requireAuthenticatedUser,
} from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

function mapListingRow(row: Record<string, unknown>) {
  const image = typeof row.image === 'string' && row.image ? row.image : '/assets/kl-ui/kl-1.jpg';
  const rawGallery = Array.isArray(row.gallery)
    ? row.gallery.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 10)
    : [];
  const galleryBase = rawGallery.length > 0 ? rawGallery : [image];
  const rawGalleryDetails = Array.isArray(row.gallery_details)
    ? row.gallery_details
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item, index) => ({
          url: typeof item.url === 'string' && item.url ? item.url : galleryBase[index] || image,
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `Photo ${index + 1}`,
          type: item.type === 'video' ? 'video' as const : 'image' as const,
          source: item.source === 'youtube' ? 'youtube' as const : item.source === 'upload' ? 'upload' as const : undefined,
        }))
        .filter((item) => Boolean(item.url))
        .slice(0, 13)
    : [];
  const galleryDetails = rawGalleryDetails.length > 0
    ? rawGalleryDetails
    : galleryBase.map((url, index) => ({ url, title: index === 0 ? 'Cover Photo' : `Photo ${index + 1}` }));
  const priceDaily =
    Number(row.price_daily) ||
    Math.max(1, Math.round((Number(row.two_night_price_usd) || 120) / 2));

  return {
    id: String(row.id),
    title: String(row.title || 'Untitled Listing'),
    area: String(row.area || 'Kuala Lumpur'),
    city: String(row.city || 'Kuala Lumpur'),
    subType: String(row.sub_type || row.property_type || 'Apartment'),
    propertyType: typeof row.property_type === 'string' ? row.property_type : undefined,
    roomType: typeof row.room_type === 'string' ? row.room_type : 'Entire place',
    category: (row.category as QaagaListing['category']) || 'stay',
    twoNightPriceUsd:
      Number(row.two_night_price_usd) || priceDaily * 2,
    oneNightPriceUsd: priceDaily,
    priceDaily,
    priceWeekly: Number(row.price_weekly) || priceDaily * 6,
    priceMonthly: Number(row.price_monthly) || priceDaily * 24,
    rating: String(row.rating ?? '5.0'),
    reviewsCount: Number(row.reviews_count) || 0,
    guestFavorite: Boolean(row.guest_favorite ?? row.is_featured),
    image,
    gallery: galleryBase,
    galleryDetails,
    maxGuests: Number(row.max_guests) || 2,
    bedrooms: String(row.bedrooms || '1 bedroom'),
    bathrooms: Number(row.bathrooms) || 1,
    beds: Number(row.beds) || 1,
    hostName: String(row.host_name || 'Host'),
    hostEmail: typeof row.host_email === 'string' ? row.host_email : undefined,
    hostYears: Number(row.host_years) || 1,
    createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
    amenities: Array.isArray(row.amenities)
      ? row.amenities.filter((x): x is string => typeof x === 'string')
      : [],
    facilities:
      row.facilities && typeof row.facilities === 'object'
        ? (row.facilities as Record<string, boolean>)
        : undefined,
    description: String(row.description || ''),
    inPopularKL: Boolean(row.in_popular_kl),
    status: typeof row.status === 'string' ? row.status : 'active',
  };
}

export async function GET(req: NextRequest) {
  const env = getServerSupabaseEnv();
  if (!env.configured) {
    return NextResponse.json(
      {
        listings: [],
        total: 0,
        status: 'error',
        error: 'Supabase is not configured. Set SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
      },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(req.url);
  const category = searchParams.get('category');
  const q = searchParams.get('q')?.toLowerCase().trim();
  const sort = searchParams.get('sort');
  const hostEmail = searchParams.get('hostEmail')?.toLowerCase().trim();
  const includeAll = searchParams.get('includeAll') === 'true';

  let client = createServerAnonClient();
  let canViewPrivateProperties = false;

  if (includeAll || hostEmail) {
    const auth = await requireAuthenticatedUser(req);
    if (!auth.ok) {
      return auth.response;
    }

    // Private host feeds must never fall back to the public feed.
    // Otherwise every host could receive every active listing and the UI
    // could incorrectly associate those rows with the signed-in host.
    if (includeAll && !auth.ctx.isAdmin) {
      return NextResponse.json({ error: 'Only an administrator can view all listings.' }, { status: 403 });
    }
    if (hostEmail && hostEmail !== auth.ctx.email && !auth.ctx.isAdmin) {
      return NextResponse.json({ error: 'Forbidden: You can only view your own listings.' }, { status: 403 });
    }

    client = auth.ctx.client;
    canViewPrivateProperties = auth.ctx.isAdmin || Boolean(hostEmail && hostEmail === auth.ctx.email);
  }

  if (!client) {
    return NextResponse.json(
      { listings: [], total: 0, status: 'error', error: 'Supabase client unavailable' },
      { status: 503 }
    );
  }

  try {
    const targetTable = canViewPrivateProperties ? 'properties' : 'public_property_feed';
    let query = client.from(targetTable).select('*').order('created_at', { ascending: false });

    if (canViewPrivateProperties) {
      if (hostEmail) {
        query = query.ilike('host_email', hostEmail);
      }
    } else {
      query = query.eq('status', 'active');
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { listings: [], total: 0, status: 'error', error: error.message },
        { status: 503 }
      );
    }

    let items = Array.isArray(data)
      ? data.map((row) => mapListingRow(row as Record<string, unknown>))
      : [];

    if (category && category !== 'all') {
      items = items.filter((item) => item.category === category);
    }

    if (q) {
      items = items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.area.toLowerCase().includes(q) ||
          item.city.toLowerCase().includes(q)
      );
    }

    if (sort === 'price-asc') {
      items.sort((a, b) => a.priceDaily - b.priceDaily);
    } else if (sort === 'price-desc') {
      items.sort((a, b) => b.priceDaily - a.priceDaily);
    } else if (sort === 'rating') {
      items.sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
    }

    return NextResponse.json(
      { listings: items, total: items.length, status: items.length > 0 ? 'ok' : 'empty' },
      {
        headers: {
          'Cache-Control': canViewPrivateProperties
            ? 'no-store'
            : 'public, s-maxage=15, stale-while-revalidate=60',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load properties from Supabase';
    return NextResponse.json(
      { listings: [], total: 0, status: 'error', error: message },
      { status: 503 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  if (auth.ctx.role !== 'host' && !auth.ctx.isAdmin) {
    return NextResponse.json(
      { error: 'Please create or activate your Host Profile before publishing a listing.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const validated = ListingSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validated.error.format() },
        { status: 422 }
      );
    }

    const listing = validated.data;
    const ownerEmail =
      auth.ctx.isAdmin && listing.hostEmail ? listing.hostEmail.toLowerCase() : auth.ctx.email;

    const validPropertyTypes = new Set([
      'Apartment',
      'Studio',
      'Private Room',
      'Sky Condo',
      'Villa',
      'Suite',
      'Penthouse',
    ]);
    const mappedPropertyType =
      listing.propertyType ||
      (validPropertyTypes.has(listing.subType) ? listing.subType : 'Apartment');

    const dailyPrice = listing.priceDaily ?? Math.max(1, Math.round(listing.twoNightPriceUsd / 2));
    const db = auth.ctx.client;
    const baseInsert = {
      id: listing.id,
      host_email: ownerEmail,
      host_name: listing.hostName || auth.ctx.fullName,
      title: listing.title,
      description: listing.description,
      property_type: mappedPropertyType,
      room_type: listing.roomType || 'Entire place',
      category: listing.category,
      city: listing.city,
      area: listing.area,
      two_night_price_usd: listing.twoNightPriceUsd,
      price_daily: dailyPrice,
      price_weekly: listing.priceWeekly ?? dailyPrice * 6,
      price_monthly: listing.priceMonthly ?? dailyPrice * 24,
      max_guests: listing.maxGuests,
      bedrooms: listing.bedrooms,
      bathrooms: listing.bathrooms ?? 1,
      beds: listing.beds ?? 1,
      rating: Number(listing.rating) || 5.0,
      reviews_count: listing.reviewsCount,
      guest_favorite: listing.guestFavorite,
      in_popular_kl: true,
      status: auth.ctx.isAdmin ? listing.status || 'active' : 'pending_approval',
      image: listing.image,
      gallery: listing.gallery.length > 0 ? listing.gallery : [listing.image],
      gallery_details: listing.galleryDetails.length > 0
        ? listing.galleryDetails.slice(0, 13)
        : (listing.gallery.length > 0 ? listing.gallery : [listing.image]).slice(0, 10).map((url, index) => ({ url, title: index === 0 ? 'Cover Photo' : `Photo ${index + 1}`, type: 'image' })),
      amenities: listing.amenities,
      facilities: listing.facilities || {
        wifi: true,
        ac: true,
        kitchen: true,
        pool: false,
        gym: false,
        parking: false,
      },
    };

    let { data, error } = await db
      .from('properties')
      .insert(baseInsert)
      .select('*')
      .single();

    // If server runs with user JWT (without service role) and RLS enforces pending_approval
    if (
      error &&
      !auth.ctx.adminClient &&
      !auth.ctx.isAdmin &&
      (error.code === '42501' || /row-level security/i.test(error.message))
    ) {
      const retry = await db
        .from('properties')
        .insert({ ...baseInsert, status: 'pending_approval' })
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to save listing in Supabase' },
        { status: 500 }
      );
    }

    const mapped = mapListingRow(data as Record<string, unknown>);
    return NextResponse.json(
      {
        success: true,
        listing: mapped,
        pendingApproval: mapped.status === 'pending_approval',
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create listing';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = ListingUpdateSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { id, ...updates } = validated.data;
    const db = auth.ctx.client;

    const { data: existing, error: fetchError } = await db
      .from('properties')
      .select('id, host_email')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: 'Listing not found' }, { status: 404 });
    }
    if (
      String(existing.host_email || '').toLowerCase() !== auth.ctx.email &&
      !auth.ctx.isAdmin
    ) {
      return NextResponse.json(
        { error: 'Forbidden: You can only update your own properties.' },
        { status: 403 }
      );
    }

    if (updates.status !== undefined && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Only an administrator can approve, reject, or change listing status.' },
        { status: 403 }
      );
    }

    const patchPayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.title !== undefined) patchPayload.title = updates.title;
    if (updates.hostName !== undefined && auth.ctx.isAdmin) patchPayload.host_name = updates.hostName;
    if (updates.description !== undefined) patchPayload.description = updates.description;
    if (updates.area !== undefined) patchPayload.area = updates.area;
    if (updates.city !== undefined) patchPayload.city = updates.city;
    if (updates.category !== undefined) patchPayload.category = updates.category;
    if (updates.propertyType !== undefined) patchPayload.property_type = updates.propertyType;
    if (updates.roomType !== undefined) patchPayload.room_type = updates.roomType;
    if (updates.twoNightPriceUsd !== undefined) {
      patchPayload.two_night_price_usd = updates.twoNightPriceUsd;
      patchPayload.price_daily =
        updates.priceDaily ?? Math.max(1, Math.round(updates.twoNightPriceUsd / 2));
    } else if (updates.priceDaily !== undefined) {
      patchPayload.price_daily = updates.priceDaily;
      patchPayload.two_night_price_usd = updates.priceDaily * 2;
    }
    if (updates.priceWeekly !== undefined) patchPayload.price_weekly = updates.priceWeekly;
    if (updates.priceMonthly !== undefined) patchPayload.price_monthly = updates.priceMonthly;
    if (updates.maxGuests !== undefined) patchPayload.max_guests = updates.maxGuests;
    if (updates.bedrooms !== undefined) patchPayload.bedrooms = updates.bedrooms;
    if (updates.bathrooms !== undefined) patchPayload.bathrooms = updates.bathrooms;
    if (updates.beds !== undefined) patchPayload.beds = updates.beds;
    if (updates.image !== undefined) patchPayload.image = updates.image;
    if (updates.gallery !== undefined) patchPayload.gallery = updates.gallery;
    if (updates.galleryDetails !== undefined) patchPayload.gallery_details = updates.galleryDetails;
    if (updates.amenities !== undefined) patchPayload.amenities = updates.amenities;
    if (updates.facilities !== undefined) patchPayload.facilities = updates.facilities;
    if (updates.guestFavorite !== undefined && auth.ctx.isAdmin) {
      patchPayload.guest_favorite = updates.guestFavorite;
    }
    if (updates.status !== undefined) patchPayload.status = updates.status;

    const { data: updated, error: updateError } = await db
      .from('properties')
      .update(patchPayload)
      .eq('id', id)
      .select('*')
      .single();

    if (updateError || !updated) {
      const statusCode =
        updateError && /administrator can approve/i.test(updateError.message) ? 403 : 500;
      return NextResponse.json(
        { error: updateError?.message || 'Failed to update listing' },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      listing: mapListingRow(updated as Record<string, unknown>),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update listing';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Missing listing id parameter.' }, { status: 400 });
  }

  const db = auth.ctx.client;
  const { data: existing, error: fetchError } = await db
    .from('properties')
    .select('id, host_email')
    .eq('id', id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'Listing not found.' }, { status: 404 });
  }

  if (
    String(existing.host_email || '').toLowerCase() !== auth.ctx.email &&
    !auth.ctx.isAdmin
  ) {
    return NextResponse.json(
      { error: 'Forbidden: You can only delete your own properties.' },
      { status: 403 }
    );
  }

  // Keep reservation history intact: bookings reference properties with ON DELETE RESTRICT.
  const { count: bookingCount, error: bookingCountError } = await db
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', id);

  if (bookingCountError) {
    return NextResponse.json(
      { error: `Unable to check existing reservations: ${bookingCountError.message}` },
      { status: 500 }
    );
  }

  if ((bookingCount || 0) > 0) {
    const { error: archiveError } = await db
      .from('properties')
      .update({ status: 'inactive', updated_at: new Date().toISOString() })
      .eq('id', id);

    if (archiveError) {
      return NextResponse.json({ error: archiveError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      id,
      deleted: false,
      archived: true,
      message: 'This listing has existing bookings, so it was archived to preserve reservation history.',
    });
  }

  const { error: deleteError } = await db.from('properties').delete().eq('id', id);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, id, deleted: true, archived: false });
}
