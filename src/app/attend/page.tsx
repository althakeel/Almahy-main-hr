'use client';

import { AuthProvider } from '../../context/AuthContext';
import { AttendWebView } from '../../views/AttendWebView';

export default function AttendPage() {
  return (
    <AuthProvider>
      <AttendWebView />
    </AuthProvider>
  );
}
