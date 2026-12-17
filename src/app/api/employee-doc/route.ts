import { NextResponse } from 'next/server';
import { getAdminAuth } from '../../../lib/adminAuth';
import { isSuperAdminEmail } from '../../../lib/admins';

export const runtime = 'nodejs';

const MAX_BYTES = 8 * 1024 * 1024;

function fileType(name: string, type: string): { contentType: string; ext: string } | null {
  const lower = name.toLowerCase();
  if (type === 'application/pdf' || lower.endsWith('.pdf')) return { contentType: 'application/pdf', ext: 'pdf' };
  if (type === 'image/png' || lower.endsWith('.png')) return { contentType: 'image/png', ext: 'png' };
  if (type === 'image/jpeg' || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { contentType: 'image/jpeg', ext: 'jpg' };
  if (type === 'image/webp' || lower.endsWith('.webp')) return { contentType: 'image/webp', ext: 'webp' };
  if (type.startsWith('image/')) {
    const ext = type.slice('image/'.length).replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'img';
    return { contentType: type, ext };
  }
  return null;
}

const FILE_PREFIX: Record<string, string> = {
  passport: 'f_pass',
  visa: 'f_visa',
  'emirates-id': 'f_eid',
  labour: 'f_lab',
  contract: 'f_con',
};

async function callerIsHr(req: Request) {
  const header = req.headers.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  const auth = await getAdminAuth();
  if (!auth || !idToken) return null;
  const caller = await auth.verifyIdToken(idToken);
  const { getFirestore } = await import('firebase-admin/firestore');
  const profile = await getFirestore().collection('users').doc(caller.uid).get();
  const role = String(profile.data()?.role || '');
  if (role !== 'hr' && role !== 'owner' && !isSuperAdminEmail(caller.email)) return null;
  return caller;
}

export async function GET(req: Request) {
  try {
    const caller = await callerIsHr(req);
    if (!caller) return NextResponse.json({ ok: false, error: 'Only HR can load employee documents.' }, { status: 401 });
    const empCode = new URL(req.url).searchParams.get('empCode')?.trim().replace(/[^\w.-]+/g, '_') || '';
    const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
    if (!empCode || !privateKey) return NextResponse.json({ ok: true, files: {} });
    const listed = await fetch(
      `https://api.imagekit.io/v1/files?path=${encodeURIComponent(`/employees/${empCode}`)}&limit=100&sort=DESC_CREATED`,
      { headers: { Authorization: `Basic ${Buffer.from(`${privateKey}:`).toString('base64')}` } },
    );
    const rows = (await listed.json().catch(() => [])) as { name?: string; url?: string; createdAt?: string }[];
    const files: Record<string, string> = {};
    if (!Array.isArray(rows)) return NextResponse.json({ ok: true, files });
    const sorted = [...rows].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    for (const row of sorted) {
      const name = (row.name || '').toLowerCase();
      const url = row.url || '';
      if (!url.startsWith('https://')) continue;
      const prefix = Object.keys(FILE_PREFIX).find((key) => name.startsWith(key));
      if (!prefix || files[FILE_PREFIX[prefix]]) continue;
      files[FILE_PREFIX[prefix]] = url;
    }
    return NextResponse.json({ ok: true, files });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not load documents' },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const header = req.headers.get('authorization') || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    const auth = await getAdminAuth();
    if (!auth || !idToken) {
      return NextResponse.json({ ok: false, error: 'Sign in again, then upload the document.' }, { status: 401 });
    }
    const caller = await auth.verifyIdToken(idToken);
    const { getFirestore } = await import('firebase-admin/firestore');
    const profile = await getFirestore().collection('users').doc(caller.uid).get();
    const role = String(profile.data()?.role || '');
    if (role !== 'hr' && role !== 'owner' && !isSuperAdminEmail(caller.email)) {
      return NextResponse.json({ ok: false, error: 'Only HR can upload employee documents.' }, { status: 403 });
    }

    const incoming = await req.formData();
    const uploadedFile = incoming.get('file');
    if (!(uploadedFile instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Choose a photo or a PDF first.' }, { status: 400 });
    }
    const empCode = String(incoming.get('empCode') || '').trim().replace(/[^\w.-]+/g, '_');
    const kind = fileType(uploadedFile.name, uploadedFile.type || '');
    if (!empCode) {
      return NextResponse.json({ ok: false, error: 'Enter the employee code before uploading a document.' }, { status: 400 });
    }
    if (!kind) {
      return NextResponse.json({ ok: false, error: 'Choose a photo (PNG or JPG) or a PDF.' }, { status: 400 });
    }
    const bytes = Buffer.from(await uploadedFile.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: 'The file must be a photo or PDF under 8 MB.' }, { status: 400 });
    }

    const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
    if (!privateKey) {
      return NextResponse.json({ ok: false, error: 'ImageKit is not configured on the server.' }, { status: 500 });
    }

    const slug = String(incoming.get('label') || 'document').toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'document';
    const fileName = `${slug}-${Date.now()}.${kind.ext}`;
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(bytes)], { type: kind.contentType }), fileName);
    form.append('fileName', fileName);
    form.append('folder', `/employees/${empCode}`);
    form.append('useUniqueFileName', 'true');

    const uploaded = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${privateKey}:`).toString('base64')}` },
      body: form,
    });
    const data = (await uploaded.json().catch(() => ({}))) as { url?: string; message?: string };
    if (!uploaded.ok || !data.url?.startsWith('https://')) {
      return NextResponse.json(
        { ok: false, error: data.message || 'ImageKit did not accept the file.' },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, url: data.url });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not upload the document' },
      { status: 500 },
    );
  }
}
