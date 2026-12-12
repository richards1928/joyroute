import { useEffect, useRef, useState } from 'react';
import { Compass, Map, ShieldCheck } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { CoordinatorView } from './components/CoordinatorView';
import { FamilyTrackingView } from './components/FamilyTrackingView';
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

export function App() {
  const [activeView, setActiveView] = useState<AppView>(getInitialView);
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
  } = useJoyrouteStore();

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
    <div className="min-h-screen bg-[#F8F5EB] text-[#0B2920]">
      {/* Elegant Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#123D2E]/10 bg-[#F8F5EB]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#123D2E] text-[#D6AD55] font-serif font-bold text-lg shadow-sm">
              J
            </div>
            <div>
              <h1 className="font-serif text-lg font-bold tracking-tight text-[#0B2920] leading-none">
                JOYROUTE
              </h1>
              <p className="text-[10px] font-medium text-[#123D2E]/70 mt-0.5">
                One Journey. Many Homes. Endless Joy.
              </p>
            </div>
          </div>

          {/* Primary Role Switcher */}
          <nav className="flex items-center gap-1 rounded-xl bg-[#123D2E]/8 p-1">
            <button
              type="button"
              onClick={() => setActiveView('coordinator')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeView === 'coordinator'
                  ? 'bg-[#123D2E] text-[#F8F5EB] shadow-sm'
                  : 'text-[#123D2E]/80 hover:text-[#0B2920]'
              }`}
            >
              <Compass className="h-3.5 w-3.5 text-[#D6AD55]" />
              <span>Coordinator</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeView === 'admin'
                  ? 'bg-[#123D2E] text-[#F8F5EB] shadow-sm'
                  : 'text-[#123D2E]/80 hover:text-[#0B2920]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#D6AD55]" />
              <span>Admin</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('tracking')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeView === 'tracking'
                  ? 'bg-[#123D2E] text-[#F8F5EB] shadow-sm'
                  : 'text-[#123D2E]/80 hover:text-[#0B2920]'
              }`}
            >
              <Map className="h-3.5 w-3.5 text-[#D6AD55]" />
              <span className="hidden sm:inline">Live Track</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="px-4 pt-5">
        {error && (
          <div
            role="alert"
            className="mx-auto mb-4 flex max-w-5xl items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="shrink-0 text-xs font-semibold text-red-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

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
      </main>
    </div>
  );
}

export default App;
