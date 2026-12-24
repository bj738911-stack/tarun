export interface AdminAuthStatus {
  needsSetup: boolean;
  username: string;
  totpEnabled: boolean;
  envPasswordConfigured: boolean;
  envTotpConfigured: boolean;
}

export interface AdminChallengeResponse {
  step: 'totp' | 'enroll';
  username: string;
  challengeToken: string;
  qrDataUrl?: string;
  manualKey?: string;
  otpauthUrl?: string;
}

export interface AdminSessionResponse {
  token: string;
  username: string;
  totpEnabled: boolean;
  expiresIn: number;
}

export interface UploadedImageResponse {
  url: string;
  filename: string;
  size: number;
  mimeType: string;
}

export interface TotpResetInitResponse {
  resetToken: string;
  username: string;
  qrDataUrl: string;
  manualKey: string;
  otpauthUrl: string;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function isSafeImageUrl(value: string): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/')) {
    return /^\/uploads\/[a-zA-Z0-9._-]+$/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON fallback
  }
  if (!res.ok) {
    const message = data?.error || `Request failed (${res.status}).`;
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
  return parseApiResponse<AdminAuthStatus>(res);
}

export async function setupAdminAccount(payload: {
  username: string;
  password: string;
  confirmPassword: string;
}): Promise<AdminChallengeResponse> {
  const res = await fetch('/api/admin/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdminChallengeResponse>(res);
}

export async function loginAdminStepOne(payload: {
  username: string;
  password: string;
}): Promise<AdminChallengeResponse> {
  const res = await fetch('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdminChallengeResponse>(res);
}

export async function verifyAdminTotp(payload: {
  challengeToken: string;
  code: string;
}): Promise<AdminSessionResponse> {
  const res = await fetch('/api/admin/auth/verify-totp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdminSessionResponse>(res);
}

export async function confirmAdminTotpEnrollment(payload: {
  challengeToken: string;
  code: string;
}): Promise<AdminSessionResponse> {
  const res = await fetch('/api/admin/auth/enroll-confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<AdminSessionResponse>(res);
}

export async function verifyAdminSession(token: string): Promise<AdminAuthStatus & { authenticated: boolean }> {
  const res = await fetch('/api/admin/auth/me', {
    headers: authHeaders(token),
    cache: 'no-store',
  });
  return parseApiResponse<AdminAuthStatus & { authenticated: boolean }>(res);
}

export async function logoutAdminSession(token: string): Promise<void> {
  await fetch('/api/admin/auth/logout', {
    method: 'POST',
    headers: authHeaders(token),
  }).catch(() => undefined);
}

export async function changeAdminPassword(
  token: string,
  payload: {
    currentPassword: string;
    currentCode: string;
    newPassword: string;
    confirmPassword: string;
  }
): Promise<{ success: boolean; token: string; message: string }> {
  const res = await fetch('/api/admin/security/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<{ success: boolean; token: string; message: string }>(res);
}

export async function initAdminTotpReset(
  token: string,
  payload: { currentPassword: string; currentCode: string }
): Promise<TotpResetInitResponse> {
  const res = await fetch('/api/admin/security/totp-reset-init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<TotpResetInitResponse>(res);
}

export async function confirmAdminTotpReset(
  token: string,
  payload: { resetToken: string; newCode: string }
): Promise<{ success: boolean; token: string; message: string }> {
  const res = await fetch('/api/admin/security/totp-reset-confirm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseApiResponse<{ success: boolean; token: string; message: string }>(res);
}

export async function uploadAdminImage(file: File, token: string): Promise<UploadedImageResponse> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, WebP, or AVIF image.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }
  const buffer = await file.arrayBuffer();
  const res = await fetch('/api/admin/upload', {
    method: 'POST',
    headers: {
      'Content-Type': file.type,
      ...authHeaders(token),
    },
    body: buffer,
  });
  return parseApiResponse<UploadedImageResponse>(res);
}
