import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, MessageCircle, Send, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { HAIR_TYPE_OPTIONS } from '../lib/format';
import type { GenderGroup, HairChatTurn, HairType } from '../types';

interface HairTypeChatbotProps {
  open: boolean;
  onClose: () => void;
  gender: GenderGroup;
  onApplyHairType: (hairType: HairType) => void;
}

interface ThreadMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  detectedHairType?: HairType | 'unknown';
  suggestedCuts?: string[];
  followUpOptions?: string[];
}

const INITIAL_PROMPTS = [
  'My hair dries completely flat and sleek',
  'It forms loose waves and gets frizzy',
  'I have springy curls or tight coils',
  'My hair feels fine and looks thin on top',
];

export function HairTypeChatbot({
  open,
  onClose,
  gender,
  onApplyHairType,
}: HairTypeChatbotProps) {
  const [messages, setMessages] = useState<ThreadMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Not sure about your hair type? Tell me how your hair sits after air-drying without product, and I will match your texture and cuts.',
      followUpOptions: INITIAL_PROMPTS,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, sending, open]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setError(null);
    const history: HairChatTurn[] = messages
      .filter((m) => m.id !== 'welcome')
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: ThreadMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await api.chatHairType({
        message: trimmed,
        gender,
        history,
      });

      const modelMsg: ThreadMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: res.reply,
        detectedHairType: res.detectedHairType,
        suggestedCuts: res.suggestedCuts,
        followUpOptions: res.followUpOptions,
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach the hair-type advisor.');
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  function handleApply(hairType: HairType) {
    onApplyHairType(hairType);
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end justify-end bg-black/65 p-3 sm:p-6 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="hair-chatbot-title"
            className="glass-panel flex h-[540px] max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-black/45 px-5 py-3.5 text-[#F4F3EF]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C5A059]/18 text-[#C5A059]">
                  <MessageCircle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 id="hair-chatbot-title" className="font-display text-sm font-semibold text-[#F4F3EF] truncate">
                    Hair-type advisor
                  </h2>
                  <p className="text-[11px] text-[#A4A096] capitalize">
                    Texture check · {gender}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[#A4A096] hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close hair-type advisor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable message thread */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const detectedOption =
                  msg.detectedHairType && msg.detectedHairType !== 'unknown'
                    ? HAIR_TYPE_OPTIONS.find((h) => h.id === msg.detectedHairType)
                    : null;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isUser
                          ? 'bg-[#C5A059] text-[#111113] font-medium'
                          : 'border border-white/10 bg-white/[0.06] text-[#F4F3EF]'
                      }`}
                    >
                      <p>{msg.text}</p>

                      {detectedOption && (
                        <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#F4F3EF]">
                              Match: {detectedOption.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApply(detectedOption.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#C5A059] px-2.5 py-1 text-[11px] font-semibold text-[#111113] hover:bg-[#D4B26C] cursor-pointer whitespace-nowrap"
                            >
                              <Check className="h-3 w-3" />
                              Filter by {detectedOption.shortLabel}
                            </button>
                          </div>
                          {msg.suggestedCuts && msg.suggestedCuts.length > 0 && (
                            <p className="text-[11px] text-[#C8C4BA]">
                              Suggested cuts: {msg.suggestedCuts.join(' · ')}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {!isUser && msg.followUpOptions && msg.followUpOptions.length > 0 && (
                      <div className="mt-2 flex max-w-[92%] flex-wrap gap-1.5">
                        {msg.followUpOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            disabled={sending}
                            onClick={() => sendMessage(opt)}
                            className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-left text-[11px] font-medium text-[#D6D3CB] transition-colors hover:border-[#C5A059]/60 hover:text-white disabled:opacity-50 cursor-pointer"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-start">
                  <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-xs text-[#A4A096]">
                    Analyzing hair texture...
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="px-1 text-xs font-medium text-rose-400">
                  {error}
                </p>
              )}
            </div>

            {/* Input composer */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-t border-white/10 bg-black/45 px-3.5 py-3"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Describe your hair when air-dried..."
                maxLength={600}
                className="glass-input min-h-[40px] flex-1 rounded-lg px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#C5A059] text-[#111113] transition-colors hover:bg-[#D4B26C] disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
