import { NextRequest, NextResponse } from 'next/server';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

async function getContext(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return { response: auth.response, db: null, email: '' };
  const db = auth.ctx.adminClient;
  if (!db) {
    return {
      response: NextResponse.json({ error: 'Request service is not configured. Please contact support.' }, { status: 503 }),
      db: null,
      email: auth.ctx.email,
    };
  }
  return { response: null, db, email: auth.ctx.email };
}

export async function GET(req: NextRequest) {
  const ctx = await getContext(req);
  if (ctx.response || !ctx.db) return ctx.response;
  const mode = new URL(req.url).searchParams.get('mode') || 'mine';
  try {
    if (mode === 'providers') {
      const location = (new URL(req.url).searchParams.get('location') || '').trim();
      const serviceType = (new URL(req.url).searchParams.get('serviceType') || 'stay').trim();
      if (location.length < 2) return NextResponse.json({ providers: [] });
      let query = ctx.db.from('properties').select('host_email,host_name,title,area,city,category,status').eq('status', 'active').eq('category', serviceType);
      query = query.or(`area.ilike.%${location.replace(/[,%()]/g, ' ')}%,city.ilike.%${location.replace(/[,%()]/g, ' ')}%`);
      const { data, error } = await query.limit(250);
      if (error) throw error;
      const seen = new Set<string>();
      const providers = (data || []).filter((row: any) => {
        const email = String(row.host_email || '').trim().toLowerCase();
        if (!email || seen.has(email)) return false;
        seen.add(email);
        return true;
      }).map((row: any) => ({
        email: String(row.host_email).toLowerCase(),
        name: String(row.host_name || row.host_email),
        listings: (data || []).filter((x: any) => String(x.host_email || '').toLowerCase() === String(row.host_email).toLowerCase()).map((x: any) => x.title).filter(Boolean).slice(0, 3),
        area: row.area || row.city || location,
      }));
      return NextResponse.json({ providers }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (mode === 'inbox') {
      const { data: recipients, error: recipientError } = await ctx.db.from('request_recipients').select('request_id,status').ilike('provider_email', ctx.email);
      if (recipientError) throw recipientError;
      const ids = (recipients || []).map((r: any) => r.request_id);
      if (!ids.length) return NextResponse.json({ requests: [] });
      const [{ data: requests, error }, { data: offers, error: offersError }] = await Promise.all([
        ctx.db.from('customer_requests').select('*').in('id', ids).order('created_at', { ascending: false }),
        ctx.db.from('request_offers').select('*').in('request_id', ids).ilike('provider_email', ctx.email),
      ]);
      if (error) throw error;
      if (offersError) throw offersError;
      return NextResponse.json({ requests: (requests || []).map((r: any) => ({ ...r, recipient_status: recipients?.find((x: any) => x.request_id === r.id)?.status, my_offer: offers?.find((o: any) => o.request_id === r.id) || null })) });
    }

    const { data: requests, error } = await ctx.db.from('customer_requests').select('*').ilike('customer_email', ctx.email).order('created_at', { ascending: false });
    if (error) throw error;
    const ids = (requests || []).map((r: any) => r.id);
    if (!ids.length) return NextResponse.json({ requests: [] });
    const [{ data: recipients, error: recipientError }, { data: offers, error: offersError }] = await Promise.all([
      ctx.db.from('request_recipients').select('*').in('request_id', ids),
      ctx.db.from('request_offers').select('*').in('request_id', ids).order('created_at', { ascending: true }),
    ]);
    if (recipientError) throw recipientError;
    if (offersError) throw offersError;
    return NextResponse.json({ requests: (requests || []).map((r: any) => ({
      ...r,
      recipient_count: (recipients || []).filter((x: any) => x.request_id === r.id).length,
      offers: (offers || []).filter((x: any) => x.request_id === r.id),
    })) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to load requests.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const ctx = await getContext(req);
  if (ctx.response || !ctx.db) return ctx.response;
  try {
    const body = await req.json();
    if (body.action === 'offer') {
      const requestId = String(body.requestId || '');
      const amount = Number(body.amount);
      const note = String(body.note || '').trim().slice(0, 1500);
      if (!requestId || !Number.isFinite(amount) || amount < 0) return NextResponse.json({ error: 'Enter a valid offer amount.' }, { status: 400 });
      const { data: recipient } = await ctx.db.from('request_recipients').select('id').eq('request_id', requestId).ilike('provider_email', ctx.email).maybeSingle();
      if (!recipient) return NextResponse.json({ error: 'This request was not sent to your account.' }, { status: 403 });
      const { data, error } = await ctx.db.from('request_offers').upsert({ request_id: requestId, provider_email: ctx.email, customer_email: (await ctx.db.from('customer_requests').select('customer_email').eq('id', requestId).single()).data?.customer_email, amount, currency: String(body.currency || 'BDT'), note, status: 'pending' }, { onConflict: 'request_id,provider_email' }).select().single();
      if (error) throw error;
      await ctx.db.from('request_recipients').update({ status: 'offered' }).eq('id', recipient.id);
      const { data: parentRequest } = await ctx.db.from('customer_requests').select('customer_email,title').eq('id', requestId).single();
      await ctx.db.from('customer_requests').update({ status: 'offers_received', updated_at: new Date().toISOString() }).eq('id', requestId).eq('status', 'open');
      if (parentRequest?.customer_email) {
        await ctx.db.from('notifications').insert({ recipient_email: parentRequest.customer_email, title: 'New provider offer received', message: `${ctx.email} sent a price offer for “${parentRequest.title}”.`, type: 'request', link: '/requests' });
      }
      return NextResponse.json({ offer: data });
    }

    const serviceType = String(body.serviceType || 'stay');
    const title = String(body.title || '').trim().slice(0, 140);
    const location = String(body.location || '').trim().slice(0, 160);
    const recipients = Array.isArray(body.recipients) ? [...new Set(body.recipients.map((x: unknown) => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 100) : [];
    if (!title || location.length < 2 || !recipients.length) return NextResponse.json({ error: 'Add a request title, location, and at least one provider.' }, { status: 400 });
    if (!['stay', 'services', 'experiences'].includes(serviceType)) return NextResponse.json({ error: 'Unsupported service category.' }, { status: 400 });
    if (recipients.includes(ctx.email)) return NextResponse.json({ error: 'You cannot send a request to your own account.' }, { status: 400 });
    const locationFilter = location.replace(/[,%()]/g, ' ');
    const { data: eligibleRows, error: eligibleError } = await ctx.db
      .from('properties')
      .select('host_email')
      .eq('status', 'active')
      .eq('category', serviceType)
      .or(`area.ilike.%${locationFilter}%,city.ilike.%${locationFilter}%`)
      .limit(500);
    if (eligibleError) throw eligibleError;
    const eligibleEmails = new Set((eligibleRows || []).map((row: any) => String(row.host_email || '').trim().toLowerCase()).filter(Boolean));
    if (recipients.some((email: string) => !eligibleEmails.has(email))) {
      return NextResponse.json({ error: 'One or more selected providers are no longer eligible for this location or service.' }, { status: 409 });
    }
    const minBudget = body.budgetMin === '' || body.budgetMin == null ? null : Number(body.budgetMin);
    const maxBudget = body.budgetMax === '' || body.budgetMax == null ? null : Number(body.budgetMax);
    if ((minBudget !== null && (!Number.isFinite(minBudget) || minBudget < 0)) || (maxBudget !== null && (!Number.isFinite(maxBudget) || maxBudget < 0)) || (minBudget !== null && maxBudget !== null && minBudget > maxBudget)) {
      return NextResponse.json({ error: 'Enter a valid budget range.' }, { status: 400 });
    }
    const { data: request, error } = await ctx.db.from('customer_requests').insert({
      customer_email: ctx.email,
      customer_name: String(body.customerName || '').trim().slice(0, 100),
      service_type: serviceType,
      title,
      location,
      details: body.details && typeof body.details === 'object' ? body.details : {},
      provider_emails: recipients,
      budget_min: minBudget,
      budget_max: maxBudget,
      currency: String(body.currency || 'BDT'),
    }).select().single();
    if (error) throw error;
    const { error: recipientError } = await ctx.db.from('request_recipients').insert(recipients.map((provider_email: string) => ({ request_id: request.id, provider_email, customer_email: ctx.email, status: 'sent' })));
    if (recipientError) {
      await ctx.db.from('customer_requests').delete().eq('id', request.id).ilike('customer_email', ctx.email);
      throw recipientError;
    }
    await ctx.db.from('notifications').insert(recipients.map((recipient_email: string) => ({
      recipient_email,
      title: 'New customer request',
      message: `${request.customer_name || ctx.email} needs ${request.title} in ${request.location}.`,
      type: 'request',
      link: '/requests',
    })));
    return NextResponse.json({ request, recipientCount: recipients.length }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to send request.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const ctx = await getContext(req);
  if (ctx.response || !ctx.db) return ctx.response;
  try {
    const body = await req.json();
    const requestId = String(body.requestId || '');
    const offerId = String(body.offerId || '');
    const { data: request, error: requestError } = await ctx.db.from('customer_requests').select('id,status').eq('id', requestId).ilike('customer_email', ctx.email).maybeSingle();
    if (requestError) throw requestError;
    if (!request) return NextResponse.json({ error: 'Request not found.' }, { status: 404 });
    if (request.status === 'confirmed') return NextResponse.json({ error: 'An offer has already been confirmed.' }, { status: 409 });
    const { data: offer, error: offerError } = await ctx.db.from('request_offers').select('id,provider_email').eq('id', offerId).eq('request_id', requestId).maybeSingle();
    if (offerError) throw offerError;
    if (!offer) return NextResponse.json({ error: 'Offer not found.' }, { status: 404 });
    const { data: updated, error } = await ctx.db.from('customer_requests').update({ status: 'confirmed', selected_provider_email: offer.provider_email, selected_offer_id: offer.id, updated_at: new Date().toISOString() }).eq('id', requestId).neq('status', 'confirmed').select().maybeSingle();
    if (error) throw error;
    if (!updated) return NextResponse.json({ error: 'This request has already been confirmed.' }, { status: 409 });
    await Promise.all([
      ctx.db.from('request_offers').update({ status: 'selected' }).eq('id', offer.id),
      ctx.db.from('request_offers').update({ status: 'not_selected' }).eq('request_id', requestId).neq('id', offer.id),
      ctx.db.from('request_recipients').update({ status: 'selected' }).eq('request_id', requestId).ilike('provider_email', offer.provider_email),
      ctx.db.from('request_recipients').update({ status: 'not_selected' }).eq('request_id', requestId).not('provider_email', 'ilike', offer.provider_email),
    ]);
    return NextResponse.json({ request: updated });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to confirm offer.' }, { status: 500 });
  }
}
