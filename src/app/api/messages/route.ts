import { NextRequest, NextResponse } from 'next/server';
import { MessageSchema } from '@/lib/validations';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  const db = auth.ctx.adminClient || auth.ctx.client;

  try {
    let query = db
      .from('threads')
      .select('*, messages(*)')
      .order('updated_at', { ascending: false });

    if (!auth.ctx.isAdmin) {
      query = query.or(
        `guest_email.eq.${auth.ctx.email},host_email.eq.${auth.ctx.email}`
      );
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { threads: [], status: 'error', error: error.message },
        { status: 500 }
      );
    }

    const threads = Array.isArray(data)
      ? data.map((t: Record<string, unknown>) => ({
          id: String(t.id),
          propertyId: String(t.property_id || ''),
          guestEmail: typeof t.guest_email === 'string' ? t.guest_email : undefined,
          customerEmail: typeof t.guest_email === 'string' ? t.guest_email : undefined,
          hostEmail: typeof t.host_email === 'string' ? t.host_email : undefined,
          hostName: String(t.host_name || 'Host'),
          listingTitle: String(t.listing_title || 'Listing'),
          listingImage: String(t.listing_image || '/assets/kl-ui/kl-1.jpg'),
          unread: auth.ctx.isAdmin
            ? Boolean(t.unread)
            : String(t.host_email || '').toLowerCase() === auth.ctx.email
              ? Boolean(t.host_unread ?? t.unread)
              : Boolean(t.guest_unread),
          lastMessage: String(t.last_message || ''),
          updatedAt: typeof t.updated_at === 'string' ? t.updated_at : undefined,
          messages: Array.isArray(t.messages)
            ? [...t.messages]
                .sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
                  new Date(String(a.created_at || 0)).getTime() - new Date(String(b.created_at || 0)).getTime()
                )
                .map((m: Record<string, unknown>) => ({
                  id: String(m.id),
                  sender: m.sender,
                  senderEmail: typeof m.sender_email === 'string' ? m.sender_email : undefined,
                  text: String(m.text || ''),
                  time: typeof m.created_at === 'string' ? m.created_at : String(m.time || ''),
                  createdAt: typeof m.created_at === 'string' ? m.created_at : undefined,
                }))
            : [],
        }))
      : [];

    return NextResponse.json({ threads, status: threads.length > 0 ? 'ok' : 'empty' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load messages';
    return NextResponse.json({ threads: [], status: 'error', error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const threadId = typeof body?.threadId === 'string' ? body.threadId.trim() : '';
    if (!threadId) return NextResponse.json({ error: 'A conversation is required.' }, { status: 422 });

    const { data: thread, error: readError } = await auth.ctx.client
      .from('threads')
      .select('id, host_email, guest_email')
      .eq('id', threadId)
      .maybeSingle();
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
    if (!thread) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

    const actor = auth.ctx.email.toLowerCase();
    const isHost = String(thread.host_email || '').toLowerCase() === actor;
    const isGuest = String(thread.guest_email || '').toLowerCase() === actor;
    if (!isHost && !isGuest && !auth.ctx.isAdmin) {
      return NextResponse.json({ error: 'You are not a participant in this conversation.' }, { status: 403 });
    }

    const readState = auth.ctx.isAdmin
      ? { host_unread: false, guest_unread: false, unread: false }
      : isHost
        ? { host_unread: false, unread: false }
        : { guest_unread: false };
    const { error: updateError } = await auth.ctx.client
      .from('threads')
      .update(readState)
      .eq('id', threadId);
    if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

    return NextResponse.json({ success: true, threadId, unread: false });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to mark conversation as read';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);

    // Start or reuse a conversation through the authenticated database RPC.
    // It resolves the real host email from the property row and prevents self-messaging.
    if (body?.action === 'create-thread') {
      const propertyId = typeof body.propertyId === 'string' ? body.propertyId.trim() : '';
      if (!propertyId || propertyId.length > 160) {
        return NextResponse.json({ error: 'A valid listing is required to message the host.' }, { status: 422 });
      }

      const { data, error } = await auth.ctx.client.rpc('create_property_thread', {
        p_property_id: propertyId,
      });
      if (error) {
        return NextResponse.json({ error: error.message || 'Unable to start this conversation.' }, { status: 400 });
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.id) {
        return NextResponse.json({ error: 'Unable to create or find this conversation.' }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        thread: {
          id: String(row.id),
          propertyId,
          hostName: String(row.host_name || 'Host'),
          listingTitle: String(row.listing_title || 'Listing'),
          listingImage: String(row.listing_image || '/assets/kl-ui/kl-1.jpg'),
          unread: Boolean(row.unread),
          guestEmail: auth.ctx.email,
          messages: [],
        },
      }, { status: 201 });
    }

    const validated = MessageSchema.safeParse(body);
    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid message payload', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { threadId, text, time } = validated.data;
    // Use the authenticated user client so RLS validates the sender against
    // the actual host_email / guest_email participant fields.
    const db = auth.ctx.client;
    const { data: existingThread, error: threadReadErr } = await db
      .from('threads')
      .select('id, property_id, guest_email, host_email')
      .eq('id', threadId)
      .maybeSingle();

    if (threadReadErr) {
      return NextResponse.json({ error: threadReadErr.message }, { status: 500 });
    }
    if (!existingThread) {
      return NextResponse.json({ error: 'Conversation not found. Open the listing and start a new message.' }, { status: 404 });
    }

    const actorEmail = auth.ctx.email.toLowerCase();
    const isGuest = String(existingThread.guest_email || '').toLowerCase() === actorEmail;
    const isHost = String(existingThread.host_email || '').toLowerCase() === actorEmail;
    if (!isGuest && !isHost && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: You cannot post to this conversation.' },
        { status: 403 }
      );
    }

    const sender = auth.ctx.isAdmin ? 'admin' : isHost ? 'host' : 'guest';
    const { data: msgRow, error: msgErr } = await db
      .from('messages')
      .insert({
        thread_id: threadId,
        sender,
        sender_email: actorEmail,
        text,
        time,
      })
      .select('*')
      .single();

    if (msgErr || !msgRow) {
      return NextResponse.json(
        { error: msgErr?.message || 'Failed to persist message' },
        { status: 500 }
      );
    }

    const now = new Date().toISOString();
    const { error: threadUpdateErr } = await db
      .from('threads')
      .update({
        last_message: text,
        unread: sender === 'guest',
        host_unread: sender === 'guest',
        guest_unread: sender === 'host',
        updated_at: now,
      })
      .eq('id', threadId);

    if (threadUpdateErr) {
      return NextResponse.json({ error: threadUpdateErr.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        success: true,
        message: {
          id: String(msgRow.id),
          sender: msgRow.sender,
          text: msgRow.text,
          time: msgRow.time,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to send message';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
