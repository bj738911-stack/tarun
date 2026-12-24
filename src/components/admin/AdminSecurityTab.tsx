import React, { useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Smartphone,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  Lock,
} from 'lucide-react';
import {
  AdminAuthStatus,
  TotpResetInitResponse,
  changeAdminPassword,
  confirmAdminTotpReset,
  initAdminTotpReset,
} from '../../utils/adminApi';

interface AdminSecurityTabProps {
  adminToken: string;
  adminUsername: string;
  authStatus: AdminAuthStatus | null;
  onTokenRotated: (newToken: string) => void;
  onLogout: () => void;
}

export const AdminSecurityTab: React.FC<AdminSecurityTabProps> = ({
  adminToken,
  adminUsername,
  authStatus,
  onTokenRotated,
  onLogout,
}) => {
  // Password change state
  const [curPassword, setCurPassword] = useState('');
  const [curCodeForPwd, setCurCodeForPwd] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // TOTP re-link state
  const [resetCurPassword, setResetCurPassword] = useState('');
  const [resetCurCode, setResetCurCode] = useState('');
  const [resetData, setResetData] = useState<TotpResetInitResponse | null>(null);
  const [resetNewCode, setResetNewCode] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpMsg, setTotpMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 8) {
      setPwdMsg({ type: 'err', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwdMsg({ type: 'err', text: 'New passwords do not match.' });
      return;
    }
    setPwdBusy(true);
    try {
      const res = await changeAdminPassword(adminToken, {
        currentPassword: curPassword,
        currentCode: curCodeForPwd.replace(/\D/g, ''),
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      onTokenRotated(res.token);
      setCurPassword('');
      setCurCodeForPwd('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwdMsg({ type: 'ok', text: res.message || 'Password updated successfully.' });
    } catch (err: any) {
      setPwdMsg({ type: 'err', text: err?.message || 'Could not update password.' });
    } finally {
      setPwdBusy(false);
    }
  };

  const handleStartTotpReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpMsg(null);
    setTotpBusy(true);
    try {
      const res = await initAdminTotpReset(adminToken, {
        currentPassword: resetCurPassword,
        currentCode: resetCurCode.replace(/\D/g, ''),
      });
      setResetData(res);
      setResetNewCode('');
      setResetCurPassword('');
      setResetCurCode('');
    } catch (err: any) {
      setTotpMsg({ type: 'err', text: err?.message || 'Could not start authenticator reset.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleConfirmTotpReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetData) return;
    setTotpMsg(null);
    setTotpBusy(true);
    try {
      const res = await confirmAdminTotpReset(adminToken, {
        resetToken: resetData.resetToken,
        newCode: resetNewCode.replace(/\D/g, ''),
      });
      onTokenRotated(res.token);
      setResetData(null);
      setResetNewCode('');
      setTotpMsg({ type: 'ok', text: res.message || 'Google Authenticator re-linked.' });
    } catch (err: any) {
      setTotpMsg({ type: 'err', text: err?.message || 'Invalid verification code.' });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleCopyKey = async () => {
    if (!resetData?.manualKey) return;
    try {
      await navigator.clipboard.writeText(resetData.manualKey.replace(/\s+/g, ''));
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
      {/* Status Overview */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-neutral-950 font-display">
                Admin Security Status
              </h3>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                2FA Active
              </span>
            </div>
            <p className="text-xs text-neutral-600 mt-1">
              Signed in as <strong className="font-mono text-neutral-950">{adminUsername}</strong>. Password and Google Authenticator verification are required on every login.
            </p>
            <p className="text-[11px] text-neutral-400 mt-1">
              Sessions stay in memory only and automatically lock when you sign out or refresh the page.
            </p>
          </div>
        </div>

        <button
          onClick={onLogout}
          className="px-4 py-2.5 bg-neutral-950 hover:bg-neutral-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Lock &amp; Sign Out</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Change Password */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-neutral-800" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-950 font-display">
              Change Admin Password
            </h3>
          </div>

          {authStatus?.envPasswordConfigured ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                Your admin password is currently managed by the server environment variable{' '}
                <code className="font-mono font-bold">ADMIN_PASSWORD</code>. Update it in your Hostinger Node.js environment settings or AI Studio Secrets panel.
              </p>
            </div>
          ) : (
            <form onSubmit={handlePasswordChange} className="space-y-3 text-xs">
              {pwdMsg && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2 ${
                    pwdMsg.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {pwdMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{pwdMsg.text}</span>
                </div>
              )}

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={curPassword}
                  onChange={(e) => setCurPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">
                  Current 6-Digit Authenticator Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={curCodeForPwd}
                  onChange={(e) => setCurCodeForPwd(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl font-mono tracking-widest"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
                />
              </div>

              <button
                type="submit"
                disabled={pwdBusy}
                className="w-full py-2.5 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
              >
                {pwdBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Update Password</span>
              </button>
            </form>
          )}
        </div>

        {/* Re-link Google Authenticator */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-neutral-800" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-950 font-display">
              Re-link Google Authenticator
            </h3>
          </div>

          {authStatus?.envTotpConfigured ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                Your 2FA secret is currently locked by the server environment variable{' '}
                <code className="font-mono font-bold">ADMIN_TOTP_SECRET</code>. Update or clear it in your server environment settings to re-link a new device.
              </p>
            </div>
          ) : !resetData ? (
            <form onSubmit={handleStartTotpReset} className="space-y-3 text-xs">
              <p className="text-neutral-500">
                Moving to a new phone? Verify your current password and authenticator code to generate a fresh QR code.
              </p>

              {totpMsg && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2 ${
                    totpMsg.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {totpMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{totpMsg.text}</span>
                </div>
              )}

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={resetCurPassword}
                  onChange={(e) => setResetCurPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">
                  Current 6-Digit Authenticator Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={resetCurCode}
                  onChange={(e) => setResetCurCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl font-mono tracking-widest"
                />
              </div>

              <button
                type="submit"
                disabled={totpBusy}
                className="w-full py-2.5 bg-neutral-950 hover:bg-neutral-800 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
              >
                {totpBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Generate New QR Code</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirmTotpReset} className="space-y-4 text-xs">
              {totpMsg && (
                <div className="p-3 rounded-xl border bg-red-50 border-red-200 text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{totpMsg.text}</span>
                </div>
              )}

              <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-col items-center gap-3">
                <img
                  src={resetData.qrDataUrl}
                  alt="New Google Authenticator QR Code"
                  className="w-44 h-44 rounded-lg border border-neutral-200 bg-white p-2"
                />
                <div className="w-full flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-neutral-200 font-mono text-[11px] break-all">
                    {resetData.manualKey}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="px-2.5 py-1.5 rounded-lg bg-neutral-900 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="font-semibold text-neutral-800 block mb-1">
                  Enter 6-Digit Code from New Device
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={resetNewCode}
                  onChange={(e) => setResetNewCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-center font-mono text-lg font-bold tracking-[0.35em]"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetData(null);
                    setTotpMsg(null);
                  }}
                  className="px-4 py-2.5 border border-neutral-200 rounded-xl font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={totpBusy || resetNewCode.length !== 6}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl font-bold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2"
                >
                  {totpBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Confirm New Device</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
