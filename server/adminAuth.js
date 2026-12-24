import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ISSUER = 'ATTRXNWEAR';
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 min
const ENROLL_TTL_MS = 10 * 60 * 1000; // 10 min
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 min
const RATE_LIMIT_MAX_ATTEMPTS = 5;

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret() {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : EPHEMERAL_SESSION_SECRET;
}

// --- Base32 (RFC 4648) ---
function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input) {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function formatBase32ForDisplay(secret) {
  return String(secret || '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

// --- TOTP (RFC 6238, SHA-1, 6 digits, 30s period) ---
function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20)); // 160-bit secret
}

function generateHotp(secretBuffer, counter) {
  const counterBuf = Buffer.alloc(8);
  let value = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  const hmac = crypto.createHmac('sha1', secretBuffer).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32, code, lastUsedStep = -1) {
  const normalizedCode = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false, step: null };
  }
  let secretBuffer;
  try {
    secretBuffer = base32Decode(secretBase32);
  } catch {
    return { valid: false, step: null };
  }
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const codeBuf = Buffer.from(normalizedCode, 'utf8');

  for (const drift of [0, -1, 1]) {
    const step = currentStep + drift;
    if (step <= lastUsedStep) continue;
    const expected = generateHotp(secretBuffer, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === codeBuf.length &&
      crypto.timingSafeEqual(expectedBuf, codeBuf)
    ) {
      return { valid: true, step };
    }
  }
  return { valid: false, step: null };
}

function buildOtpauthUrl(username, secret) {
  const label = encodeURIComponent(`${ISSUER}:${username}`);
  const issuer = encodeURIComponent(ISSUER);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

async function generateQrPayload(username, secret) {
  const otpauthUrl = buildOtpauthUrl(username, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0a0a0a',
      light: '#ffffff',
    },
  });
  return {
    otpauthUrl,
    qrDataUrl,
    manualKey: formatBase32ForDisplay(secret),
  };
}

// --- Password Hashing (scrypt + random salt) ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordHash(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(String(password), salt, keyBuf.length);
    return (
      derivedBuf.length === keyBuf.length &&
      crypto.timingSafeEqual(derivedBuf, keyBuf)
    );
  } catch {
    return false;
  }
}

