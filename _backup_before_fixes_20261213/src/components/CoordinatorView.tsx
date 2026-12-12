import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MapPin,
  Navigation,
  Radio,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { getGoogleMapsDirectionsUrl } from '../lib/geocoding';
import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';
import { RouteMap } from './RouteMap';

interface CoordinatorViewProps {
  event: CarolEvent;
  stops: FamilyStop[];
  currentDestination: FamilyStop | null;
  nextDestination: FamilyStop | null;
  completedStops: FamilyStop[];
  gpsLocation: LiveGpsLocation;
  onMarkCompleted: () => void;
  onUndoCompleted: (stopId: string) => void;
  onToggleGpsSharing: () => void;
}

export function CoordinatorView({
  event,
  stops,
  currentDestination,
  nextDestination,
  completedStops,
  gpsLocation,
  onMarkCompleted,
  onUndoCompleted,
  onToggleGpsSharing,
}: CoordinatorViewProps) {
  const [showMap, setShowMap] = useState(false);
  const [showCompletedList, setShowCompletedList] = useState(false);

  const totalStops = stops.length;
  const completedCount = completedStops.length;
  const progressPercent = totalStops > 0 ? Math.round((completedCount / totalStops) * 100) : 0;

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-12">
      {/* Route Progress Header Card */}
      <section className="rounded-2xl bg-[#123D2E] p-5 text-[#F8F5EB] shadow-md border border-[#D6AD55]/25">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D6AD55]">
              {event.churchName}
            </p>
            <h2 className="mt-1 font-serif text-xl font-semibold text-[#F8F5EB]">
              {event.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onToggleGpsSharing}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              gpsLocation.isSharing
                ? 'bg-[#D6AD55] text-[#0B2920] shadow-sm'
                : 'bg-[#0B2920] text-[#F8F5EB]/85 border border-[#F8F5EB]/20 hover:border-[#D6AD55]/50'
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${gpsLocation.isSharing ? 'animate-pulse' : ''}`} />
            {gpsLocation.isSharing ? 'GPS Live' : 'Share GPS'}
          </button>
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs text-[#F8F5EB]/80">
            <span>
              Route Progress: <strong className="text-[#F8F5EB]">{completedCount}</strong> of{' '}
              <strong className="text-[#F8F5EB]">{totalStops}</strong> houses
            </span>
            <span className="font-semibold text-[#D6AD55]">{progressPercent}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#0B2920]">
            <div
              className="h-full rounded-full bg-[#D6AD55] transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </section>

      {/* CURRENT DESTINATION */}
      {currentDestination ? (
        <section className="rounded-3xl bg-white p-6 shadow-lg border-2 border-[#D6AD55]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#123D2E] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#D6AD55]">
              <MapPin className="h-3.5 w-3.5" />
              Current Destination • Stop #{currentDestination.visitOrder}
            </span>
            <span className="text-xs font-medium text-[#123D2E]/60">
              {totalStops - completedCount} remaining
            </span>
          </div>

          <h1 className="mt-4 font-serif text-2xl sm:text-3xl font-bold text-[#0B2920] leading-tight">
            {currentDestination.familyName}
          </h1>

          <p className="mt-2.5 text-base text-[#123D2E]/85 leading-relaxed">
            {currentDestination.address}
          </p>

          {currentDestination.notes && (
            <p className="mt-2 rounded-xl bg-[#F8F5EB] px-3.5 py-2 text-xs font-medium text-[#123D2E]">
              Note: {currentDestination.notes}
            </p>
          )}

          <div className="mt-6 grid grid-cols-1 gap-3">
            <a
              href={getGoogleMapsDirectionsUrl(
                currentDestination.latitude,
                currentDestination.longitude
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#123D2E] px-5 py-4 text-base font-bold text-[#F8F5EB] shadow-md transition hover:bg-[#0B2920] active:scale-[0.99]"
            >
              <Navigation className="h-5 w-5 text-[#D6AD55]" />
              Navigate in Google Maps
            </a>

            <button
              type="button"
              onClick={onMarkCompleted}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#D6AD55] px-5 py-4 text-base font-bold text-[#0B2920] shadow-md transition hover:brightness-105 active:scale-[0.99]"
            >
              <CheckCircle2 className="h-5 w-5" />
              MARK AS COMPLETED
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl bg-white p-8 text-center shadow-lg border-2 border-[#D6AD55]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
            <Sparkles className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-serif text-2xl font-bold text-[#0B2920]">
            All Houses Completed!
          </h2>
          <p className="mt-2 text-sm text-[#123D2E]/75">
            Merry Christmas! Every family on {event.name} has been visited.
          </p>
        </section>
      )}

      {/* NEXT DESTINATION */}
      {nextDestination && (
        <section className="rounded-2xl bg-white/90 p-5 shadow-sm border border-[#123D2E]/15">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#123D2E]/65">
              Next Destination • Stop #{nextDestination.visitOrder}
            </span>
          </div>
          <h3 className="mt-1.5 font-serif text-lg font-bold text-[#0B2920]">
            {nextDestination.familyName}
          </h3>
          <p className="mt-1 text-sm text-[#123D2E]/75">{nextDestination.address}</p>
        </section>
      )}

      {/* Interactive Map Toggle */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          className="flex w-full items-center justify-between rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-[#123D2E] shadow-sm border border-[#123D2E]/10 hover:border-[#D6AD55]"
        >
          <span>{showMap ? 'Hide Route Map' : 'View Full Carol Route Map'}</span>
          {showMap ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showMap && (
          <RouteMap
            stops={stops}
            currentStopId={currentDestination?.id}
            gpsLocation={gpsLocation}
            heightClass="h-80"
          />
        )}
      </div>

      {/* Completed Houses History (with quick Undo) */}
      {completedStops.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowCompletedList((v) => !v)}
            className="flex w-full items-center justify-between rounded-2xl bg-white/70 px-5 py-3 text-sm font-semibold text-[#123D2E]/80 border border-[#123D2E]/10"
          >
            <span>Completed Houses ({completedStops.length})</span>
            {showCompletedList ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showCompletedList && (
            <div className="divide-y divide-[#123D2E]/10 rounded-2xl bg-white border border-[#123D2E]/10 overflow-hidden">
              {completedStops.map((stop) => (
                <div
                  key={stop.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B2920] truncate">
                      #{stop.visitOrder} {stop.familyName}
                    </p>
                    <p className="text-xs text-[#123D2E]/65 truncate">{stop.address}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUndoCompleted(stop.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#123D2E] hover:bg-[#F8F5EB]"
                    title="Mark as pending again"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Undo
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
