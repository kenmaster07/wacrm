import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';

const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document']);

function cleanString(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const url = new URL(request.url);
    const mediaType = cleanString(url.searchParams.get('type'), 20);
    const q = cleanString(url.searchParams.get('q'), 80);

    let query = supabase
      .from('media_assets')
      .select(
        'id, bucket, storage_path, public_url, media_type, filename, mime_type, size_bytes, created_at',
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(48);

    if (MEDIA_TYPES.has(mediaType)) {
      query = query.eq('media_type', mediaType);
    }
    if (q) {
      query = query.ilike('filename', `%${q}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[media-assets GET] error:', error);
      return NextResponse.json(
        { error: 'Failed to load media library' },
        { status: 500 },
      );
    }

    return NextResponse.json({ assets: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const body = await request.json().catch(() => null);

    const bucket = cleanString(body?.bucket, 80);
    const storagePath = cleanString(body?.storage_path, 700);
    const publicUrl = cleanString(body?.public_url, 1200);
    const mediaType = cleanString(body?.media_type, 20);
    const filename = cleanString(body?.filename, 240);
    const mimeType = cleanString(body?.mime_type, 160) || null;
    const source = cleanString(body?.source, 80) || 'flow_builder';
    const sizeBytes =
      typeof body?.size_bytes === 'number' && Number.isFinite(body.size_bytes)
        ? Math.max(0, Math.round(body.size_bytes))
        : null;

    if (!bucket || !publicUrl || !filename || !MEDIA_TYPES.has(mediaType)) {
      return NextResponse.json(
        { error: 'bucket, public_url, filename and valid media_type are required' },
        { status: 400 },
      );
    }

    const row = {
      account_id: accountId,
      created_by: userId,
      bucket,
      storage_path: storagePath || null,
      public_url: publicUrl,
      media_type: mediaType,
      filename,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      source,
    };

    if (storagePath.length > 0) {
      const { data: existing, error: existingError } = await supabase
        .from('media_assets')
        .select(
          'id, bucket, storage_path, public_url, media_type, filename, mime_type, size_bytes, created_at',
        )
        .eq('account_id', accountId)
        .eq('bucket', bucket)
        .eq('storage_path', storagePath)
        .maybeSingle();
      if (existingError) {
        console.error('[media-assets POST] lookup error:', existingError);
        return NextResponse.json(
          { error: 'Failed to save media asset' },
          { status: 500 },
        );
      }
      if (existing) return NextResponse.json({ asset: existing });
    }

    const { data, error } = await supabase
      .from('media_assets')
      .insert(row)
      .select(
        'id, bucket, storage_path, public_url, media_type, filename, mime_type, size_bytes, created_at',
      )
      .single();
    if (error || !data) {
      console.error('[media-assets POST] error:', error);
      return NextResponse.json(
        { error: 'Failed to save media asset' },
        { status: 500 },
      );
    }

    return NextResponse.json({ asset: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