function safeEqualStrings(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

// --- Signed Tokens (HMAC-SHA256) ---
function signToken(payload, ttlMs) {
  const body = {
    ...payload,
    jti: crypto.randomBytes(12).toString('hex'),
    iat: Date.now(),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken(token, expectedPurpose) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || payload.purpose !== expectedPurpose) return null;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createAdminAuthManager(rootDir) {
  const dataDir = path.resolve(rootDir, 'data');
  const authFilePath = path.resolve(dataDir, 'admin-auth.json');
  const revokedJtis = new Map(); // jti -> exp
  const consumedChallenges = new Map(); // jti -> exp
  const rateLimits = new Map(); // ip -> { count, resetAt }

  function ensureDataDir() {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
  }

  function loadState() {
    try {
      if (fs.existsSync(authFilePath)) {
        const raw = fs.readFileSync(authFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            username: typeof parsed.username === 'string' && parsed.username.trim() ? parsed.username.trim() : 'admin',
            passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : null,
            totpSecret: typeof parsed.totpSecret === 'string' ? parsed.totpSecret : null,
            pendingTotpSecret: typeof parsed.pendingTotpSecret === 'string' ? parsed.pendingTotpSecret : null,
            totpEnabled: Boolean(parsed.totpEnabled),
            tokenVersion: typeof parsed.tokenVersion === 'number' ? parsed.tokenVersion : 1,
            lastTotpStep: typeof parsed.lastTotpStep === 'number' ? parsed.lastTotpStep : -1,
            updatedAt: parsed.updatedAt || null,
          };
        }
      }
    } catch {
      // fall through to default empty state
    }
    return {
      username: 'admin',
      passwordHash: null,
      totpSecret: null,
      pendingTotpSecret: null,
      totpEnabled: false,
      tokenVersion: 1,
      lastTotpStep: -1,
      updatedAt: null,
    };
  }

  function saveState(next) {
    ensureDataDir();
    const tmpPath = `${authFilePath}.tmp-${process.pid}-${Date.now()}`;
    const payload = JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2);
    fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, authFilePath);
  }

  function cleanupCaches() {
    const now = Date.now();
    for (const [k, exp] of revokedJtis.entries()) {
      if (exp < now) revokedJtis.delete(k);
    }
    for (const [k, exp] of consumedChallenges.entries()) {
      if (exp < now) consumedChallenges.delete(k);
    }
    for (const [ip, rec] of rateLimits.entries()) {
      if (rec.resetAt < now) rateLimits.delete(ip);
    }
  }

  function checkRateLimit(ip) {
    cleanupCaches();
    const key = String(ip || 'unknown');
    const rec = rateLimits.get(key);
    if (!rec) return { blocked: false, retryAfterSeconds: 0 };
    if (rec.count >= RATE_LIMIT_MAX_ATTEMPTS && Date.now() < rec.resetAt) {
      return {
        blocked: true,
        retryAfterSeconds: Math.ceil((rec.resetAt - Date.now()) / 1000),
      };
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  function recordFailedAttempt(ip) {
    const key = String(ip || 'unknown');
    const now = Date.now();
    const rec = rateLimits.get(key);
    if (!rec || now >= rec.resetAt) {
      rateLimits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      rec.count += 1;
      rateLimits.set(key, rec);
    }
  }

  function clearRateLimit(ip) {
    rateLimits.delete(String(ip || 'unknown'));
  }

  function getEnvConfig() {
    const envUsername = (process.env.ADMIN_USERNAME || '').trim();
    const envPassword = process.env.ADMIN_PASSWORD || '';
    const envPasswordHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
    const envTotpSecret = (process.env.ADMIN_TOTP_SECRET || '').trim().toUpperCase().replace(/\s+/g, '');
    return {
      envUsername,
      envPassword,
      envPasswordHash,
      envTotpSecret,
      hasEnvPassword: Boolean(envPassword || envPasswordHash),
      hasEnvTotp: Boolean(envTotpSecret),
    };
  }

  function getEffectiveConfig() {
    const env = getEnvConfig();
    const state = loadState();
    const username = env.envUsername || state.username || 'admin';
    const passwordConfigured = env.hasEnvPassword || Boolean(state.passwordHash);
    const totpConfigured = env.hasEnvTotp || (state.totpEnabled && Boolean(state.totpSecret));
    const effectiveTotpSecret = env.hasEnvTotp ? env.envTotpSecret : state.totpEnabled ? state.totpSecret : null;
    return { env, state, username, passwordConfigured, totpConfigured, effectiveTotpSecret };
  }

  function verifyAdminPassword(password) {
    const { env, state } = getEffectiveConfig();
    if (env.envPassword) {
      return safeEqualStrings(password, env.envPassword);
    }
    if (env.envPasswordHash) {
      return verifyPasswordHash(password, env.envPasswordHash);
    }
    return verifyPasswordHash(password, state.passwordHash);
  }

  function extractBearerToken(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    return authHeader.slice(7).trim() || null;
  }

  function verifySessionToken(token) {
    cleanupCaches();
    const payload = verifySignedToken(token, 'session');
    if (!payload) return null;
    if (revokedJtis.has(payload.jti)) return null;
    const { state } = getEffectiveConfig();
    if (payload.tv !== state.tokenVersion) return null;
    return payload;
  }

  function requireAdminAuth(req, res, next) {
    const token = extractBearerToken(req);
    const session = verifySessionToken(token);
    if (!session) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    req.adminSession = session;
    req.adminToken = token;
    return next();
  }

  function getStatus() {
    const { env, username, passwordConfigured, totpConfigured } = getEffectiveConfig();
    return {
      needsSetup: !passwordConfigured,
      username,
      totpEnabled: totpConfigured,
      envPasswordConfigured: env.hasEnvPassword,
      envTotpConfigured: env.hasEnvTotp,
    };
  }

  async function runFirstRunSetup({ username, password, confirmPassword, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return { status: 429, body: { error: `Too many attempts. Try again in ${limit.retryAfterSeconds}s.` } };
    }
    const { passwordConfigured } = getEffectiveConfig();
    if (passwordConfigured) {
      return { status: 403, body: { error: 'Admin credentials are already configured.' } };
    }
    const cleanUser = String(username || 'admin').trim();
    if (!cleanUser || cleanUser.length < 3 || cleanUser.length > 40 || !/^[a-zA-Z0-9._@-]+$/.test(cleanUser)) {
      return { status: 400, body: { error: 'Enter a valid admin username (3-40 characters).' } };
    }
    if (typeof password !== 'string' || password.length < 8) {
      return { status: 400, body: { error: 'Password must be at least 8 characters long.' } };
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return { status: 400, body: { error: 'Passwords do not match.' } };
    }

    const state = loadState();
    const pendingTotpSecret = generateTotpSecret();
    const nextState = {
      ...state,
      username: cleanUser,
      passwordHash: hashPassword(password),
      pendingTotpSecret,
      totpEnabled: false,
      totpSecret: null,
      tokenVersion: (state.tokenVersion || 1) + 1,
    };
    saveState(nextState);
    clearRateLimit(ip);

    const qr = await generateQrPayload(cleanUser, pendingTotpSecret);
    const challengeToken = signToken(
      { purpose: 'enroll', username: cleanUser, tv: nextState.tokenVersion },
      ENROLL_TTL_MS
    );
    return {
      status: 200,
      body: {
        step: 'enroll',
        username: cleanUser,
        challengeToken,
        ...qr,
      },
    };
  }

  async function loginStepOne({ username, password, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return {
        status: 429,
        body: { error: `Too many failed attempts. Please wait ${Math.ceil(limit.retryAfterSeconds / 60)} min and retry.` },
      };
    }

    const { username: expectedUser, passwordConfigured, totpConfigured, state } = getEffectiveConfig();
    if (!passwordConfigured) {
      return { status: 409, body: { error: 'Admin setup is not complete yet.', needsSetup: true } };
    }

    const userMatches = safeEqualStrings(String(username || '').trim().toLowerCase(), expectedUser.toLowerCase());
    const passMatches = verifyAdminPassword(String(password || ''));
    if (!userMatches || !passMatches) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Invalid admin username or password.' } };
    }

    clearRateLimit(ip);

    if (totpConfigured) {
      const challengeToken = signToken(
        { purpose: 'challenge', username: expectedUser, tv: state.tokenVersion },
        CHALLENGE_TTL_MS
      );
      return {
        status: 200,
        body: {
          step: 'totp',
          username: expectedUser,
          challengeToken,
        },
      };
    }

    // Password valid, but 2FA is not yet bound -> start QR enrollment
    let pendingSecret = state.pendingTotpSecret;
    if (!pendingSecret) {
      pendingSecret = generateTotpSecret();
      saveState({ ...state, pendingTotpSecret: pendingSecret });
    }
    const qr = await generateQrPayload(expectedUser, pendingSecret);
    const challengeToken = signToken(
      { purpose: 'enroll', username: expectedUser, tv: state.tokenVersion },
      ENROLL_TTL_MS
    );
    return {
      status: 200,
      body: {
        step: 'enroll',
        username: expectedUser,
        challengeToken,
        ...qr,
      },
    };
  }

  function verifyTotpStepTwo({ challengeToken, code, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return {
        status: 429,
        body: { error: `Too many failed codes. Please wait ${Math.ceil(limit.retryAfterSeconds / 60)} min and retry.` },
      };
    }

    const challenge = verifySignedToken(challengeToken, 'challenge');
    if (!challenge || consumedChallenges.has(challenge.jti)) {
      return { status: 401, body: { error: 'Login session expired. Please enter your password again.' } };
    }

    const { state, username, effectiveTotpSecret } = getEffectiveConfig();
    if (!effectiveTotpSecret || challenge.tv !== state.tokenVersion) {
      return { status: 401, body: { error: 'Login session is no longer valid. Please sign in again.' } };
    }

    const result = verifyTotpCode(effectiveTotpSecret, code, state.lastTotpStep);
    if (!result.valid) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Invalid or expired 6-digit authenticator code.' } };
    }

    clearRateLimit(ip);
    consumedChallenges.set(challenge.jti, challenge.exp);
    saveState({ ...state, lastTotpStep: result.step });

    const token = signToken(
      { purpose: 'session', username, tv: state.tokenVersion },
      SESSION_TTL_MS
    );
    return {
      status: 200,
      body: {
        token,
        username,
        totpEnabled: true,
        expiresIn: Math.floor(SESSION_TTL_MS / 1000),
      },
    };
  }

  function confirmEnrollment({ challengeToken, code, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return {
        status: 429,
        body: { error: `Too many failed codes. Please wait ${Math.ceil(limit.retryAfterSeconds / 60)} min and retry.` },
      };
    }

    const challenge = verifySignedToken(challengeToken, 'enroll');
    if (!challenge || consumedChallenges.has(challenge.jti)) {
      return { status: 401, body: { error: 'Setup session expired. Please sign in again.' } };
    }

    const { env, state, username } = getEffectiveConfig();
    if (env.hasEnvTotp || state.totpEnabled || !state.pendingTotpSecret || challenge.tv !== state.tokenVersion) {
      return { status: 409, body: { error: 'Google Authenticator is already configured.' } };
    }

    const result = verifyTotpCode(state.pendingTotpSecret, code, state.lastTotpStep);
    if (!result.valid) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Invalid 6-digit code. Check your phone clock and try again.' } };
    }

    clearRateLimit(ip);
    consumedChallenges.set(challenge.jti, challenge.exp);
    const nextState = {
      ...state,
      totpSecret: state.pendingTotpSecret,
      pendingTotpSecret: null,
      totpEnabled: true,
      lastTotpStep: result.step,
    };
    saveState(nextState);

    const token = signToken(
      { purpose: 'session', username, tv: nextState.tokenVersion },
      SESSION_TTL_MS
    );
    return {
      status: 200,
      body: {
        token,
        username,
        totpEnabled: true,
        expiresIn: Math.floor(SESSION_TTL_MS / 1000),
      },
    };
  }

  function logout(req) {
    if (req.adminSession && req.adminSession.jti) {
      revokedJtis.set(req.adminSession.jti, req.adminSession.exp);
    }
    return { status: 200, body: { success: true } };
  }

  function changePassword({ currentPassword, currentCode, newPassword, confirmPassword, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return { status: 429, body: { error: `Too many attempts. Try again in ${limit.retryAfterSeconds}s.` } };
    }
    const { env, state, username, effectiveTotpSecret } = getEffectiveConfig();
    if (env.hasEnvPassword) {
      return {
        status: 409,
        body: { error: 'Admin password is managed by server environment variable (ADMIN_PASSWORD). Update it in your Hostinger or Secrets settings.' },
      };
    }
    if (!verifyAdminPassword(String(currentPassword || ''))) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Current password is incorrect.' } };
    }
    const totpCheck = verifyTotpCode(effectiveTotpSecret, currentCode, state.lastTotpStep);
    if (!totpCheck.valid) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Invalid 6-digit authenticator code.' } };
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return { status: 400, body: { error: 'New password must be at least 8 characters.' } };
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return { status: 400, body: { error: 'New passwords do not match.' } };
    }

    clearRateLimit(ip);
    const nextState = {
      ...state,
      passwordHash: hashPassword(newPassword),
      lastTotpStep: totpCheck.step,
      tokenVersion: (state.tokenVersion || 1) + 1,
    };
    saveState(nextState);

    const token = signToken(
      { purpose: 'session', username, tv: nextState.tokenVersion },
      SESSION_TTL_MS
    );
    return {
      status: 200,
      body: {
        success: true,
        token,
        message: 'Admin password updated and other sessions signed out.',
      },
    };
  }

  async function initTotpReset({ currentPassword, currentCode, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return { status: 429, body: { error: `Too many attempts. Try again in ${limit.retryAfterSeconds}s.` } };
    }
    const { env, state, username, effectiveTotpSecret } = getEffectiveConfig();
    if (env.hasEnvTotp) {
      return {
        status: 409,
        body: { error: '2FA secret is locked by server environment variable (ADMIN_TOTP_SECRET). Update it in your Hostinger or Secrets settings.' },
      };
    }
    if (!verifyAdminPassword(String(currentPassword || ''))) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Current password is incorrect.' } };
    }
    const totpCheck = verifyTotpCode(effectiveTotpSecret, currentCode, state.lastTotpStep);
    if (!totpCheck.valid) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Current 6-digit authenticator code is invalid.' } };
    }

    clearRateLimit(ip);
    const nextPending = generateTotpSecret();
    saveState({
      ...state,
      pendingTotpSecret: nextPending,
      lastTotpStep: totpCheck.step,
    });

    const qr = await generateQrPayload(username, nextPending);
    const resetToken = signToken(
      { purpose: 'totp-reset', username, tv: state.tokenVersion },
      ENROLL_TTL_MS
    );
    return {
      status: 200,
      body: {
        resetToken,
        username,
        ...qr,
      },
    };
  }

  function confirmTotpReset({ resetToken, newCode, ip }) {
    const limit = checkRateLimit(ip);
    if (limit.blocked) {
      return { status: 429, body: { error: `Too many attempts. Try again in ${limit.retryAfterSeconds}s.` } };
    }
    const payload = verifySignedToken(resetToken, 'totp-reset');
    if (!payload || consumedChallenges.has(payload.jti)) {
      return { status: 401, body: { error: 'Re-link session expired. Please start again.' } };
    }

    const { env, state, username } = getEffectiveConfig();
    if (env.hasEnvTotp || !state.pendingTotpSecret || payload.tv !== state.tokenVersion) {
      return { status: 409, body: { error: 'Cannot complete 2FA reset. Please try again.' } };
    }

    const check = verifyTotpCode(state.pendingTotpSecret, newCode, -1);
    if (!check.valid) {
      recordFailedAttempt(ip);
      return { status: 401, body: { error: 'Invalid 6-digit code from the new authenticator entry.' } };
    }

    clearRateLimit(ip);
    consumedChallenges.set(payload.jti, payload.exp);
    const nextState = {
      ...state,
      totpSecret: state.pendingTotpSecret,
      pendingTotpSecret: null,
      totpEnabled: true,
      lastTotpStep: check.step,
      tokenVersion: (state.tokenVersion || 1) + 1,
    };
    saveState(nextState);

    const token = signToken(
      { purpose: 'session', username, tv: nextState.tokenVersion },
      SESSION_TTL_MS
    );
    return {
      status: 200,
      body: {
        success: true,
        token,
        message: 'Google Authenticator re-linked successfully.',
      },
    };
  }

  return {
    getStatus,
    runFirstRunSetup,
    loginStepOne,
    verifyTotpStepTwo,
    confirmEnrollment,
    logout,
    changePassword,
    initTotpReset,
    confirmTotpReset,
    requireAdminAuth,
  };
}
