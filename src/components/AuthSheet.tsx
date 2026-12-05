import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { signInWithPopup } from 'firebase/auth';
import { X } from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';

interface AuthSheetProps {
  open: boolean;
  onClose: () => void;
}

export function AuthSheet({ open, onClose }: AuthSheetProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="glass-panel w-full max-w-sm overflow-hidden rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-dialog-title"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 bg-black/45 px-6 py-4 text-[#F4F3EF]">
              <div>
                <h2 id="auth-dialog-title" className="font-display text-lg font-semibold">
                  Sign in with Google
                </h2>
                <p className="mt-0.5 text-xs text-[#A4A096]">
                  Private bookings, ratings & 45-day reminders
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[#A4A096] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                aria-label="Close sign in dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6">
              <p className="text-sm text-[#A4A096]">
                Continue with your Google account to confirm slots, rate haircuts, and manage your private booking history. Tokens stay strictly in memory.
              </p>

              {error && (
                <p role="alert" className="mt-4 text-xs font-medium text-rose-400">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="mt-5 flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg bg-[#C5A059] px-4 py-3 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Signing in...' : 'Continue with Google'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
