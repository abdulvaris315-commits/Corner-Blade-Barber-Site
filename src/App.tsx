import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { onAuthStateChanged, signOut as firebaseSignOut } from 'firebase/auth';
import { AuthSheet } from './components/AuthSheet';
import { CustomerBookingView, type RebookPreset } from './components/CustomerBookingView';
import { MyBookingsView } from './components/MyBookingsView';
import { OwnerConsoleView } from './components/OwnerConsoleView';
import { TopBar } from './components/TopBar';
import { api } from './lib/api';
import { auth } from './lib/firebase';
import type { ActiveView, AuthUser, CustomerBooking, ServiceItem } from './types';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('book');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authSheetOpen, setAuthSheetOpen] = useState(false);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [comboDiscountInr, setComboDiscountInr] = useState(30);
  const [loadingServices, setLoadingServices] = useState(true);
  const [rebookPreset, setRebookPreset] = useState<RebookPreset | null>(null);

  const loadServices = useCallback(async () => {
    setLoadingServices(true);
    try {
      const res = await api.services();
      setServices(res.services);
      setComboDiscountInr(res.comboDiscountInr);
    } catch {
      setServices([]);
    } finally {
      setLoadingServices(false);
    }
  }, []);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setToken(null);
        setUser(null);
        return;
      }
      try {
        const idToken = await firebaseUser.getIdToken();
        setToken(idToken);
        const res = await api.me(idToken);
        setUser(res.user);
      } catch {
        setToken(null);
        setUser(null);
      }
    });
    return unsubscribe;
  }, []);

  async function handleSignOut() {
    await firebaseSignOut(auth).catch(() => undefined);
    setToken(null);
    setUser(null);
  }

  function handleRepeatPreviousCut(booking: CustomerBooking) {
    setRebookPreset({
      mode: 'repeat',
      serviceId: booking.serviceId,
      addonServiceId: booking.addonServiceId,
      nonce: Date.now(),
    });
    setActiveView('book');
  }

  function handleTryNewCut() {
    setRebookPreset({
      mode: 'new',
      nonce: Date.now(),
    });
    setActiveView('book');
  }

  return (
    <div className="relative flex min-h-screen flex-col text-[#F4F3EF]">
      <div className="obsidian-ambient" aria-hidden="true">
        <div className="obsidian-blob obsidian-blob-1" />
        <div className="obsidian-blob obsidian-blob-2" />
      </div>

      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        user={user}
        onOpenAuth={() => setAuthSheetOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="w-full flex-1 pb-28 md:pb-14">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeView === 'book' && (
              <CustomerBookingView
                services={services}
                comboDiscountInr={comboDiscountInr}
                loadingServices={loadingServices}
                user={user}
                token={token}
                rebookPreset={rebookPreset}
                onConsumeRebookPreset={() => setRebookPreset(null)}
                onRequireAuth={() => setAuthSheetOpen(true)}
                onBookingCreated={() => undefined}
              />
            )}

            {activeView === 'bookings' && (
              <MyBookingsView
                user={user}
                token={token}
                onRequireAuth={() => setAuthSheetOpen(true)}
                onGoToBook={() => setActiveView('book')}
                onRepeatPreviousCut={handleRepeatPreviousCut}
                onTryNewCut={handleTryNewCut}
              />
            )}

            {activeView === 'admin' && (
              <OwnerConsoleView
                user={user}
                token={token}
                onSignOut={handleSignOut}
                onServicesChanged={loadServices}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/10 bg-black/55 pb-20 text-[#A4A096] backdrop-blur-md md:pb-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="font-display text-sm font-semibold text-[#F4F3EF]">
            Alder Barbershop
          </span>
          <span>Open daily 9:00 AM – 8:00 PM · Server-verified INR rates · 45-day reminders</span>
        </div>
      </footer>

      <AuthSheet open={authSheetOpen} onClose={() => setAuthSheetOpen(false)} />
    </div>
  );
}
