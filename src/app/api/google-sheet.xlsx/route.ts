const SHEET_ID = '1nZ90eHbxaOPVUWI1S1giuUFHICLgo2SG';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) {
      return new Response(`Upstream sheet export failed: ${r.status}`, { status: r.status });
    }
    const buf = Buffer.from(await r.arrayBuffer());
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : 'proxy error', { status: 500 });
  }
}
