import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  User,
  Smartphone,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import {
  AdminAuthStatus,
  AdminSessionResponse,
  confirmAdminTotpEnrollment,
  fetchAdminAuthStatus,
  loginAdminStepOne,
  setupAdminAccount,
  verifyAdminTotp,
} from '../../utils/adminApi';

interface AdminLoginGateProps {
  onAuthenticated: (session: AdminSessionResponse, status: AdminAuthStatus) => void;
  onBackToStore: () => void;
}

type GateStep = 'loading' | 'error' | 'setup' | 'password' | 'enroll' | 'totp';

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  onAuthenticated,
  onBackToStore,
}) => {
  const [step, setStep] = useState<GateStep>('loading');
  const [status, setStatus] = useState<AdminAuthStatus | null>(null);

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [challengeToken, setChallengeToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [manualKey, setManualKey] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadStatus = async () => {
    setStep('loading');
    setError('');
    try {
      const data = await fetchAdminAuthStatus();
      setStatus(data);
      setUsername(data.username || 'admin');
      setStep(data.needsSetup ? 'setup' : 'password');
    } catch (err: any) {
      setError(err?.message || 'Unable to reach admin security server.');
      setStep('error');
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await setupAdminAccount({ username, password, confirmPassword });
      setChallengeToken(res.challengeToken);
      setQrDataUrl(res.qrDataUrl || '');
      setManualKey(res.manualKey || '');
      setOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setStep('enroll');
    } catch (err: any) {
      setError(err?.message || 'Could not complete setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await loginAdminStepOne({ username, password });
      setChallengeToken(res.challengeToken);
      setOtpCode('');
      setPassword('');
      if (res.step === 'enroll') {
        setQrDataUrl(res.qrDataUrl || '');
        setManualKey(res.manualKey || '');
        setStep('enroll');
      } else {
        setStep('totp');
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = otpCode.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      setError('Enter the 6-digit code from Google Authenticator.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const session =
        step === 'enroll'
          ? await confirmAdminTotpEnrollment({ challengeToken, code: cleaned })
          : await verifyAdminTotp({ challengeToken, code: cleaned });
      const nextStatus: AdminAuthStatus = {
        needsSetup: false,
        username: session.username,
        totpEnabled: true,
        envPasswordConfigured: Boolean(status?.envPasswordConfigured),
        envTotpConfigured: Boolean(status?.envTotpConfigured),
      };
      onAuthenticated(session, nextStatus);
    } catch (err: any) {
      setError(err?.message || 'Invalid authenticator code.');
      setOtpCode('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyManualKey = async () => {
    if (!manualKey) return;
    try {
      await navigator.clipboard.writeText(manualKey.replace(/\s+/g, ''));
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // clipboard blocked in restricted frame
    }
  };

  const handleBackToPassword = () => {
    setError('');
    setOtpCode('');
    setChallengeToken('');
    setQrDataUrl('');
    setManualKey('');
    setStep('password');
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-neutral-50">
      <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-lg p-6 sm:p-8 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-neutral-950 text-amber-400 flex items-center justify-center mx-auto shadow-sm">
            {step === 'enroll' || step === 'totp' ? (
              <Smartphone className="w-6 h-6" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>
          <div>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200">
              Protected Console
            </span>
            <h1 className="text-2xl font-extrabold text-neutral-950 font-display mt-2">
              {step === 'setup' && 'First-Run Admin Setup'}
              {step === 'password' && 'Admin Sign In'}
              {step === 'enroll' && 'Link Google Authenticator'}
              {step === 'totp' && 'Two-Factor Verification'}
              {(step === 'loading' || step === 'error') && 'ATTRXNWEAR Admin'}
            </h1>
            <p className="text-xs text-neutral-500 mt-1">
              {step === 'setup' &&
                'Set your admin password once. Next, you will link Google Authenticator to lock down access.'}
              {step === 'password' &&
                'Step 1 of 2 — Enter your admin username and password.'}
              {step === 'enroll' &&
                'Scan this QR code in Google Authenticator, then enter the 6-digit code to finish setup.'}
              {step === 'totp' &&
                'Step 2 of 2 — Open Google Authenticator and enter your current 6-digit code.'}
              {step === 'loading' && 'Checking server security status...'}
              {step === 'error' && 'Could not connect to authentication service.'}
            </p>
          </div>
        </div>

        {/* Step Indicator */}
        {(step === 'password' || step === 'totp' || step === 'enroll' || step === 'setup') && (
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
            <div
              className={`flex-1 h-1.5 rounded-full ${
                step === 'setup' || step === 'password' ? 'bg-neutral-950' : 'bg-emerald-500'
              }`}
            />
            <div
              className={`flex-1 h-1.5 rounded-full ${
                step === 'totp' || step === 'enroll' ? 'bg-neutral-950' : 'bg-neutral-200'
              }`}
            />
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Loading State */}
        {step === 'loading' && (
          <div className="py-10 flex flex-col items-center gap-3 text-xs text-neutral-500">
            <Loader2 className="w-6 h-6 animate-spin text-neutral-900" />
            <span>Initializing secure login...</span>
          </div>
        )}

        {/* Connection Error State */}
        {step === 'error' && (
          <div className="space-y-3">
            <button
              onClick={loadStatus}
              className="w-full py-2.5 bg-neutral-950 hover:bg-neutral-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        )}

        {/* First-Run Setup Form */}
        {step === 'setup' && (
          <form onSubmit={handleFirstRunSetup} className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-neutral-800 block mb-1">Admin Username</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <User className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="font-semibold text-neutral-800 block mb-1">Create Password (min 8 chars)</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter strong admin password"
                  autoComplete="new-password"
                  className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="font-semibold text-neutral-800 block mb-1">Confirm Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <KeyRound className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Save &amp; Set Up Authenticator</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        {/* Step 1: Username & Password */}
        {step === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-neutral-800 block mb-1">Username</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <User className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
              </div>
            </div>

            <div>
              <label className="font-semibold text-neutral-800 block mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  autoComplete="current-password"
                  className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-950"
                />
                <Lock className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Continue to 2FA</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        {/* Step 2a: One-Time Google Authenticator QR Enrollment */}
        {step === 'enroll' && (
          <form onSubmit={handleVerifyCode} className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 flex flex-col items-center gap-3">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Google Authenticator QR Code"
                  className="w-48 h-48 rounded-xl border border-neutral-200 bg-white p-2"
                />
              )}
              <ol className="text-[11px] text-neutral-600 space-y-1 list-decimal list-inside w-full">
                <li>Open <strong>Google Authenticator</strong> on your phone.</li>
                <li>Tap <strong>+</strong> and scan the QR code above.</li>
                <li>Enter the generated 6-digit code below.</li>
              </ol>

              {manualKey && (
                <div className="w-full pt-2 border-t border-neutral-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block mb-1">
                    Manual Setup Key
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-neutral-200 font-mono text-[11px] text-neutral-900 break-all">
                      {manualKey}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyManualKey}
                      className="px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-700 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="font-semibold text-neutral-800 block mb-1">
                6-Digit Authenticator Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                autoFocus
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-center font-mono text-xl font-bold tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-neutral-950"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || otpCode.length !== 6}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Activate 2FA &amp; Enter Console</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Step 2b: Routine Google Authenticator Verification */}
        {step === 'totp' && (
          <form onSubmit={handleVerifyCode} className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2 text-[11px]">
              <Check className="w-4 h-4 shrink-0" />
              <span>
                Password verified for <strong>{username}</strong>. Enter your 6-digit code.
              </span>
            </div>

            <div>
              <label className="font-semibold text-neutral-800 block mb-1">
                Google Authenticator Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                autoFocus
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-center font-mono text-2xl font-bold tracking-[0.45em] focus:outline-none focus:ring-2 focus:ring-neutral-950"
              />
              <p className="text-[11px] text-neutral-500 mt-1.5 text-center">
                Codes refresh every 30 seconds in your authenticator app.
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting || otpCode.length !== 6}
              className="w-full py-3 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Verify &amp; Unlock Admin</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleBackToPassword}
              className="w-full py-2 text-neutral-500 hover:text-neutral-900 font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Use a different password</span>
            </button>
          </form>
        )}

        {/* Footer Return Link */}
        <div className="pt-4 border-t border-neutral-100 text-center">
          <button
            type="button"
            onClick={onBackToStore}
            className="text-xs font-semibold text-neutral-500 hover:text-neutral-950 inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Storefront</span>
          </button>
        </div>
      </div>
    </div>
  );
};
