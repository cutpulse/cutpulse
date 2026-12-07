import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { CutPulseLogo } from './CutPulseLogo';
import { deleteAccountAndProfile, signInWithGooglePopup } from '../firebase';
import { AUTH_COOLDOWN_MS } from '../utils/guardrails';

export type LegalRoute = '/privacy' | '/terms' | '/delete-account';

interface LegalCompliancePagesProps {
  route: LegalRoute;
  currentUser: User | null;
  hasStudioAccess?: boolean;
  onNavigate: (path: string) => void;
  onAccountDeleted: () => void;
}

const LAST_UPDATED = 'December 4, 2026';
const SUPPORT_EMAIL =
  (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || 'cutpulseapp@gmail.com';

export const LegalCompliancePages: React.FC<LegalCompliancePagesProps> = ({
  route,
  currentUser,
  hasStudioAccess = false,
  onNavigate,
  onAccountDeleted,
}) => {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Non-app deletion request form (for users without direct app access)
  const [requestEmail, setRequestEmail] = useState('');
  const [requestNotes, setRequestNotes] = useState('');
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const lastActionRef = useRef<number>(0);

  const handleWebSignInAndDelete = async () => {
    if (isDeleting) return;
    if (Date.now() - lastActionRef.current < AUTH_COOLDOWN_MS) {
      setDeleteError('Please wait a couple seconds before trying again.');
      return;
    }
    lastActionRef.current = Date.now();
    setDeleteError(null);
    setDeleteSuccess(null);
    setIsDeleting(true);
    try {
      if (!currentUser) {
        await signInWithGooglePopup();
      }
      await deleteAccountAndProfile();
      setConfirmDeleteOpen(false);
      setDeleteSuccess(
        'Your CutPulse account and Firestore profile document have been permanently deleted, and you have been signed out.'
      );
      onAccountDeleted();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to complete account deletion right now.';
      setDeleteError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmitRequestForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestEmail.trim()) return;
    if (Date.now() - lastActionRef.current < AUTH_COOLDOWN_MS) return;
    lastActionRef.current = Date.now();
    setRequestSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[#0B0D12] text-[#F1F5F9]">
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0B0D12]/95 px-6 backdrop-blur">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A3F01C]"
          aria-label="Return to CutPulse Studio"
        >
          <CutPulseLogo variant="navbar" />
        </button>

        <nav className="flex items-center gap-5 text-xs font-medium">
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className={`transition-colors ${
              route === '/privacy' ? 'text-[#A3F01C]' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className={`transition-colors ${
              route === '/terms' ? 'text-[#A3F01C]' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/delete-account')}
            className={`transition-colors ${
              route === '/delete-account' ? 'text-[#A3F01C]' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Delete Account
          </button>
        </nav>

        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#141822] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-white/25 whitespace-nowrap cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{hasStudioAccess ? 'Back to Studio' : 'Back to Sign In'}</span>
        </button>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        {route === '/privacy' && (
          <article className="space-y-8">
            <header className="border-b border-white/[0.08] pb-6">
              <div className="flex items-center gap-2 text-xs font-medium text-[#A3F01C]">
                <ShieldCheck className="h-4 w-4" />
                <span>CutPulse Privacy & Data Safety</span>
              </div>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Privacy Policy</h1>
              <p className="mt-2 text-xs text-[#94A3B8]">
                App Name: <strong className="text-[#E2E8F0]">CutPulse</strong> · Effective Date:{' '}
                {LAST_UPDATED}
              </p>
            </header>

            <section className="rounded-xl border border-[#A3F01C]/25 bg-[#121722] p-5 space-y-2">
              <h2 className="text-sm font-semibold text-white">
                Account-Only Storage Guarantee (No Video Database)
              </h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                CutPulse uses <strong className="text-white">Firebase Authentication</strong> and{' '}
                <strong className="text-white">Cloud Firestore</strong> to store{' '}
                <strong className="text-white">only basic user account profile details</strong>{' '}
                (such as your display name, email address, optional profile photo URL, and preferred
                interface language).{' '}
                <strong className="text-[#A3F01C]">
                  Your uploaded videos, timeline edits, captured still frames, and exported MP4/MP3
                  files are processed locally and temporarily and are NEVER stored in our database.
                </strong>
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">1. Information We Collect</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                Creating a CutPulse account and accepting our Terms of Service and Privacy Policy
                are required before using the studio. We collect and store only the minimum account
                information needed to authenticate you and keep your preferences:
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#CBD5E1]">
                <li>Firebase Authentication unique user identifier (UID)</li>
                <li>Email address and display name provided by your sign-in account</li>
                <li>Optional profile photo URL (if provided by Google Sign-In)</li>
                <li>Preferred interface language and Terms acceptance record</li>
              </ul>
              <p className="text-sm leading-relaxed text-[#94A3B8]">
                Your video projects and exports are processed locally in your browser without
                storing media history in the cloud. We do not sell your personal information or
                share it with data brokers.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                2. Video & Audio Processing (Zero Permanent Storage)
              </h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                Videos and background audio files you import into CutPulse are handled strictly for
                real-time editing, AI clip detection, and rendering your requested export:
              </p>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#CBD5E1]">
                <li>
                  Preview playback, framing, color adjustments, and still frame captures run locally
                  inside your browser session.
                </li>
                <li>
                  When you run AI highlight detection or server-assisted FFmpeg MP4/MP3 encoding,
                  media files are held only in ephemeral temporary memory/scratch files and are
                  automatically purged shortly after processing completes.
                </li>
                <li>
                  CutPulse never writes your uploaded videos, clip exports, captions, or audio files
                  into Cloud Firestore or any permanent media archive.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">3. Minimal Media Permissions</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                CutPulse respects minimal device access. Importing a video or music track always
                uses your device&apos;s standard system file/media picker so you explicitly choose
                the exact file to edit—we never request broad background storage access. Saving a
                file to your device is triggered only when you actively export or download a video,
                audio track, subtitle file, or still frame.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">4. Data Security & Isolation</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                All traffic uses HTTPS encryption in transit. Cloud Firestore security rules enforce
                strict user ownership so only your authenticated account can read, update, or delete
                your profile document.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                5. Account & Data Deletion Rights
              </h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                You can permanently delete your CutPulse account and Firestore profile at any time
                from inside the app via{' '}
                <strong className="text-white">Profile / Settings → Delete Account</strong>, or from
                the web without opening the editor on our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/delete-account')}
                  className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                >
                  Account & Data Deletion page
                </button>
                .
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">5. Contact &amp; Privacy Support</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                For privacy questions, support, or data deletion inquiries, contact the CutPulse
                developer team at{' '}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                >
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {route === '/terms' && (
          <article className="space-y-8">
            <header className="border-b border-white/[0.08] pb-6">
              <div className="flex items-center gap-2 text-xs font-medium text-[#A3F01C]">
                <FileText className="h-4 w-4" />
                <span>CutPulse Legal</span>
              </div>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
                Terms of Service
              </h1>
              <p className="mt-2 text-xs text-[#94A3B8]">
                App Name: <strong className="text-[#E2E8F0]">CutPulse</strong> · Effective Date:{' '}
                {LAST_UPDATED}
              </p>
            </header>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">1. Acceptance of Terms</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                By creating an account or using CutPulse, you agree to these Terms of Service and
                our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/privacy')}
                  className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                >
                  Privacy Policy
                </button>
                . If you do not agree, do not create an account or use the service.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                2. Your Content & Ownership
              </h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                You retain 100% ownership and copyright over every video, audio track, caption, and
                exported clip you create with CutPulse. Because CutPulse does not store your media
                files in any permanent database, you are solely responsible for saving your exported
                files to your own device.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">3. Acceptable Use</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                You agree not to upload, process, or export content that violates applicable laws,
                infringes third-party intellectual property rights, or attempts to abuse or disrupt
                CutPulse&apos;s editing and encoding infrastructure.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">4. Accounts & Termination</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                Your CutPulse account stores only basic profile information (display name, email,
                and language preference). You may delete your account and associated profile data at
                any time inside the app or via our{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/delete-account')}
                  className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                >
                  Account Deletion page
                </button>
                .
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">5. Service Availability</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                CutPulse is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis.
                We strive for fast, reliable video editing and exporting, and may update features
                periodically to improve quality and security.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">6. Support &amp; Contact</h2>
              <p className="text-sm leading-relaxed text-[#CBD5E1]">
                Questions about these Terms or your CutPulse account? Email us at{' '}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                >
                  {SUPPORT_EMAIL}
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {route === '/delete-account' && (
          <article className="space-y-8">
            <header className="border-b border-white/[0.08] pb-6">
              <div className="flex items-center gap-2 text-xs font-medium text-red-400">
                <Trash2 className="h-4 w-4" />
                <span>CutPulse Account & Data Deletion</span>
              </div>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
                Delete Your CutPulse Account & Data
              </h1>
              <p className="mt-2 text-sm text-[#94A3B8]">
                Official account and data deletion instructions and self-service web deletion for{' '}
                <strong className="text-white">CutPulse</strong>.
              </p>
            </header>

            {/* What Gets Deleted */}
            <section className="rounded-xl border border-white/10 bg-[#121620] p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white">
                What data is deleted when you delete your CutPulse account?
              </h2>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#CBD5E1]">
                <li>
                  <strong className="text-white">Immediately Deleted:</strong> Your Cloud Firestore
                  account profile document (display name, email address, optional photo URL,
                  preferred language, and terms record) and your Firebase Authentication user
                  account.
                </li>
                <li>
                  <strong className="text-white">Not Stored / Zero Retention:</strong> Uploaded
                  videos, timeline cuts, still frames, and exported MP4/MP3 files are never saved in
                  our database and expire automatically from temporary processing memory.
                </li>
              </ul>
            </section>

            {/* Option 1: In-App Deletion */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-white">
                Option 1: Delete Directly Inside the CutPulse App
              </h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-[#CBD5E1]">
                <li>Open CutPulse and sign in to your account.</li>
                <li>
                  Tap your <strong className="text-white">Profile / Account</strong> button in the
                  top-right header to open <strong className="text-white">Profile & Settings</strong>.
                </li>
                <li>
                  Click <strong className="text-red-300">Delete Account</strong> and confirm in the
                  security dialog.
                </li>
                <li>
                  CutPulse immediately removes your Firestore profile first, deletes your Firebase
                  Authentication credentials (prompting to re-verify your sign-in if required), and
                  signs you out cleanly.
                </li>
              </ol>
            </section>

            {/* Option 2: Self-Service Web Deletion right on this page */}
            <section className="rounded-xl border border-red-500/30 bg-[#15121A] p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Option 2: Instant Web Account Deletion (No App Required)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
                    Already uninstalled the app? Verify your Google account below to permanently
                    erase your CutPulse profile and authentication record immediately.
                  </p>
                </div>
              </div>

              {deleteSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-[#A3F01C]/40 bg-[#A3F01C]/10 p-3 text-xs text-[#E2E8F0]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#A3F01C]" />
                  <span>{deleteSuccess}</span>
                </div>
              )}

              {deleteError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{deleteError}</span>
                </div>
              )}

              {!confirmDeleteOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteSuccess(null);
                    setConfirmDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-500/50 bg-red-500/15 px-4 py-2 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {currentUser
                      ? `Delete Account (${currentUser.email || currentUser.displayName})`
                      : 'Sign In & Permanently Delete My CutPulse Account'}
                  </span>
                </button>
              ) : (
                <div className="rounded-lg border border-red-500/40 bg-[#0D0F16] p-4 space-y-3">
                  <p className="text-xs font-medium text-white">
                    Are you sure you want to permanently delete your CutPulse account? This action
                    cannot be undone.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleWebSignInAndDelete}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      <span>{isDeleting ? 'Deleting Account...' : 'Confirm Permanent Deletion'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="rounded-lg border border-white/15 bg-[#171C28] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Option 3: Manual Request Form if user cannot sign in */}
            <section className="rounded-xl border border-white/10 bg-[#121620] p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-white">
                  Option 3: Submit a Deletion Request Without Signing In
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  If you no longer have access to your sign-in method, submit the account email
                  below or email{' '}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('CutPulse Account Deletion Request')}`}
                    className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                  >
                    {SUPPORT_EMAIL}
                  </a>{' '}
                  to request manual deletion.
                </p>
              </div>

              {requestSubmitted ? (
                <div className="flex items-start gap-2 rounded-lg border border-[#A3F01C]/35 bg-[#A3F01C]/10 p-3.5 text-xs text-[#E2E8F0]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#A3F01C]" />
                  <span>
                    Your CutPulse account deletion request for{' '}
                    <strong className="text-white">{requestEmail}</strong> has been prepared. You
                    can also email{' '}
                    <a
                      href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`CutPulse Account Deletion: ${requestEmail}`)}&body=${encodeURIComponent(requestNotes || `Please delete the CutPulse account associated with ${requestEmail}.`)}`}
                      className="font-medium text-[#A3F01C] underline hover:text-[#B8FF2C]"
                    >
                      {SUPPORT_EMAIL}
                    </a>{' '}
                    directly or use Option 2 above for immediate automated deletion.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSubmitRequestForm} className="space-y-3">
                  <div>
                    <label
                      htmlFor="delete-req-email"
                      className="block text-xs font-medium text-[#CBD5E1]"
                    >
                      Account Email Address
                    </label>
                    <input
                      id="delete-req-email"
                      type="email"
                      required
                      value={requestEmail}
                      onChange={(e) => setRequestEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="delete-req-notes"
                      className="block text-xs font-medium text-[#CBD5E1]"
                    >
                      Additional Details (Optional)
                    </label>
                    <textarea
                      id="delete-req-notes"
                      rows={2}
                      value={requestNotes}
                      onChange={(e) => setRequestNotes(e.target.value)}
                      placeholder="Optional note about your CutPulse account..."
                      className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg border border-white/15 bg-[#1B2232] px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-[#A3F01C]/50 hover:text-[#A3F01C]"
                  >
                    Submit Deletion Request
                  </button>
                </form>
              )}
            </section>
          </article>
        )}
      </main>
    </div>
  );
};
