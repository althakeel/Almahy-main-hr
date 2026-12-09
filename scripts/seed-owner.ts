/**
 * Promote a user to Owner by email.
 * Usage: OWNER_EMAIL=you@company.com npm run seed:owner
 */
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const ROOT = path.resolve(import.meta.dirname, '..');
const SA_PATH = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(ROOT, 'serviceAccount.json');
const email = process.env.OWNER_EMAIL || 'office9.almahy@gmail.com';

async function main() {
  if (!email) {
    console.error('Set OWNER_EMAIL=someone@example.com');
    process.exit(1);
  }
  if (!fs.existsSync(SA_PATH)) {
    console.error(`Missing ${SA_PATH}`);
    process.exit(1);
  }
  if (!getApps().length) {
    initializeApp({ credential: cert(JSON.parse(fs.readFileSync(SA_PATH, 'utf8'))) });
  }
  const user = await getAuth().getUserByEmail(email);
  await getFirestore()
    .collection('users')
    .doc(user.uid)
    .set(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email,
        role: 'owner',
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  console.log(`Owner role set for ${email} (${user.uid})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
