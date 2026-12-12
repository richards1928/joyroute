import { useEffect, useRef, useState } from 'react';
import { Compass, Map, ShieldCheck } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { CoordinatorView } from './components/CoordinatorView';
import { FamilyTrackingView } from './components/FamilyTrackingView';
import { useJoyrouteStore } from './hooks/useJoyrouteStore';
import type { AppView } from './types/joyroute';

function getInitialView(): AppView {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'admin' || view === 'tracking' || view === 'coordinator') {
    return view;
  }
  return 'coordinator';
}

export function App() {
  const [activeView, setActiveView] = useState<AppView>(getInitialView);
  const watchIdRef = useRef<number | null>(null);

  const {
    activeEvent,
    eventStops,
    completedStops,
    currentDestination,
    nextDestination,
    gpsLocation,
    markCurrentCompleted,
    undoStopCompleted,
    addFamilyStop,
    updateFamilyStop,
    deleteFamilyStop,
    moveStopOrder,
    createCarolEvent,
    updateGpsLocation,
  } = useJoyrouteStore();

  // Lead vehicle live GPS sharing
  const handleToggleGpsSharing = () => {
    if (gpsLocation.isSharing) {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      void updateGpsLocation(gpsLocation.latitude, gpsLocation.longitude, false);
      return;
    }

    if ('geolocation' in navigator) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          void updateGpsLocation(pos.coords.latitude, pos.coords.longitude, true);
        },
        () => {
          // Fallback to current destination or KPHB center if browser blocks GPS
          const lat = currentDestination?.latitude ?? 17.4933;
          const lng = currentDestination?.longitude ?? 78.3972;
          void updateGpsLocation(lat, lng, true);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    } else {
      const lat = currentDestination?.latitude ?? 17.4933;
      const lng = currentDestination?.longitude ?? 78.3972;
      void updateGpsLocation(lat, lng, true);
    }
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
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
        {activeView === 'coordinator' && (
          <CoordinatorView
            event={activeEvent}
            stops={eventStops}
            currentDestination={currentDestination}
            nextDestination={nextDestination}
            completedStops={completedStops}
            gpsLocation={gpsLocation}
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
          />
        )}
      </main>
    </div>
  );
}

export default App;
