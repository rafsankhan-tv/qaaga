import { NextRequest, NextResponse } from 'next/server';
import { requireAuthenticatedUser } from '@/lib/supabaseAuth.server';

export const dynamic = 'force-dynamic';

const ALLOWED_BUCKETS = new Set([
  'qaaga-listings',
  'qaaga-avatars',
  'qaaga-branding',
  'qaaga-verifications',
]);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export async function POST(req: NextRequest) {
  const auth = await requireAuthenticatedUser(req);
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawBucket = ((formData.get('bucket') as string) || 'qaaga-listings').trim();

    if (!ALLOWED_BUCKETS.has(rawBucket)) {
      return NextResponse.json(
        { error: 'Invalid target storage bucket.' },
        { status: 422 }
      );
    }

    if (rawBucket === 'qaaga-branding' && !auth.ctx.isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: Only administrators can upload site branding assets.' },
        { status: 403 }
      );
    }

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 422 });
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: 'Invalid file type. Only JPEG, PNG, WEBP, SVG, ICO, and GIF are allowed.' },
        { status: 422 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: 'File size exceeds the 10MB limit.' },
        { status: 422 }
      );
    }

    const storageClient = auth.ctx.adminClient || auth.ctx.client;
    const safeExt = (file.name.split('.').pop() || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
    const ownerFolder = auth.ctx.user.id;
    const filePath = `${ownerFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${safeExt}`;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const { data, error } = await storageClient.storage
      .from(rawBucket)
      .upload(filePath, buffer, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false,
      });

    if (error || !data) {
      return NextResponse.json(
        {
          error:
            error?.message ||
            `Supabase Storage upload to bucket "${rawBucket}" failed. Ensure the bucket and policies exist.`,
        },
        { status: 500 }
      );
    }

    let resolvedUrl = '';
    if (rawBucket === 'qaaga-verifications') {
      const { data: signedData } = await storageClient.storage
        .from(rawBucket)
        .createSignedUrl(data.path, 3600);
      resolvedUrl = signedData?.signedUrl || data.path;
    } else {
      const {
        data: { publicUrl },
      } = storageClient.storage.from(rawBucket).getPublicUrl(data.path);
      resolvedUrl = publicUrl;
    }

    return NextResponse.json({ url: resolvedUrl, path: data.path, bucket: rawBucket }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'File upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
