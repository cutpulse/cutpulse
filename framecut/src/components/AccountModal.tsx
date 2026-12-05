import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  User as UserIcon,
  ShieldCheck,
  LogOut,
  Trash2,
  Loader2,
  AlertCircle,
  Check,
  ExternalLink,
  MessageSquare,
  HelpCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  deleteAccountAndProfile,
  ensureUserProfile,
  signInWithGooglePopup,
  signOutAccount,
  updateAccountPreferences,
  type UserAccountProfile,
} from '../firebase';
import { AUTH_COOLDOWN_MS } from '../utils/guardrails';

interface AccountModalProps {
  open: boolean;
  user: User | null;
  profile: UserAccountProfile | null;
  isDeveloper?: boolean;
  languageCode: string;
  onClose: () => void;
  onProfileUpdated: (profile: UserAccountProfile | null) => void;
  onNavigateLegal: (path: '/privacy' | '/terms' | '/delete-account') => void;
  onOpenFeedback: () => void;
  onReplayGuide: () => void;
  onToast: (msg: string) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  user,
  profile,
  isDeveloper = false,
  languageCode,
  onClose,
  onProfileUpdated,
  onNavigateLegal,
  onOpenFeedback,
  onReplayGuide,
  onToast,
}) => {
  const [authTab, setAuthTab] = useState<'signup' | 'signin'>('signup');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Profile edit state
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  // Delete account confirmation state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Brief cooldown protection against accidental double-submits or rapid auth spam
  const lastActionAtRef = useRef<number>(0);
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const rem = Math.ceil((lastActionAtRef.current + AUTH_COOLDOWN_MS - Date.now()) / 1000);
      setCooldownSec(rem > 0 ? rem : 0);
    }, 300);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const checkCooldown = (): boolean => {
    if (isDeveloper) return true;
    const elapsed = Date.now() - lastActionAtRef.current;
    if (elapsed < AUTH_COOLDOWN_MS) {
      const rem = Math.max(1, Math.ceil((AUTH_COOLDOWN_MS - elapsed) / 1000));
      setCooldownSec(rem);
      setError(`Please wait ${rem}s before trying that action again.`);
      return false;
    }
    lastActionAtRef.current = Date.now();
    setCooldownSec(Math.ceil(AUTH_COOLDOWN_MS / 1000));
    return true;
  };

  useEffect(() => {
    if (open) {
      setError(null);
      setShowDeleteConfirm(false);
      setSavedNotice(false);
      setDisplayNameInput(profile?.displayName || user?.displayName || '');
    }
  }, [open, profile?.displayName, user?.displayName]);

  if (!open) return null;

  const handleGoogleAuth = async () => {
    if (busy) return;
    if (authTab === 'signup' && !agreedTerms) {
      setError('Please agree to the Terms of Service and Privacy Policy before creating an account.');
      return;
    }
    if (!checkCooldown()) return;

    setBusy(true);
    setError(null);
    try {
      const signedInUser = await signInWithGooglePopup();
      const syncedProfile = await ensureUserProfile(signedInUser, {
        preferredLanguage: languageCode,
        acceptedTerms: true,
      });
      onProfileUpdated(syncedProfile);
      onToast(
        authTab === 'signup'
          ? `Welcome to CutPulse, ${syncedProfile.displayName}!`
          : `Signed in as ${syncedProfile.displayName}`
      );
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed. Please try again when ready.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || busy) return;
    const clean = displayNameInput.trim();
    if (!clean) {
      setError('Display name cannot be empty.');
      return;
    }
    if (!checkCooldown()) return;

    setBusy(true);
    setError(null);
    try {
      await updateAccountPreferences(user.uid, {
        displayName: clean,
        preferredLanguage: languageCode,
      });
      onProfileUpdated({
        ...(profile ?? {
          uid: user.uid,
          email: user.email || '',
          preferredLanguage: languageCode,
          acceptedTerms: true,
        }),
        displayName: clean,
        preferredLanguage: languageCode,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
      onToast('Account profile updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (busy || deleting) return;
    if (!checkCooldown()) return;

    setBusy(true);
    setError(null);
    try {
      await signOutAccount();
      onProfileUpdated(null);
      onToast('Signed out of CutPulse');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (deleting || busy) return;
    if (!checkCooldown()) return;

    setDeleting(true);
    setError(null);
    try {
      await deleteAccountAndProfile();
      onProfileUpdated(null);
      setShowDeleteConfirm(false);
      onToast('Your CutPulse account and profile data have been permanently deleted');
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Re-authentication popup was closed. Please confirm sign-in to complete deletion.');
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to delete account right now. Please try again.'
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={user ? 'Profile and Account Settings' : 'Create Account or Sign In'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-white/15 bg-[#121620] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#A3F01C]/15 text-[#A3F01C]">
              <UserIcon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                {user ? 'Profile & Settings' : 'CutPulse Account'}
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                {user
                  ? 'Account details only — videos are never stored'
                  : 'Save only your basic account profile'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-md p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[78vh] overflow-y-auto p-5 space-y-5">
          {!user ? (
            <>
              {/* Create Account / Sign In Switcher */}
              <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-[#0B0D12] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signup');
                    setError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    authTab === 'signup'
                      ? 'bg-[#1C2230] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setError(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    authTab === 'signin'
                      ? 'bg-[#1C2230] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Sign In
                </button>
              </div>

              {/* Privacy Assurance */}
              <div className="flex items-start gap-2.5 rounded-lg border border-[#A3F01C]/20 bg-[#A3F01C]/8 p-3 text-xs text-[#CBD5E1]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#A3F01C]" />
                <p className="leading-relaxed">
                  We store <strong className="text-white">only your account profile</strong> (name,
                  email & language). Your uploaded videos and exported clips are{' '}
                  <strong className="text-white">never saved in our database</strong>.
                </p>
              </div>

              {/* Required Terms & Privacy Checkbox during Create Account */}
              {authTab === 'signup' && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-white/10 bg-[#0E1119] p-3 text-xs text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={agreedTerms}
                    onChange={(e) => {
                      setAgreedTerms(e.target.checked);
                      if (e.target.checked) setError(null);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#0B0D12] accent-[#A3F01C]"
                  />
                  <span className="leading-relaxed">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onClose();
                        onNavigateLegal('/terms');
                      }}
                      className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onClose();
                        onNavigateLegal('/privacy');
                      }}
                      className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </label>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* Google Sign-In / Create Account CTA */}
              <button
                type="button"
                disabled={busy || cooldownSec > 0 || (authTab === 'signup' && !agreedTerms)}
                onClick={handleGoogleAuth}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#A3F01C] px-4 py-2.5 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#0B0D12"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.38-1.54 4.05-5.27 4.05-3.17 0-5.76-2.63-5.76-5.88s2.59-5.88 5.76-5.88c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 3.84 14.68 3 12.17 3 7.2 3 3.17 7.03 3.17 12s4.03 9 9 9c5.19 0 8.63-3.65 8.63-8.79 0-.59-.07-1.04-.15-1.11z"
                    />
                  </svg>
                )}
                <span>
                  {busy
                    ? 'Connecting...'
                    : cooldownSec > 0
                      ? `Please wait (${cooldownSec}s)...`
                      : authTab === 'signup'
                        ? 'Create Account with Google'
                        : 'Sign In with Google'}
                </span>
              </button>

              {/* Legal Links Footer inside Auth Screen */}
              <div className="flex items-center justify-center gap-4 border-t border-white/[0.06] pt-3 text-[11px] text-[#94A3B8]">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateLegal('/privacy');
                  }}
                  className="hover:text-white hover:underline"
                >
                  Privacy Policy
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateLegal('/terms');
                  }}
                  className="hover:text-white hover:underline"
                >
                  Terms of Service
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateLegal('/delete-account');
                  }}
                  className="hover:text-white hover:underline"
                >
                  Delete Account
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Signed-In User Summary */}
              <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0D1017] p-3.5">
                {profile?.photoURL || user.photoURL ? (
                  <img
                    src={profile?.photoURL || user.photoURL || ''}
                    alt={profile?.displayName || user.displayName || 'Account avatar'}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 rounded-full border border-white/15 object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#B44CFF]/25 text-sm font-bold text-white">
                    {(profile?.displayName || user.displayName || user.email || 'C')
                      .slice(0, 1)
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-white">
                      {profile?.displayName || user.displayName || 'CutPulse Creator'}
                    </p>
                    {isDeveloper && (
                      <span className="rounded border border-[#A3E635]/40 bg-[#A3E635]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#A3E635] whitespace-nowrap shrink-0">
                        DEV / UNLIMITED
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[#94A3B8]">{user.email}</p>
                </div>
              </div>

              {isDeveloper && (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#8B5CF6]/30 bg-[#8B5CF6]/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#E9D5FF]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#A3E635]" />
                  <span>
                    <strong className="text-white">Developer / Admin Bypass Active:</strong> Zero
                    clip/quota/file-size limits, Terms &amp; onboarding gates skipped, and default
                    CutPulse export watermark disabled.
                  </span>
                </div>
              )}

              {/* Edit Display Name */}
              <form onSubmit={handleSaveProfile} className="space-y-2.5">
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-medium text-[#CBD5E1]"
                >
                  Display Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="profile-display-name"
                    type="text"
                    maxLength={80}
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    className="flex-1 rounded-lg border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white focus:border-[#A3F01C] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#1C2333] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#263046] disabled:opacity-50"
                  >
                    {savedNotice ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#A3F01C]" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <span>Save</span>
                    )}
                  </button>
                </div>
              </form>

              {/* Help, Feedback & Legal inside Profile / Settings */}
              <div className="space-y-2 border-t border-white/[0.06] pt-4">
                <span className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                  Support &amp; Preferences
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFeedback();
                    }}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0E1119] px-3 py-2 text-xs text-[#CBD5E1] hover:border-[#A3F01C]/40 hover:text-white"
                  >
                    <span>Feedback</span>
                    <MessageSquare className="h-3.5 w-3.5 text-[#A3F01C]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onReplayGuide();
                    }}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0E1119] px-3 py-2 text-xs text-[#CBD5E1] hover:border-[#8B5CF6]/50 hover:text-white"
                  >
                    <span>Replay Guide</span>
                    <HelpCircle className="h-3.5 w-3.5 text-[#8B5CF6]" />
                  </button>
                </div>

                <span className="block pt-1 text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                  Legal &amp; Privacy
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateLegal('/privacy');
                    }}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0E1119] px-3 py-2 text-xs text-[#CBD5E1] hover:border-white/25 hover:text-white"
                  >
                    <span>Privacy Policy</span>
                    <ExternalLink className="h-3 w-3 text-[#64748B]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateLegal('/terms');
                    }}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0E1119] px-3 py-2 text-xs text-[#CBD5E1] hover:border-white/25 hover:text-white"
                  >
                    <span>Terms of Service</span>
                    <ExternalLink className="h-3 w-3 text-[#64748B]" />
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* Sign Out & Google Play Compliant Delete Account */}
              <div className="space-y-3 border-t border-white/[0.06] pt-4">
                <button
                  type="button"
                  disabled={busy || deleting}
                  onClick={handleSignOut}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#171C28] px-4 py-2 text-xs font-medium text-white transition-colors hover:border-white/25"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>

                {!showDeleteConfirm ? (
                  <button
                    type="button"
                    disabled={busy || deleting}
                    onClick={() => {
                      setError(null);
                      setShowDeleteConfirm(true);
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Account</span>
                  </button>
                ) : (
                  <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-3.5 space-y-3">
                    <p className="text-xs font-semibold text-red-100">
                      Permanently delete your CutPulse account?
                    </p>
                    <p className="text-[11px] leading-relaxed text-red-200/85">
                      This will immediately delete your Firestore account profile and your Firebase
                      Authentication credentials. You may be asked to confirm with Google if your
                      session is older.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={handleConfirmDeleteAccount}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60"
                      >
                        {deleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>{deleting ? 'Deleting...' : 'Yes, Delete Forever'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setShowDeleteConfirm(false)}
                        className="rounded-lg border border-white/15 bg-[#171C28] px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
