import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { db, storage } from './firebase';
import { nowISO } from './dates';

const MAX_BYTES = 3 * 1024 * 1024; // 3 MB
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export async function uploadStaffPhoto(input: {
  uid: string;
  empCode?: string;
  file: File;
}): Promise<string> {
  const { uid, empCode, file } = input;
  if (!ALLOWED.has(file.type)) {
    throw new Error('Use a JPG, PNG, WEBP, or GIF image.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('Image must be under 3 MB.');
  }

  const ext =
    file.type === 'image/png'
      ? 'png'
      : file.type === 'image/webp'
        ? 'webp'
        : file.type === 'image/gif'
          ? 'gif'
          : 'jpg';

  const path = `staff-photos/${uid}/profile.${ext}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, {
    contentType: file.type,
    cacheControl: 'public,max-age=3600',
  });
  const photoURL = await getDownloadURL(storageRef);
  const at = nowISO();

  await setDoc(
    doc(db, 'portal', uid),
    { sum: { photoURL }, seenAt: at },
    { merge: true },
  );

  if (empCode) {
    try {
      await updateDoc(doc(db, 'employees', empCode), {
        photoURL,
        updatedAt: at,
        updatedBy: uid,
      });
    } catch (e) {
      console.warn('employee photo sync', e);
    }
  }

  return photoURL;
}

const PDF_MAX = 8 * 1024 * 1024;

export async function uploadTerminationPdf(input: {
  uid: string;
  ref: string;
  file: File;
}): Promise<string> {
  const { uid, file } = input;
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) throw new Error('Upload a PDF file.');
  if (file.size > PDF_MAX) throw new Error('PDF must be under 8 MB.');
  const safeRef = (input.ref || `term-${Date.now()}`).replace(/[^\w.-]+/g, '_');
  const path = `termination-docs/${uid}/${safeRef}.pdf`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, {
    contentType: 'application/pdf',
    cacheControl: 'private,max-age=3600',
  });
  return getDownloadURL(storageRef);
}
