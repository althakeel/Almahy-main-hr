import { crc32 } from 'node:zlib';

type ZipEntry = {
  name: string;
  localStart: number;
  localEnd: number;
  central: Buffer;
};

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('Not a zip file');
}

function readEntries(buf: Buffer): { entries: ZipEntry[]; eocd: number } {
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let cursor = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Bad zip directory');
    const flags = buf.readUInt16LE(cursor + 8);
    const comp = buf.readUInt32LE(cursor + 20);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    const local = buf.readUInt32LE(cursor + 42);
    const localNameLen = buf.readUInt16LE(local + 26);
    const localExtraLen = buf.readUInt16LE(local + 28);
    if (flags & 0x8) throw new Error(`Cannot rewrite ${name}`);
    const localEnd = local + 30 + localNameLen + localExtraLen + comp;
    const centralEnd = cursor + 46 + nameLen + extraLen + commentLen;
    entries.push({ name, localStart: local, localEnd, central: Buffer.from(buf.subarray(cursor, centralEnd)) });
    cursor = centralEnd;
  }
  return { entries, eocd };
}

function localHeader(name: string, data: Buffer): Buffer {
  const nameBuf = Buffer.from(name);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt32LE(crc32(data), 14);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  return Buffer.concat([header, nameBuf, data]);
}

function centralHeader(name: string, data: Buffer, offset: number): Buffer {
  const nameBuf = Buffer.from(name);
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt32LE(crc32(data), 16);
  header.writeUInt32LE(data.length, 20);
  header.writeUInt32LE(data.length, 24);
  header.writeUInt16LE(nameBuf.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, nameBuf]);
}

/** Return a new zip with one file replaced. Other files stay compressed as they were. */
export function replaceZipText(zip: Buffer, entryName: string, text: string): Buffer {
  const want = entryName.replace(/\\/g, '/');
  const { entries } = readEntries(zip);
  const data = Buffer.from(text);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  let replaced = false;
  for (const entry of entries) {
    const base = entry.name.split('/').pop() || entry.name;
    if (base === want || entry.name === want) {
      const local = localHeader(want, data);
      locals.push(local);
      centrals.push(centralHeader(want, data, offset));
      offset += local.length;
      replaced = true;
      continue;
    }
    const local = zip.subarray(entry.localStart, entry.localEnd);
    locals.push(local);
    const central = Buffer.from(entry.central);
    central.writeUInt32LE(offset, 42);
    centrals.push(central);
    offset += local.length;
  }
  if (!replaced) {
    const local = localHeader(want, data);
    locals.push(local);
    centrals.push(centralHeader(want, data, offset));
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centrals.length, 8);
  eocd.writeUInt16LE(centrals.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
