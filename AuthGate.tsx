import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  FileText,
  Lock,
  Loader2,
  AlertCircle,
  LogOut,
  Check,
  ExternalLink,
  Scissors,
  Sparkles,
  Download,
  Play,
  ArrowRight,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { CutPulseLogo } from './CutPulseLogo';
import {
  ensureUserProfile,
  signInWithGooglePopup,
  signOutAccount,
  type UserAccountProfile,
} from '../firebase';
import { AUTH_COOLDOWN_MS } from '../utils/guardrails';
import { evaluateClientDeveloperAccess, verifyDeveloperStatusOnServer } from '../utils/admin';
import type { LegalRoute } from './LegalCompliancePages';

interface AuthGateProps {
  authUser: User | null;
  languageCode: string;
  onAuthenticated: (profile: UserAccountProfile) => void;
  onDeveloperAuthenticated: (user: User) => void;
  onContinueAsGuest: (launchDemo?: boolean) => void;
  onSignedOut: () => void;
  onNavigateLegal: (path: LegalRoute) => void;
  onToast: (msg: string) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  authUser,
  languageCode,
  onAuthenticated,
  onDeveloperAuthenticated,
  onContinueAsGuest,
  onSignedOut,
  onNavigateLegal,
  onToast,
}) => {
  const [authTab, setAuthTab] = useState<'signup' | 'signin'>('signup');
  const [policyPreviewTab, setPolicyPreviewTab] = useState<'terms' | 'privacy'>('terms');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    const elapsed = Date.now() - lastActionAtRef.current;
    if (elapsed < AUTH_COOLDOWN_MS) {
      const rem = Math.max(1, Math.ceil((AUTH_COOLDOWN_MS - elapsed) / 1000));
      setCooldownSec(rem);
      setError(`Please wait ${rem}s before trying again.`);
      return false;
    }
    lastActionAtRef.current = Date.now();
    setCooldownSec(Math.ceil(AUTH_COOLDOWN_MS / 1000));
    return true;
  };

  const handleGoogleContinue = async () => {
    if (busy) return;
    if (!agreedTerms) {
      setError('You must read and accept the Terms of Service and Privacy Policy to use CutPulse.');
      return;
    }
    if (!checkCooldown()) return;

    setBusy(true);
    setError(null);
    try {
      const signedInUser = authUser ?? (await signInWithGooglePopup());
      const syncedProfile = await ensureUserProfile(signedInUser, {
        preferredLanguage: languageCode,
        acceptedTerms: true,
      });
      onAuthenticated(syncedProfile);
      onToast(
        authUser
          ? `Terms accepted — welcome to CutPulse, ${syncedProfile.displayName}!`
          : authTab === 'signup'
            ? `Welcome to CutPulse, ${syncedProfile.displayName}!`
            : `Signed in as ${syncedProfile.displayName}`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing. Please try again when ready.');
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to complete sign-in right now. Please try again.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeveloperDirectSignIn = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const signedInUser = authUser ?? (await signInWithGooglePopup());
      let claims: Record<string, unknown> | null = null;
      try {
        const tokenResult = await signedInUser.getIdTokenResult();
        claims = tokenResult.claims;
      } catch {
        claims = null;
      }
      const clientCheck = evaluateClientDeveloperAccess(signedInUser, null, claims);
      const serverCheck = clientCheck.isDeveloper
        ? clientCheck
        : await verifyDeveloperStatusOnServer(signedInUser);

      if (serverCheck?.isDeveloper) {
        onDeveloperAuthenticated(signedInUser);
        onToast(`Developer Bypass active — welcome, ${signedInUser.displayName || signedInUser.email}`);
        return;
      }

      setError(
        'This account is not configured as a Developer/Admin. Please accept the Terms of Service and Privacy Policy above to continue.'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed before completing.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeclineSignOut = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signOutAccount();
      setAgreedTerms(false);
      onSignedOut();
      onToast('Signed out of CutPulse');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0D12] text-[#F1F5F9]">
      {/* Minimal Top Bar */}
      <header className="flex h-14 items-center justify-between gap-6 border-b border-white/[0.08] bg-[#0B0D12]/95 px-5 sm:px-8">
        <CutPulseLogo variant="navbar" />

        <nav aria-label="Legal policies" className="flex items-center gap-5 text-xs font-medium text-[#94A3B8]">
          <button
            type="button"
            onClick={() => onNavigateLegal('/terms')}
            className="transition-colors hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal('/privacy')}
            className="transition-colors hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onNavigateLegal('/delete-account')}
            className="hidden transition-colors hover:text-white whitespace-nowrap shrink-0 sm:inline cursor-pointer"
          >
            Delete Account
          </button>
        </nav>
      </header>

      {/* Main Responsive Split Container */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-5 py-8 sm:px-8 lg:py-12">
        <div className="grid w-full grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Left Column: Product Overview & Privacy Guarantee */}
          <section className="flex flex-col justify-center space-y-6 lg:col-span-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wide text-[#A3E635]">
                On-Device AI Video Clipper · Works Offline
              </p>
              <h1 className="max-w-xl text-3xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-4xl">
                Turn long videos into viral shorts right on your device
              </h1>
              <p className="max-w-lg text-sm leading-relaxed text-[#94A3B8]">
                Start editing immediately in Offline Guest Studio or sign in with Google to save
                your profile preferences. All clipping, 9:16 reframing, and 30/60 FPS exports stay
                100% private on your device.
              </p>
            </div>

            {/* Instant App Entry CTAs (zero login wall for users & App Store reviewers) */}
            {!authUser && (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onContinueAsGuest(false)}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#A3F01C] px-4 py-2.5 text-sm font-bold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] active:scale-[0.99] cursor-pointer"
                >
                  <Scissors className="h-4 w-4" />
                  <span>Start Editing Now</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onContinueAsGuest(true)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#151A26] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-[#A3F01C]/50 hover:bg-[#1C2333] active:scale-[0.99] cursor-pointer"
                >
                  <Play className="h-4 w-4 text-[#A3F01C]" />
                  <span>Try Demo Video</span>
                </button>
              </div>
            )}

            <div className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
              <div className="flex items-start gap-3.5 py-4">
                <Scissors className="mt-0.5 h-4 w-4 shrink-0 text-[#A3E635]" />
                <div>
                  <h2 className="text-sm font-semibold text-white">100% On-Device Processing</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                    Your videos, AI action/lighting/sound cuts, reframing, animated captions, and
                    batch exports run directly on your device—even offline.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 py-4">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8B5CF6]" />
                <div>
                  <h2 className="text-sm font-semibold text-white">Optional Cloud Account</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                    Sign in only if you want to sync language preferences—your video files never
                    leave your device.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 py-4">
                <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#A3E635]" />
                <div>
                  <h2 className="text-sm font-semibold text-white">30/60 FPS Batch Export</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                    Export multiple vertical or widescreen clips up to 2K at 30 or 60 FPS and
                    capture full-res PNG stills anytime.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span>On-device video engine</span>
              <span aria-hidden="true">·</span>
              <span>Offline ready</span>
              <span aria-hidden="true">·</span>
              <span>Zero cloud media storage</span>
            </div>
          </section>

          {/* Right Column: Mandatory Account & Terms Acceptance Card */}
          <section
            aria-label="Account sign-up and policy acceptance"
            className="flex flex-col justify-between rounded-xl border border-white/12 bg-[#121620] p-6 sm:p-7 lg:col-span-6"
          >
            <div className="space-y-5">
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">
                    {authUser
                      ? 'Accept Terms & Privacy Policy'
                      : authTab === 'signup'
                        ? 'Create Your Account'
                        : 'Sign In to CutPulse'}
                  </h2>
                  <p className="mt-1 text-xs text-[#94A3B8]">
                    {authUser
                      ? `Signed in as ${authUser.email || authUser.displayName}. Accept our policies below to unlock the studio.`
                      : 'Sign up or sign in and accept our policies to access the studio.'}
                  </p>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0B0D12] text-[#A3E635]">
                  <Lock className="h-4 w-4" />
                </div>
              </div>

              {/* Create Account / Sign In Switcher (when signed out) */}
              {!authUser && (
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-2 rounded-lg border border-white/10 bg-[#0B0D12] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signup'}
                    onClick={() => {
                      setAuthTab('signup');
                      setError(null);
                    }}
                    className={`min-h-[38px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      authTab === 'signup'
                        ? 'bg-[#1C2230] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signin'}
                    onClick={() => {
                      setAuthTab('signin');
                      setError(null);
                    }}
                    className={`min-h-[38px] rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      authTab === 'signin'
                        ? 'bg-[#1C2230] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                </div>
              )}

              {/* Signed-In Account Summary (when signed in but policy acceptance still needed) */}
              {authUser && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0B0D12] px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {authUser.photoURL ? (
                      <img
                        src={authUser.photoURL}
                        alt={authUser.displayName || 'Account avatar'}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-full border border-white/15 object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#8B5CF6]/25 text-xs font-bold text-white">
                        {(authUser.displayName || authUser.email || 'C').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        {authUser.displayName || 'CutPulse Creator'}
                      </p>
                      <p className="truncate text-[11px] text-[#94A3B8]">{authUser.email}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeclineSignOut}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-white/10 px-2.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-white/25 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}

              {/* Inline Reviewable Terms & Privacy Policy Summary */}
              <div className="rounded-lg border border-white/10 bg-[#0B0D12]">
                <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPolicyPreviewTab('terms')}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        policyPreviewTab === 'terms'
                          ? 'bg-[#1C2230] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5 text-[#A3E635]" />
                      <span>Terms Summary</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPolicyPreviewTab('privacy')}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        policyPreviewTab === 'privacy'
                          ? 'bg-[#1C2230] text-white'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#8B5CF6]" />
                      <span>Privacy Summary</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateLegal(policyPreviewTab === 'terms' ? '/terms' : '/privacy')
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A3E635] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <span>Read full page</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>

                <div className="max-h-36 overflow-y-auto px-3.5 py-3 text-xs leading-relaxed text-[#CBD5E1] space-y-2">
                  {policyPreviewTab === 'terms' ? (
                    <>
                      <p>
                        <strong className="text-white">1. Account &amp; Agreement:</strong> An
                        account and explicit acceptance of these Terms of Service and Privacy Policy
                        are required to use CutPulse.
                      </p>
                      <p>
                        <strong className="text-white">2. Your Content Ownership:</strong> You keep
                        100% copyright and ownership of all videos, captions, stills, and exported
                        clips. Because media is not stored in our database, please save finished
                        exports to your device.
                      </p>
                      <p>
                        <strong className="text-white">3. Acceptable Use:</strong> Do not process
                        unlawful or copyright-infringing media or attempt to disrupt CutPulse
                        services.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        <strong className="text-white">1. Account-Only Storage:</strong> We save
                        only your Firebase UID, display name, verified email, optional profile photo,
                        preferred language, and terms acceptance status.
                      </p>
                      <p>
                        <strong className="text-white">2. Zero Video Database:</strong> Uploaded
                        videos, timeline cuts, captured PNG stills, and rendered exports are
                        processed locally in your browser and never stored in Firestore.
                      </p>
                      <p>
                        <strong className="text-white">3. Instant Account Deletion:</strong> Delete
                        your account and profile permanently anytime from Profile &amp; Settings or
                        at /delete-account.
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* Mandatory Checkbox */}
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-white/12 bg-[#0E1119] p-3.5 text-xs text-[#CBD5E1] transition-colors hover:border-[#A3E635]/40">
                <input
                  type="checkbox"
                  checked={agreedTerms}
                  onChange={(e) => {
                    setAgreedTerms(e.target.checked);
                    if (e.target.checked) setError(null);
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-white/30 bg-[#0B0D12] accent-[#A3F01C]"
                />
                <span className="leading-relaxed">
                  I have read and accept the{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateLegal('/terms');
                    }}
                    className="font-semibold text-[#A3E635] underline hover:text-[#B8FF2C] cursor-pointer"
                  >
                    Terms of Service
                  </button>{' '}
                  and{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateLegal('/privacy');
                    }}
                    className="font-semibold text-[#A3E635] underline hover:text-[#B8FF2C] cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  .
                </span>
              </label>

              {/* Validation / Auth Error */}
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* Primary Action CTA */}
              <button
                type="button"
                disabled={busy || cooldownSec > 0 || !agreedTerms}
                onClick={handleGoogleContinue}
                className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-lg bg-[#A3F01C] px-4 py-2.5 text-sm font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : authUser ? (
                  <Check className="h-4 w-4" />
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
                    ? 'Verifying account...'
                    : cooldownSec > 0
                      ? `Please wait (${cooldownSec}s)...`
                      : authUser
                        ? 'Accept Policies & Enter Studio'
                        : authTab === 'signup'
                          ? 'Create Account with Google'
                          : 'Sign In with Google'}
                </span>
              </button>

              {!agreedTerms && (
                <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[#94A3B8]">
                  <Sparkles className="h-3.5 w-3.5 text-[#8B5CF6]" />
                  <span>Check the Terms &amp; Privacy box above to continue</span>
                </p>
              )}
              {/* Instant Guest Entry inside the right card too */}
              {!authUser && (
                <button
                  type="button"
                  onClick={() => onContinueAsGuest(false)}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-[#A3F01C]/40 hover:bg-white/[0.08] cursor-pointer"
                >
                  <span>Continue as Guest (Offline Studio)</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#A3F01C]" />
                </button>
              )}
            </div>

            {/* Footer Links & Direct Developer Sign-In */}
            <div className="mt-6 space-y-3 border-t border-white/[0.08] pt-4 text-[11px] text-[#94A3B8]">
              {!authUser && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeveloperDirectSignIn}
                    className="text-[11px] font-medium text-[#64748B] transition-colors hover:text-[#A3E635] cursor-pointer disabled:opacity-50"
                  >
                    Developer / Admin Sign In
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateLegal('/privacy')}
                  className="hover:text-white hover:underline cursor-pointer"
                >
                  Privacy Policy
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigateLegal('/terms')}
                  className="hover:text-white hover:underline cursor-pointer"
                >
                  Terms of Service
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigateLegal('/delete-account')}
                  className="hover:text-white hover:underline cursor-pointer"
                >
                  Account &amp; Data Deletion
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
