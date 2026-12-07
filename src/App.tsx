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
import { formatTime12h } from './lib/format';
import type {
  ActiveView,
  AuthUser,
  CustomerBooking,
  OwnerSetupStatus,
  ServiceItem,
  ShopHoliday,
  ShopSettings,
  StaffMember,
} from './types';

const DEFAULT_SETTINGS: ShopSettings = {
  shopName: 'Alder Barbershop',
  openTime: '09:00',
  closeTime: '20:00',
  cancellationCutoffHours: 2,
  maxReschedules: 2,
};

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('book');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [setupStatus, setSetupStatus] = useState<OwnerSetupStatus | null>(null);
  const [authSheetOpen, setAuthSheetOpen] = useState(false);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [settings, setSettings] = useState<ShopSettings>(DEFAULT_SETTINGS);
  const [holidays, setHolidays] = useState<ShopHoliday[]>([]);
  const [comboDiscountInr, setComboDiscountInr] = useState(30);
  const [loadingServices, setLoadingServices] = useState(true);
  const [rebookPreset, setRebookPreset] = useState<RebookPreset | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoadingServices(true);
    try {
      const res = await api.services();
      setServices(res.services);
      setStaff(res.staff);
      setSettings(res.settings);
      setHolidays(res.holidays);
      setComboDiscountInr(res.comboDiscountInr);
    } catch {
      setServices([]);
    } finally {
      setLoadingServices(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setToken(null);
        setUser(null);
        api
          .adminSetupStatus()
          .then(setSetupStatus)
          .catch(() => setSetupStatus(null));
        return;
      }
      try {
        const idToken = await firebaseUser.getIdToken();
        setToken(idToken);
        const res = await api.me(idToken);
        setUser(res.user);
        setSetupStatus(res.setupStatus);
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

  function handleOwnerClaimed(updatedUser: AuthUser) {
    setUser(updatedUser);
    setSetupStatus((prev) => ({
      ownerConfiguredViaEnv: prev?.ownerConfiguredViaEnv ?? false,
      hasActiveOwner: true,
      canClaimInitialOwner: false,
    }));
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
                staff={staff}
                settings={settings}
                holidays={holidays}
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
                staff={staff}
                settings={settings}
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
                setupStatus={setupStatus}
                onOwnerClaimed={handleOwnerClaimed}
                onSignOut={handleSignOut}
                onServicesChanged={loadCatalog}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/10 bg-black/55 pb-20 text-[#A4A096] backdrop-blur-md md:pb-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="font-display text-sm font-semibold text-[#F4F3EF]">
            {settings.shopName}
          </span>
          <span>
            Open {formatTime12h(settings.openTime)} – {formatTime12h(settings.closeTime)}
          </span>
        </div>
      </footer>

      <AuthSheet open={authSheetOpen} onClose={() => setAuthSheetOpen(false)} />
    </div>
  );
}
