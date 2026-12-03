import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createServerAdminClient,
  createServerAnonClient,
  getServerSupabaseEnv,
} from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

const AvailabilityQuerySchema = z.object({
  propertyId: z.string().trim().min(1, 'Property ID is required').max(120),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid check-in date format'),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid check-out date format'),
});

export async function GET(req: NextRequest) {
  const env = getServerSupabaseEnv();
  if (!env.configured) {
    return NextResponse.json(
      { available: false, error: 'Supabase is not configured on the server.' },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(req.url);
  const parsed = AvailabilityQuerySchema.safeParse({
    propertyId: searchParams.get('propertyId') || '',
    checkIn: searchParams.get('checkIn') || '',
    checkOut: searchParams.get('checkOut') || '',
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        available: false,
        reason: parsed.error.issues[0]?.message || 'Invalid availability parameters.',
      },
      { status: 422 }
    );
  }

  const { propertyId, checkIn, checkOut } = parsed.data;
  if (checkOut <= checkIn) {
    return NextResponse.json(
      { available: false, reason: 'Check-out date must be after check-in date.' },
      { status: 422 }
    );
  }

  const adminClient = createServerAdminClient();
  const anonClient = createServerAnonClient();
  const readClient = adminClient || anonClient;

  if (!readClient) {
    return NextResponse.json(
      { available: false, error: 'Supabase client unavailable.' },
      { status: 503 }
    );
  }

  try {
    const { data: activeProperty, error: propError } = await readClient
      .from('public_property_feed')
      .select('id, status, max_guests')
      .eq('id', propertyId)
      .maybeSingle();

    if (propError) {
      return NextResponse.json(
        { available: false, error: propError.message },
        { status: 500 }
      );
    }

    if (!activeProperty || activeProperty.status !== 'active') {
      return NextResponse.json({
        available: false,
        reason: 'This property is not currently active for booking.',
      });
    }

    if (!adminClient) {
      // Without service-role credentials, bookings rows are protected by participant RLS.
      // Check public availability calendar if readable, and defer final conflict locking to create_booking_request RPC.
      const { data: blockedDates } = await readClient
        .from('property_availability')
        .select('date')
        .eq('property_id', propertyId)
        .eq('is_available', false)
        .gte('date', checkIn)
        .lt('date', checkOut)
        .limit(1);

      if (Array.isArray(blockedDates) && blockedDates.length > 0) {
        return NextResponse.json({
          available: false,
          reason: 'One or more selected dates are marked unavailable by the host.',
        });
      }

      return NextResponse.json({
        available: true,
        checkDeferred: true,
      });
    }

    const [{ data: conflicts, error: conflictErr }, { data: blockedDates, error: availErr }] =
      await Promise.all([
        adminClient
          .from('bookings')
          .select('id')
          .eq('property_id', propertyId)
          .in('status', ['Pending', 'Confirmed', 'Accepted'])
          .lt('check_in', checkOut)
          .gt('check_out', checkIn)
          .limit(1),
        adminClient
          .from('property_availability')
          .select('date')
          .eq('property_id', propertyId)
          .eq('is_available', false)
          .gte('date', checkIn)
          .lt('date', checkOut)
          .limit(1),
      ]);

    if (conflictErr) {
      return NextResponse.json(
        { available: false, error: conflictErr.message },
        { status: 500 }
      );
    }

    if (Array.isArray(conflicts) && conflicts.length > 0) {
      return NextResponse.json({
        available: false,
        reason: 'Selected dates are already reserved. Please choose different dates.',
      });
    }

    if (!availErr && Array.isArray(blockedDates) && blockedDates.length > 0) {
      return NextResponse.json({
        available: false,
        reason: 'One or more selected dates are marked unavailable by the host.',
      });
    }

    return NextResponse.json({
      available: true,
      maxGuests: Number(activeProperty.max_guests) || 2,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to verify property availability.';
    return NextResponse.json({ available: false, error: message }, { status: 500 });
  }
}
