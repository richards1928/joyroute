import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Compass, Map, ShieldCheck } from 'lucide-react';
// Each screen is its own chunk, fetched when first opened (families never download Admin).
const AdminView = lazy(() =>
  import('./components/AdminView').then((m) => ({ default: m.AdminView }))
);
const CoordinatorView = lazy(() =>
  import('./components/CoordinatorView').then((m) => ({ default: m.CoordinatorView }))
);
const FamilyTrackingView = lazy(() =>
  import('./components/FamilyTrackingView').then((m) => ({ default: m.FamilyTrackingView }))
);
import { useJoyrouteStore } from './hooks/useJoyrouteStore';
import { isSupabaseConfigured } from './lib/supabase';
import type { AppView } from './types/joyroute';

function getInitialView(): AppView {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'admin' || view === 'tracking' || view === 'coordinator') {
    return view;
  }
  return 'coordinator';
}

const GPS_SEND_INTERVAL_MS = 5000;

// Families refresh faster than staff screens so the carol car moves sooner.
const FAMILY_TRACKING_POLL_MS = 10000;
const STAFF_POLL_MS = 15000;

export function App() {
  const [activeView, setActiveView] = useState<AppView>(getInitialView);
  // Opened from the shared family link (?view=tracking): show only the family page,
  // without the Coordinator / Admin / Live Track switcher. Staff screens are reached
  // through their own links (?view=coordinator, ?view=admin or the plain URL).
  const [isFamilyLink] = useState(() => getInitialView() === 'tracking');
  const watchIdRef = useRef<number | null>(null);
  const lastSentRef = useRef(0);
  const lastPositionRef = useRef<{ lat: number; lng: number } | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const [isSharingHere, setIsSharingHere] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const {
    activeEvent,
    hasRealEvent,
    eventStops,
    completedStops,
    currentDestination,
    nextDestination,
    gpsLocation,
    isLoading,
    isAdmin,
    error,
    syncError,
    lastSyncedAt,
    trackingPasscode,
    clearError,
    verifyTrackingPasscode,
    forgetTrackingPasscode,
    markCurrentCompleted,
    undoStopCompleted,
    addFamilyStop,
    updateFamilyStop,
    deleteFamilyStop,
    moveStopOrder,
    createCarolEvent,
    updateGpsLocation,
  } = useJoyrouteStore({
    pollIntervalMs: activeView === 'tracking' ? FAMILY_TRACKING_POLL_MS : STAFF_POLL_MS,
  });

  // Always call the latest updateGpsLocation from inside the long-lived GPS watch.
  const updateGpsRef = useRef(updateGpsLocation);
  useEffect(() => {
    updateGpsRef.current = updateGpsLocation;
  }, [updateGpsLocation]);

  const releaseWakeLock = () => {
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
  };

  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Not supported or refused: the coordinator must keep the screen on manually.
    }
  };

  const stopGpsSharing = (reason?: string) => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
    setIsSharingHere(false);
    releaseWakeLock();
    if (reason) setGpsError(reason);
    // Tell families the broadcast stopped, at the last REAL position (never a fake one).
    const last = lastPositionRef.current;
    if (last) {
      void updateGpsRef.current(last.lat, last.lng, false);
    }
    lastPositionRef.current = null;
    lastSentRef.current = 0;
  };

  // Lead vehicle live GPS sharing. Only real device positions are ever broadcast.
  const handleToggleGpsSharing = () => {
    if (isSharingHere) {
      stopGpsSharing();
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsError('This browser cannot share location. Use Chrome or Safari on the lead phone.');
      return;
    }

    setGpsError(null);
    setIsSharingHere(true);
    void requestWakeLock();

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        lastPositionRef.current = { lat, lng };
        const now = Date.now();
        if (now - lastSentRef.current < GPS_SEND_INTERVAL_MS) return;
        lastSentRef.current = now;
        void updateGpsRef.current(lat, lng, true);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          stopGpsSharing(
            'Location permission is blocked. Allow location for this site in the browser settings, then tap Share GPS again.'
          );
        } else {
          // POSITION_UNAVAILABLE / TIMEOUT: keep watching; families see the last real update time.
          setGpsError('Waiting for a GPS signal… keep this screen open.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  };

  // Phones drop the wake lock when the page is hidden; take it again on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && watchIdRef.current !== null) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      releaseWakeLock();
    };
  }, []);

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#F8F5EB] text-[#0B2920]">
      {isFamilyLink ? (
        <header className="pt-safe border-b border-[#D6AD55]/30 bg-[#0B2920]">
          <div className="px-safe mx-auto flex max-w-3xl items-center gap-3 py-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D6AD55]/50 bg-[#123D2E] font-serif text-xl font-bold text-[#D6AD55]">
              J
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-xl font-bold leading-none tracking-[0.08em] text-[#F8F5EB]">
                JOYROUTE
              </h1>
              <p className="mt-1 truncate text-xs font-medium text-[#D6AD55]/90">
                One Journey. Many Homes. Endless Joy.
              </p>
            </div>
          </div>
        </header>
      ) : (
      /* Elegant Top Header (logo row + full-width tab bar on phones; one row from sm up) */
      <header className="header-sticky pt-safe sticky top-0 z-30 border-b border-[#123D2E]/10 bg-[#F8F5EB]/95 backdrop-blur">
        <div className="px-safe mx-auto flex max-w-5xl flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:py-3 short:flex-row short:items-center short:justify-between short:py-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#123D2E] text-[#D6AD55] font-serif font-bold text-lg shadow-sm">
              J
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-lg font-bold tracking-tight text-[#0B2920] leading-none">
                JOYROUTE
              </h1>
              <p className="mt-0.5 truncate text-[10px] font-medium text-[#123D2E]/70 short:hidden">
                One Journey. Many Homes. Endless Joy.
              </p>
            </div>
          </div>

          {/* Primary Role Switcher */}
          <nav
            aria-label="JOYROUTE sections"
            className="grid grid-cols-3 gap-1 rounded-xl bg-[#123D2E]/8 p-1 sm:flex sm:items-center short:flex short:items-center"
          >
            {(
              [
                { view: 'coordinator', label: 'Coordinator', Icon: Compass },
                { view: 'admin', label: 'Admin', Icon: ShieldCheck },
                { view: 'tracking', label: 'Live Track', Icon: Map },
              ] as const
            ).map(({ view, label, Icon }) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-current={activeView === view ? 'page' : undefined}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-semibold transition sm:min-h-11 sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs short:min-h-11 short:flex-row short:gap-1.5 short:px-3 ${
                  activeView === view
                    ? 'bg-[#123D2E] text-[#F8F5EB] shadow-sm'
                    : 'text-[#123D2E]/80 hover:text-[#0B2920]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[#D6AD55] sm:h-3.5 sm:w-3.5" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>
      )}

      {/* Main Content */}
      <main className="px-safe pt-4 sm:pt-5">
        {error && (
          <div
            role="alert"
            className="mx-auto mb-4 flex max-w-5xl items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="-my-2 -mr-2 min-h-11 shrink-0 rounded-lg px-2 text-xs font-semibold text-red-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <Suspense
          fallback={
            <p role="status" className="py-16 text-center text-sm text-[#123D2E]/60">
              Loading…
            </p>
          }
        >
        {activeView === 'coordinator' && (
          <CoordinatorView
            event={activeEvent}
            stops={eventStops}
            currentDestination={currentDestination}
            nextDestination={nextDestination}
            completedStops={completedStops}
            gpsLocation={gpsLocation}
            isSharingHere={isSharingHere}
            gpsError={gpsError}
            isLoading={isLoading}
            canManage={!isSupabaseConfigured || isAdmin}
            hasRealEvent={!isSupabaseConfigured || hasRealEvent}
            syncError={syncError}
            lastSyncedAt={lastSyncedAt}
            onOpenAdmin={() => setActiveView('admin')}
            onMarkCompleted={markCurrentCompleted}
            onUndoCompleted={undoStopCompleted}
            onToggleGpsSharing={handleToggleGpsSharing}
          />
        )}

        {activeView === 'admin' && (
          <AdminView
            event={activeEvent}
            stops={eventStops}
            currentDestination={currentDestination}
            gpsLocation={gpsLocation}
            onAddFamily={addFamilyStop}
            onUpdateFamily={updateFamilyStop}
            onDeleteFamily={deleteFamilyStop}
            onMoveOrder={moveStopOrder}
            onCreateEvent={createCarolEvent}
          />
        )}

        {activeView === 'tracking' && (
          <FamilyTrackingView
            event={activeEvent}
            stops={eventStops}
            currentDestination={currentDestination}
            completedStops={completedStops}
            gpsLocation={gpsLocation}
            isLoading={isLoading}
            isVerified={isAdmin || Boolean(trackingPasscode)}
            isAdmin={isAdmin}
            syncError={syncError}
            lastSyncedAt={lastSyncedAt}
            onVerifyPasscode={verifyTrackingPasscode}
            onForgetPasscode={forgetTrackingPasscode}
          />
        )}
        </Suspense>
      </main>
    </div>
  );
}

export default App;
