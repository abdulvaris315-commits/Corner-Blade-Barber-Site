import { motion } from 'motion/react';
import { Calendar, Scissors, SlidersHorizontal } from 'lucide-react';
import type { ActiveView, AuthUser } from '../types';

interface TopBarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveView; label: string; mobileLabel: string }> = [
  { id: 'book', label: 'Book', mobileLabel: 'Book' },
  { id: 'bookings', label: 'My Bookings', mobileLabel: 'Bookings' },
  { id: 'admin', label: 'Admin Panel', mobileLabel: 'Admin' },
];

export function TopBar({
  activeView,
  onSelectView,
  user,
  onOpenAuth,
  onSignOut,
}: TopBarProps) {
  function handleBookClick() {
    if (activeView !== 'book') {
      onSelectView('book');
      setTimeout(() => {
        document.getElementById('booking-catalog')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById('booking-catalog')?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  return (
    <>
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={() => onSelectView('book')}
            className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-[#F4F3EF] whitespace-nowrap shrink-0 cursor-pointer select-none sm:text-xl"
          >
            <span className="h-2 w-2 rounded-full bg-[#C5A059] shadow-[0_0_10px_rgba(197,160,89,0.8)]" aria-hidden="true" />
            Alder Barbershop
          </button>

          <nav className="hidden md:flex items-center gap-7" aria-label="Primary">
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive ? 'text-[#F4F3EF]' : 'text-[#F4F3EF]/60 hover:text-[#F4F3EF]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="nav-underline"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[#C5A059]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleBookClick}
              className="hidden sm:inline-flex items-center rounded-lg bg-[#C5A059] px-3.5 py-2 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#D4B26C] active:scale-[0.98] whitespace-nowrap cursor-pointer"
            >
              Book Appointment
            </button>

            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="rounded-lg border border-white/12 bg-white/[0.05] px-3 py-2 text-xs font-medium text-[#F4F3EF] backdrop-blur-md transition-colors hover:border-[#C5A059]/60 hover:bg-white/[0.09] active:scale-[0.98] whitespace-nowrap cursor-pointer"
                title={`Signed in as ${user.fullName || user.email}`}
              >
                Sign out · {(user.fullName || user.email.split('@')[0]).split(' ')[0]}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-lg border border-[#C5A059]/60 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-[#F4F3EF] backdrop-blur-md transition-colors hover:bg-[#C5A059] hover:text-[#111113] active:scale-[0.98] whitespace-nowrap cursor-pointer"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile bottom tab bar in smoked obsidian glass */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-white/10 bg-[#0A0A0D]/88 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          const Icon =
            item.id === 'book'
              ? Scissors
              : item.id === 'bookings'
                ? Calendar
                : SlidersHorizontal;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive ? 'text-[#C5A059]' : 'text-[#F4F3EF]/60 hover:text-[#F4F3EF]'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-full bg-[#C5A059]" />
              )}
              <Icon className="h-4 w-4" />
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
