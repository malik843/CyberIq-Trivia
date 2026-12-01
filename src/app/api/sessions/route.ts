import { sanitizeSessionRecord } from '@/lib/sessions';
import { getRemoteStoreStatus, saveRemoteSession } from '@/lib/session-store';

export async function GET(request: Request) {
  // Touch request headers so Next.js 16 Cache Components treats this handler as dynamic runtime data.
  void request.headers.get('accept');
  try {
    const status = await getRemoteStoreStatus();
    return Response.json(
      { ok: true, ...status },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return Response.json(
      { ok: false, configured: false, backend: 'unconfigured', count: 0, error: 'Unable to reach remote store.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body.' }, { status: 400 });
  }

  const record = sanitizeSessionRecord(payload);
  if (!record) {
    return Response.json({ ok: false, error: 'Invalid session record.' }, { status: 400 });
  }

  try {
    const result = await saveRemoteSession(record);
    if (!result.configured) {
      return Response.json(
        { ok: false, configured: false, error: 'Remote database is not configured.' },
        { status: 503 },
      );
    }

    return Response.json(
      {
        ok: true,
        id: record.id,
        duplicate: !result.created,
        backend: result.backend,
      },
      { status: 200 },
    );
  } catch {
    return Response.json(
      { ok: false, error: 'Failed to persist session.' },
      { status: 503 },
    );
  }
}
