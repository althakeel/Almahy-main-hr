import { NextResponse } from 'next/server';
import { loginWithStaffPassword, loginWithStaffPin } from '../../../lib/staffLogin';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { code?: string; password?: string; pin?: string };
    const code = (body.code || '').trim();
    if (!code) return NextResponse.json({ ok: false, error: 'Enter the staff ID' }, { status: 400 });
    if (body.pin) {
      const result = await loginWithStaffPin(code, body.pin.trim());
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    const result = await loginWithStaffPassword(code, (body.password || '').trim());
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not sign in' },
      { status: 500 },
    );
  }
}
