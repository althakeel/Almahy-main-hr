/**
 * Download the live Google Sheet into public/data for the app to import
 * (no Google Sheets API / OAuth needed — uses the sharing export URL).
 */
import fs from 'node:fs';
import path from 'node:path';

const SHEET_ID = '1nZ90eHbxaOPVUWI1S1giuUFHICLgo2SG';
const OUT = path.resolve('public/data/staff-register.xlsx');
const OUT2 = path.resolve('data/staff-register.xlsx');

async function main() {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.mkdirSync(path.dirname(OUT2), { recursive: true });
  fs.writeFileSync(OUT, buf);
  fs.writeFileSync(OUT2, buf);
  console.log(`Saved ${buf.length} bytes → ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
