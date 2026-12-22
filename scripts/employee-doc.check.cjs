/** Run with node scripts/employee-doc.check.cjs. No Firebase or ImageKit connections. */
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');

let role = 'employee';
let storageStatus = 200;
let initialized = true;
const mocks = {
  'next/server': { NextResponse: Response },
  '../../../lib/adminAuth': {
    getAdminAuth: async () => initialized && ({
      async verifyIdToken(token) {
        if (token !== 'valid') throw Error('invalid');
        return { uid: 'fixture' };
      },
    }),
  },
  '../../../lib/admins': { isSuperAdminEmail: () => false },
  'firebase-admin/firestore': {
    getFirestore: () => ({
      collection() { return this; },
      doc() { return this; },
      async get() { return { data: () => ({ role }) }; },
    }),
  },
};
const route = {};
const source = fs.readFileSync('src/app/api/employee-doc/route.ts', 'utf8');
const url = 'https://example.invalid/test.pdf';
vm.runInNewContext(ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }), {
  exports: route, require: name => mocks[name], Buffer, URL, File, Blob, FormData,
  process: { env: { IMAGEKIT_PRIVATE_KEY: 'fixture' } },
  fetch: async (_, options) => {
    if (options.method === 'POST') {
      assert.equal(options.body.get('folder'), '/employees/TEST');
      return Response.json({ url });
    }
    return Response.json([{ name: 'passport-test.pdf', url }], { status: storageStatus });
  },
});

async function check() {
  const endpoint = 'https://example.invalid/api/employee-doc?empCode=TEST';
  const headers = { Authorization: 'Bearer valid' };
  const request = new Request(endpoint, { headers });
  for (const handler of [route.GET, route.POST]) {
    assert.equal((await handler(new Request(endpoint))).status, 401);
    assert.equal((await handler(new Request(endpoint, { headers: { Authorization: 'Bearer invalid' } }))).status, 401);
    assert.equal((await handler(request)).status, 403);
    initialized = false;
    assert.equal((await handler(request)).status, 503);
    initialized = true;
  }
  for (role of ['hr', 'owner']) {
    const body = new FormData();
    body.set('file', new File(['test'], 'test.pdf', { type: 'application/pdf' }));
    body.set('empCode', 'TEST');
    body.set('label', 'Passport');
    const uploaded = await route.POST(new Request(endpoint, { method: 'POST', headers, body }));
    assert.equal((await uploaded.json()).url, url);
    assert.equal((await (await route.GET(request)).json()).files.f_pass, url);
  }
  storageStatus = 403;
  assert.equal((await route.GET(request)).status, 502);
  console.log('Employee document route checks passed');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
