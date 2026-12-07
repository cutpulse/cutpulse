import React, { useEffect, useState } from 'react';
import { X, MessageSquare, Mail, Copy, Check, ShieldCheck } from 'lucide-react';

export type FeedbackCategory = 'Bug Report' | 'Feature Request' | 'General Feedback';

interface FeedbackModalProps {
  open: boolean;
  userEmail?: string | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const CATEGORIES: FeedbackCategory[] = ['Feature Request', 'Bug Report', 'General Feedback'];
const FEEDBACK_EMAIL =
  (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || 'cutpulseapp@gmail.com';

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  userEmail,
  onClose,
  onToast,
}) => {
  const [category, setCategory] = useState<FeedbackCategory>('Feature Request');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const trimmed = message.trim();
  const subject = `[CutPulse · ${category}] User Feedback`;
  const bodyLines = [
    `Category: ${category}`,
    userEmail ? `Account: ${userEmail}` : 'Account: Guest visitor',
    `App URL: ${typeof window !== 'undefined' ? window.location.origin : ''}`,
    '',
    'Message:',
    trimmed,
  ];
  const fullBody = bodyLines.join('\n');
  const mailtoHref = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(fullBody)}`;

  const handleCopyFeedback = async () => {
    if (!trimmed) return;
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${fullBody}`);
      setCopied(true);
      onToast('Feedback copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('Could not copy feedback — please use the email button');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send Feedback or Request Feature"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-white/15 bg-[#121620] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#A3F01C]/15 text-[#A3F01C]">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">Feedback &amp; Feature Request</h2>
              <p className="text-[11px] text-[#94A3B8]">
                Help shape CutPulse — quick, direct, and private
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="rounded-md p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Category Picker */}
          <div>
            <span className="block text-xs font-medium text-[#CBD5E1]">Category</span>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-[#A3F01C] bg-[#A3F01C]/15 text-white'
                        : 'border-white/10 bg-[#0B0D12] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Message Input */}
          <div>
            <label htmlFor="cutpulse-feedback-msg" className="block text-xs font-medium text-[#CBD5E1]">
              Your Message
            </label>
            <textarea
              id="cutpulse-feedback-msg"
              rows={4}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                category === 'Bug Report'
                  ? 'Describe what happened and which browser/device you were using...'
                  : category === 'Feature Request'
                    ? 'What editing tool, export option, or shortcut would help you most?'
                    : 'Share your thoughts about CutPulse...'
              }
              className="mt-1.5 w-full resize-none rounded-lg border border-white/10 bg-[#0B0D12] px-3 py-2.5 text-xs text-white placeholder-[#64748B] focus:border-[#A3F01C] focus:outline-none"
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#64748B]">
              <span>No videos or images are attached or stored in Firebase.</span>
              <span className="font-mono tabular-nums">{message.length}/1000</span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-[#0D1017] p-3 text-[11px] text-[#94A3B8]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A3F01C]" />
            <span>
              Sending opens a pre-filled draft in your email app (to <strong className="text-[#CBD5E1]">{FEEDBACK_EMAIL}</strong>), or you can copy it to paste anywhere.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] bg-[#0E1119] px-5 py-3.5">
          <button
            type="button"
            disabled={!trimmed}
            onClick={handleCopyFeedback}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C28] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-white/25 hover:text-white disabled:opacity-40"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#A3F01C]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Text'}</span>
          </button>

          {trimmed ? (
            <a
              href={mailtoHref}
              onClick={() => {
                onToast('Opened email draft with your feedback');
                setMessage('');
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] transition-colors hover:bg-[#B8FF2C]"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Send via Email</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] opacity-40 cursor-not-allowed"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Send via Email</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
