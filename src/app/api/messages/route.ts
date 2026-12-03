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
        `customer_email.eq.${auth.ctx.email},host_email.eq.${auth.ctx.email}`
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
          customerEmail: typeof t.customer_email === 'string' ? t.customer_email : undefined,
          hostEmail: typeof t.host_email === 'string' ? t.host_email : undefined,
          hostName: String(t.host_name || 'Host'),
          listingTitle: String(t.listing_title || 'Listing'),
          listingImage: String(t.listing_image || '/assets/kl-ui/kl-1.jpg'),
          unread: Boolean(t.unread),
          messages: Array.isArray(t.messages)
            ? t.messages.map((m: Record<string, unknown>) => ({
                id: String(m.id),
                sender: m.sender,
                text: String(m.text || ''),
                time: String(m.time || ''),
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

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const validated = MessageSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: 'Invalid message payload', details: validated.error.format() },
        { status: 422 }
      );
    }

    const { threadId, sender, text, time, hostName, hostEmail, listingTitle, listingImage } =
      validated.data;
    const db = auth.ctx.adminClient || auth.ctx.client;

    const { data: existingThread, error: threadReadErr } = await db
      .from('threads')
      .select('id, customer_email, host_email')
      .eq('id', threadId)
      .maybeSingle();

    if (threadReadErr) {
      return NextResponse.json({ error: threadReadErr.message }, { status: 500 });
    }

    if (existingThread) {
      const isParticipant =
        String(existingThread.customer_email || '').toLowerCase() === auth.ctx.email ||
        String(existingThread.host_email || '').toLowerCase() === auth.ctx.email;
      if (!isParticipant && !auth.ctx.isAdmin) {
        return NextResponse.json(
          { error: 'Forbidden: You cannot post to this conversation.' },
          { status: 403 }
        );
      }
    } else {
      const { error: createThreadErr } = await db.from('threads').insert({
        id: threadId,
        customer_email: auth.ctx.email,
        host_email: hostEmail ? hostEmail.toLowerCase() : null,
        host_name: hostName || 'Host',
        listing_title: listingTitle || 'Property Inquiry',
        listing_image: listingImage || '/assets/kl-ui/kl-1.jpg',
        unread: true,
        last_message: text,
        updated_at: new Date().toISOString(),
      });

      if (createThreadErr) {
        return NextResponse.json({ error: createThreadErr.message }, { status: 500 });
      }
    }

    const { data: msgRow, error: msgErr } = await db
      .from('messages')
      .insert({
        thread_id: threadId,
        sender: auth.ctx.isAdmin ? sender : sender === 'admin' ? 'guest' : sender,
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

    const { error: threadUpdateErr } = await db
      .from('threads')
      .update({
        last_message: text,
        updated_at: new Date().toISOString(),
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
