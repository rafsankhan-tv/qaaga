import { NextRequest, NextResponse } from 'next/server';
import { BookingSchema, BookingStatusUpdateSchema } from '@/lib/validations';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

function mapBookingRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    confirmationCode: String(row.confirmation_code || ''),
    listingId: String(row.property_id || row.listing_id || ''),
    propertyId: String(row.property_id || row.listing_id || ''),
    title: String(row.title || ''),
    area: String(row.area || ''),
    image: String(row.image || ''),
    guestEmail: String(row.customer_email || row.guest_email || ''),
    guestName: String(row.customer_name || row.guest_name || ''),
    hostEmail: String(row.host_email || ''),
    hostName: String(row.host_name || ''),
    checkIn: row.check_in ? String(row.check_in) : undefined,
    checkOut: row.check_out ? String(row.check_out) : undefined,
    checkInLabel: String(row.check_in_label || ''),
    nights: Number(row.nights) || 1,
    guests: Number(row.guests) || 1,
    totalUsd: Number(row.total_usd) || 0,
    status: String(row.status || 'Pending'),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const emailParam = searchParams.get('email')?.trim().toLowerCase();
  const hostEmailParam = searchParams.get('hostEmail')?.trim().toLowerCase();

  if (emailParam && emailParam !== auth.ctx.email && !auth.ctx.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: Cannot view another customer bookings.' },
      { status: 403 }
    );
  }
  if (hostEmailParam && hostEmailParam !== auth.ctx.email && !auth.ctx.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: Cannot view another host bookings.' },
      { status: 403 }
    );
  }

  const db = auth.ctx.adminClient || auth.ctx.client;

  try {
    let query = db.from('bookings').select('*').order('created_at', { ascending: false });

    if (hostEmailParam) {
      query = query.eq('host_email', hostEmailParam);
    } else if (emailParam) {
      query = query.or(`customer_email.eq.${emailParam},guest_email.eq.${emailParam}`);
    } else if (!auth.ctx.isAdmin) {
      query = query.or(
        `customer_email.eq.${auth.ctx.email},guest_email.eq.${auth.ctx.email},host_email.eq.${auth.ctx.email}`
      );
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { bookings: [], count: 0, status: 'error', error: error.message },
        { status: 500 }
      );
    }

    const bookings = Array.isArray(data)
      ? data.map((row) => mapBookingRow(row as Record<string, unknown>))
      : [];

    return NextResponse.json({
      bookings,
      count: bookings.length,
      status: bookings.length > 0 ? 'ok' : 'empty',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error fetching bookings';
    return NextResponse.json(
      { bookings: [], count: 0, status: 'error', error: message },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = BookingSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid booking data', details: validated.error.format() },
        { status: 422 }
      );
    }

    const b = validated.data;
    const db = auth.ctx.adminClient || auth.ctx.client;
    const propertyId = b.propertyId || b.listingId;

    const todayIso = new Date().toISOString().split('T')[0];
    const checkIn = b.checkIn || todayIso;
    const checkOutDate = new Date(`${checkIn}T00:00:00Z`);
    checkOutDate.setUTCDate(checkOutDate.getUTCDate() + Math.max(1, b.nights));
    const checkOut = b.checkOut || checkOutDate.toISOString().split('T')[0];

    if (checkOut <= checkIn) {
      return NextResponse.json(
        { error: 'Check-out date must be after check-in date.' },
        { status: 422 }
      );
    }

    // Look up authoritative host email if property exists
    const { data: propertyRow } = await db
      .from('properties')
      .select('id, host_email, host_name')
      .eq('id', propertyId)
      .maybeSingle();

    const resolvedHostEmail =
      (typeof propertyRow?.host_email === 'string' && propertyRow.host_email.toLowerCase()) ||
      b.hostEmail?.toLowerCase() ||
      '';

    // Check overlapping active bookings
    const { data: conflicts, error: conflictErr } = await db
      .from('bookings')
      .select('id, check_in, check_out, status')
      .eq('property_id', propertyId)
      .in('status', ['Pending', 'Confirmed', 'Accepted'])
      .lt('check_in', checkOut)
      .gt('check_out', checkIn);

    if (conflictErr) {
      return NextResponse.json({ error: conflictErr.message }, { status: 500 });
    }

    if (Array.isArray(conflicts) && conflicts.length > 0) {
      return NextResponse.json(
        {
          error: 'Selected dates are already reserved. Please choose different dates.',
          code: 'DATE_CONFLICT',
        },
        { status: 409 }
      );
    }

    // Check host-blocked dates in property_availability
    const { data: blockedDates } = await db
      .from('property_availability')
      .select('date')
      .eq('property_id', propertyId)
      .eq('is_available', false)
      .gte('date', checkIn)
      .lt('date', checkOut);

    if (Array.isArray(blockedDates) && blockedDates.length > 0) {
      return NextResponse.json(
        {
          error: 'One or more selected dates are marked unavailable by the host.',
          code: 'DATE_UNAVAILABLE',
        },
        { status: 409 }
      );
    }

    const customerEmail = auth.ctx.isAdmin ? b.guestEmail.toLowerCase() : auth.ctx.email;
    const customerName = b.guestName || auth.ctx.fullName;

    const { data, error } = await db
      .from('bookings')
      .insert({
        id: b.id,
        confirmation_code: b.confirmationCode,
        property_id: propertyId,
        listing_id: b.listingId,
        customer_email: customerEmail,
        guest_email: customerEmail,
        customer_name: customerName,
        guest_name: customerName,
        host_email: resolvedHostEmail,
        host_name: (typeof propertyRow?.host_name === 'string' && propertyRow.host_name) || b.hostName,
        title: b.title,
        area: b.area,
        image: b.image,
        check_in: checkIn,
        check_out: checkOut,
        check_in_label: b.checkInLabel,
        nights: b.nights,
        guests: b.guests,
        total_usd: b.totalUsd,
        special_requests: b.specialRequests || null,
        status: b.status || 'Pending',
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to insert booking' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { success: true, booking: mapBookingRow(data as Record<string, unknown>) },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to process booking';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = BookingStatusUpdateSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid status update payload', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { id, status, cancellationReason } = validated.data;
    const db = auth.ctx.adminClient || auth.ctx.client;

    const { data: existing, error: fetchError } = await db
      .from('bookings')
      .select('id, customer_email, guest_email, host_email')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const isCustomer =
      String(existing.customer_email || existing.guest_email || '').toLowerCase() ===
      auth.ctx.email;
    const isHost = String(existing.host_email || '').toLowerCase() === auth.ctx.email;

    if (!auth.ctx.isAdmin) {
      if (!isCustomer && !isHost) {
        return NextResponse.json(
          { error: 'Forbidden: Not a participant in this booking.' },
          { status: 403 }
        );
      }
      if (isCustomer && !isHost && status !== 'Cancelled') {
        return NextResponse.json(
          { error: 'Forbidden: Customers can only cancel their own bookings.' },
          { status: 403 }
        );
      }
    }

    const patch: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (status === 'Cancelled') {
      patch.cancelled_by = auth.ctx.email;
      patch.cancelled_at = new Date().toISOString();
      if (cancellationReason) patch.cancellation_reason = cancellationReason;
    }

    const { data: updated, error: updateError } = await db
      .from('bookings')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message || 'Failed to update booking' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      booking: mapBookingRow(updated as Record<string, unknown>),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update booking';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();

  if (!id) {
    return NextResponse.json({ error: 'Missing booking ID' }, { status: 400 });
  }

  const db = auth.ctx.adminClient || auth.ctx.client;
  const { data: existing, error: fetchError } = await db
    .from('bookings')
    .select('id, customer_email, guest_email, host_email')
    .eq('id', id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  }

  const isParticipant =
    String(existing.customer_email || existing.guest_email || '').toLowerCase() ===
      auth.ctx.email || String(existing.host_email || '').toLowerCase() === auth.ctx.email;

  if (!isParticipant && !auth.ctx.isAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: You cannot cancel this booking.' },
      { status: 403 }
    );
  }

  const { error } = await db
    .from('bookings')
    .update({
      status: 'Cancelled',
      cancelled_by: auth.ctx.email,
      cancelled_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) {
    return NextResponse.json({ error: error.message || 'Failed to cancel booking' }, { status: 500 });
  }

  return NextResponse.json({ success: true, id, message: 'Booking cancelled' });
}
