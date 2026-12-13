import {
  Car,
  Check,
  ChevronDown,
  CirclePause,
  Copy,
  House,
  Lock,
  Navigation,
  Radio,
  SignalLow,
  Star,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';
import { RouteMap } from './RouteMap';

interface FamilyTrackingViewProps {
  event: CarolEvent;
  stops: FamilyStop[];
  currentDestination: FamilyStop | null;
  completedStops: FamilyStop[];
  gpsLocation: LiveGpsLocation;
  isLoading: boolean;
  isVerified: boolean;
  isAdmin: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;
  onVerifyPasscode: (passcode: string) => Promise<{ ok: boolean; message?: string }>;
  onForgetPasscode: () => void;
}

// No GPS update for this long (while sharing) = the signal is shown as DELAYED.
const GPS_STALE_MS = 2 * 60 * 1000;
// "Arrived" hysteresis: enter within 75 m of the next house, leave only beyond 100 m,
// so small GPS wobble near the gate does not flip ARRIVED <-> ON THE WAY.
const ARRIVE_ENTER_M = 75;
const ARRIVE_EXIT_M = 100;
// Re-evaluate LIVE / DELAYED and "x seconds ago" even when no new data arrives.
const CLOCK_TICK_MS = 5000;
// The family's chosen house is remembered on this phone only (never sent anywhere).
const HOME_STOP_KEY = 'joyroute_family_house_v1';
// Long routes show only the houses around the current one until "Show all" is tapped.
const COLLAPSE_ABOVE = 8;

type GpsState = 'live' | 'delayed' | 'paused' | 'none';

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function formatDistance(meters: number): string {
  const rounded = Math.max(50, Math.round(meters / 50) * 50);
  if (rounded < 1000) return `about ${rounded} m away`;
  return `about ${(meters / 1000).toFixed(1)} km away`;
}

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatAgo(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 15) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? '1 minute ago' : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  return h === 1 ? 'over an hour ago' : `over ${h} hours ago`;
}

function formatEventDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

function readStoredHome(): string | null {
  try {
    return localStorage.getItem(HOME_STOP_KEY);
  } catch {
    return null;
  }
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
  return now;
}

export function FamilyTrackingView({
  event,
  stops,
  currentDestination,
  completedStops,
  gpsLocation,
  isLoading,
  isVerified,
  isAdmin,
  syncError,
  lastSyncedAt,
  onVerifyPasscode,
  onForgetPasscode,
}: FamilyTrackingViewProps) {
  const [copied, setCopied] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [homeStopId, setHomeStopId] = useState<string | null>(readStoredHome);
  const [showAllStops, setShowAllStops] = useState(false);
  const now = useNow(CLOCK_TICK_MS);

  const handleVerifyPasscode = async (e: FormEvent) => {
    e.preventDefault();
    if (isChecking) return;
    setIsChecking(true);
    setPasscodeError('');
    try {
      const result = await onVerifyPasscode(passcodeInput);
      if (result.ok) {
        setPasscodeInput('');
      } else {
        setPasscodeError(
          result.message ?? 'Incorrect tracking passcode. Please check with the church coordinator.'
        );
      }
    } finally {
      setIsChecking(false);
    }
  };

  const eventDateLabel = formatEventDate(event.eventDate);

  const eventHeader = (
    <section className="relative overflow-hidden rounded-3xl border border-[#D6AD55]/35 bg-gradient-to-br from-[#123D2E] to-[#0B2920] px-5 py-5 text-[#F8F5EB] shadow-lg sm:px-7 sm:py-6">
      <Star
        aria-hidden="true"
        className="pointer-events-none absolute -right-3 -top-3 h-24 w-24 text-[#D6AD55]/10"
        fill="currentColor"
      />
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D6AD55]">
        {event.churchName}
      </p>
      <h2 className="mt-1.5 break-words font-serif text-[1.7rem] font-semibold leading-tight sm:text-3xl">
        {event.name}
      </h2>
      {eventDateLabel && (
        <p className="mt-1 text-sm text-[#F8F5EB]/75">{eventDateLabel}</p>
      )}
    </section>
  );

  if (!isVerified) {
    return (
      <div className="mx-auto max-w-md space-y-5 pb-12">
        {eventHeader}
        <div className="rounded-3xl border border-[#123D2E]/15 bg-white p-6 shadow-md sm:p-7">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-center font-serif text-2xl font-bold text-[#0B2920]">
            Follow the Carol Group
          </h3>
          <p className="mt-2 text-center text-[15px] leading-relaxed text-[#123D2E]/75">
            Enter the passcode shared by the church to see where the carol group is right now.
          </p>

          <form onSubmit={handleVerifyPasscode} className="mt-6 space-y-4">
            <div>
              <label htmlFor="tracking-passcode" className="block text-sm font-semibold text-[#123D2E]">
                Tracking passcode
              </label>
              <input
                id="tracking-passcode"
                type="text"
                required
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Passcode from the church"
                enterKeyHint="go"
                className="mt-1.5 min-h-14 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/60 px-4 py-3 text-base font-mono uppercase tracking-widest placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-[#D6AD55] focus:outline-none focus:ring-2 focus:ring-[#D6AD55]/40"
              />
            </div>

            {passcodeError && (
              <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                {passcodeError}
              </p>
            )}

            <button
              type="submit"
              disabled={isChecking}
              className="min-h-14 w-full rounded-xl bg-[#123D2E] py-3 text-base font-bold text-[#F8F5EB] transition hover:bg-[#0B2920] disabled:opacity-60"
            >
              {isChecking ? 'Checking…' : 'Show Live Route'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <TrackingContent
      eventHeader={eventHeader}
      stops={stops}
      currentDestination={currentDestination}
      completedStops={completedStops}
      gpsLocation={gpsLocation}
      isLoading={isLoading}
      isAdmin={isAdmin}
      syncError={syncError}
      lastSyncedAt={lastSyncedAt}
      onForgetPasscode={onForgetPasscode}
      homeStopId={homeStopId}
      onChangeHome={(id) => {
        setHomeStopId(id);
        try {
          if (id) localStorage.setItem(HOME_STOP_KEY, id);
          else localStorage.removeItem(HOME_STOP_KEY);
        } catch {
          // storage unavailable: the choice lasts for this visit only
        }
      }}
      showAllStops={showAllStops}
      onToggleShowAll={() => setShowAllStops((v) => !v)}
      now={now}
      copied={copied}
      onCopyLink={async () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}?view=tracking`;
        try {
          await navigator.clipboard.writeText(shareUrl);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // ignore clipboard errors
        }
      }}
    />
  );
}

interface TrackingContentProps {
  eventHeader: ReactNode;
  stops: FamilyStop[];
  currentDestination: FamilyStop | null;
  completedStops: FamilyStop[];
  gpsLocation: LiveGpsLocation;
  isLoading: boolean;
  isAdmin: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;
  onForgetPasscode: () => void;
  homeStopId: string | null;
  onChangeHome: (id: string | null) => void;
  showAllStops: boolean;
  onToggleShowAll: () => void;
  now: number;
  copied: boolean;
  onCopyLink: () => void;
}

function TrackingContent({
  eventHeader,
  stops,
  currentDestination,
  completedStops,
  gpsLocation,
  isLoading,
  isAdmin,
  syncError,
  lastSyncedAt,
  onForgetPasscode,
  homeStopId,
  onChangeHome,
  showAllStops,
  onToggleShowAll,
  now,
  copied,
  onCopyLink,
}: TrackingContentProps) {
  const totalStops = stops.length;
  const completedCount = completedStops.length;
  const remainingCount = totalStops - completedCount;
  const progressPercent = totalStops > 0 ? Math.round((completedCount / totalStops) * 100) : 0;
  const allDone = totalStops > 0 && !currentDestination;

  // ---- GPS state: only real positions from the database count. ----
  const gpsTime = gpsLocation.updatedAt ? Date.parse(gpsLocation.updatedAt) : NaN;
  const hasFix = Number.isFinite(gpsTime);

  // Clock-skew correction. updated_at is written by the lead phone's own clock, which may
  // be wrong. Each time a NEW GPS row appears while this page is polling, it was written
  // at most one poll interval ago, so (our receive time - updated_at) is an upper bound on
  // (lead clock error + delay). The smallest such sample is our best skew estimate; ages
  // are then measured against this phone's clock only. Old rows seen after the tab was
  // hidden give large samples and never lower the estimate. Until a sample exists, the
  // raw timestamps are used (negative ages clamped to 0).
  const gpsKey = hasFix
    ? `${gpsLocation.updatedAt}|${gpsLocation.latitude}|${gpsLocation.longitude}|${gpsLocation.isSharing}`
    : '';
  const lastGpsKeyRef = useRef<string>('');
  const skewMsRef = useRef<number | null>(null);
  if (gpsKey !== lastGpsKeyRef.current) {
    if (gpsKey && lastGpsKeyRef.current) {
      const sample = Date.now() - gpsTime;
      skewMsRef.current = skewMsRef.current === null ? sample : Math.min(skewMsRef.current, sample);
    }
    lastGpsKeyRef.current = gpsKey;
  }
  const gpsLocalTime = hasFix ? gpsTime + (skewMsRef.current ?? 0) : NaN;
  const gpsAgeMs = hasFix ? Math.max(0, now - gpsLocalTime) : 0;
  const gpsState: GpsState = !hasFix
    ? 'none'
    : !gpsLocation.isSharing
      ? 'paused'
      : gpsAgeMs > GPS_STALE_MS
        ? 'delayed'
        : 'live';
  const isLive = gpsState === 'live';

  const distanceTo = (stop: FamilyStop | null | undefined): number | null =>
    isLive && stop
      ? distanceMeters(gpsLocation.latitude, gpsLocation.longitude, stop.latitude, stop.longitude)
      : null;

  const distToCurrent = distanceTo(currentDestination);

  // ARRIVED latch (hysteresis) for the current house. Only a LIVE reading can set or clear
  // it; a delayed/paused/missing signal never shows ARRIVED but keeps the latch, so a brief
  // dropout at the house does not flip the status. Cleared when the next house changes.
  const arrivedLatchRef = useRef<string | null>(null);
  if (arrivedLatchRef.current !== null && arrivedLatchRef.current !== currentDestination?.id) {
    arrivedLatchRef.current = null;
  }
  if (currentDestination && distToCurrent !== null) {
    if (distToCurrent <= ARRIVE_ENTER_M) arrivedLatchRef.current = currentDestination.id;
    else if (distToCurrent > ARRIVE_EXIT_M) arrivedLatchRef.current = null;
  }
  const hasArrived = isLive && Boolean(currentDestination) && arrivedLatchRef.current === currentDestination?.id;

  const pendingStops = useMemo(() => stops.filter((s) => s.status === 'pending'), [stops]);
  const houseAfterCurrent = pendingStops[1] ?? null;

  const homeStop = homeStopId ? (stops.find((s) => s.id === homeStopId) ?? null) : null;
  const homeIsCurrent = Boolean(homeStop && currentDestination && homeStop.id === currentDestination.id);
  const housesBeforeHome = homeStop
    ? pendingStops.filter((s) => s.visitOrder < homeStop.visitOrder).length
    : 0;
  const distToHome = homeStop && homeStop.status === 'pending' ? distanceTo(homeStop) : null;

  // Directions from wherever this phone is (Google Maps' default origin) to the chosen
  // house, by its map coordinates only. No address is put in the link.
  const mapsUrl = homeStop
    ? `https://www.google.com/maps/dir/?api=1&destination=${homeStop.latitude.toFixed(6)},${homeStop.longitude.toFixed(6)}&travelmode=driving`
    : null;
  const gpsClock = hasFix ? formatClock(new Date(gpsLocalTime).toISOString()) : '';

  // ---- Main status headline ----
  let statusEyebrow: string;
  let statusTitle: string;
  let statusDetail: string | null = null;
  if (allDone) {
    statusEyebrow = 'Route complete';
    statusTitle = 'All houses visited';
    statusDetail = 'Thank you for welcoming the carol group. Merry Christmas!';
  } else if (!currentDestination) {
    statusEyebrow = 'Route';
    statusTitle = 'No houses yet';
  } else if (hasArrived) {
    statusEyebrow = 'Arrived at';
    statusTitle = currentDestination.familyName;
    statusDetail = 'The carol group is singing here now.';
  } else if (gpsState === 'live') {
    statusEyebrow = 'On the way to';
    statusTitle = currentDestination.familyName;
    statusDetail = distToCurrent !== null ? `${capitalize(formatDistance(distToCurrent))} (straight line)` : null;
  } else if (gpsState === 'delayed') {
    statusEyebrow = 'Signal delayed';
    statusTitle = currentDestination.familyName;
    statusDetail = `The car's location has not updated for ${formatAgo(gpsAgeMs).replace(' ago', '')}. It may be in an area with weak signal.`;
  } else {
    statusEyebrow = completedCount > 0 || hasFix ? 'Route paused' : 'Starting soon';
    statusTitle = currentDestination.familyName;
    statusDetail =
      completedCount > 0 || hasFix
        ? 'Live location sharing is paused right now.'
        : 'Live location will appear when the carol group sets off.';
  }

  // Without a live position we only know which house is next, not where the car is.
  const showNextHouseLabel = Boolean(currentDestination) && !allDone && !isLive;

  // ---- Visiting order (collapsed around the current house on long routes) ----
  const currentIdx = currentDestination ? stops.findIndex((s) => s.id === currentDestination.id) : totalStops;
  const homeIdx = homeStop ? stops.findIndex((s) => s.id === homeStop.id) : -1;
  const collapsible = totalStops > COLLAPSE_ABOVE;
  const visibleIdx = new Set<number>();
  stops.forEach((_, i) => {
    if (!collapsible || showAllStops || (i >= currentIdx - 1 && i <= currentIdx + 3) || i === homeIdx) {
      visibleIdx.add(i);
    }
  });

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-12 text-[15px] sm:space-y-6">
      {eventHeader}

      {syncError && (
        <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          Connection problem — showing information from{' '}
          {lastSyncedAt ? formatClock(lastSyncedAt) : 'earlier'}. Trying again…
        </p>
      )}

      {isLoading && totalStops === 0 && (
        <p className="rounded-2xl bg-white px-5 py-6 text-center text-base text-[#123D2E]/75 shadow-sm">
          Loading the carol route…
        </p>
      )}

      {!isLoading && totalStops === 0 && !isAdmin && (
        <section className="rounded-3xl border border-[#D6AD55]/50 bg-white p-6 text-center shadow-sm">
          <p className="text-base text-[#123D2E]/85">
            No route is showing. The passcode may have changed, or the houses have not been added
            yet.
          </p>
          <button
            type="button"
            onClick={onForgetPasscode}
            className="mt-4 min-h-12 rounded-xl bg-[#123D2E] px-6 text-sm font-bold text-[#F8F5EB]"
          >
            Enter Passcode Again
          </button>
        </section>
      )}

      {totalStops > 0 && (
        <>
          {/* ---------- Your House ---------- */}
          <section className="rounded-3xl border border-[#123D2E]/12 bg-white p-5 shadow-sm sm:p-6">
            <label htmlFor="home-house" className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#123D2E]">
              <House className="h-4 w-4 text-[#D6AD55]" aria-hidden="true" />
              Your house
            </label>
            <div className="relative mt-2">
              <select
                id="home-house"
                value={homeStop ? homeStop.id : ''}
                onChange={(e) => onChangeHome(e.target.value || null)}
                className="min-h-14 w-full appearance-none rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/60 py-3 pl-4 pr-11 text-base font-semibold text-[#0B2920] focus:border-[#D6AD55] focus:outline-none focus:ring-2 focus:ring-[#D6AD55]/40"
              >
                <option value="">Choose your family…</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.visitOrder}. {s.familyName}
                    {s.status === 'completed' ? ' ✓' : ''}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#123D2E]/70" />
            </div>
            <p className="mt-3 text-[15px] leading-relaxed text-[#123D2E]/80">
              {homeStop ? (
                <>
                  Tracking <strong className="text-[#0B2920]">{homeStop.familyName}</strong> · house{' '}
                  {homeStop.visitOrder} of {totalStops}
                </>
              ) : (
                'Choose your family to see how many houses are before yours.'
              )}
            </p>
          </section>

          {/* ---------- Main live status ---------- */}
          <section
            aria-live="polite"
            className="overflow-hidden rounded-3xl border border-[#D6AD55]/50 bg-white shadow-lg"
          >
            <div className="bg-gradient-to-br from-[#123D2E] to-[#0B2920] px-5 pb-6 pt-5 text-[#F8F5EB] sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#D6AD55]">
                  {statusEyebrow}
                </p>
                <GpsBadge state={gpsState} />
              </div>
              {showNextHouseLabel && (
                <p className="mt-3 text-sm font-semibold text-[#F8F5EB]/70">Next house</p>
              )}
              <h3 className={`${showNextHouseLabel ? 'mt-0.5' : 'mt-2'} break-words font-serif text-[2rem] font-bold leading-tight sm:text-4xl`}>
                {statusTitle}
              </h3>
              {statusDetail && (
                <p className="mt-2 text-base leading-relaxed text-[#F8F5EB]/85">{statusDetail}</p>
              )}
              {!allDone && houseAfterCurrent && (
                <p className="mt-3 text-sm text-[#F8F5EB]/70">
                  After that: <span className="font-semibold text-[#F8F5EB]/90">{houseAfterCurrent.familyName}</span>
                </p>
              )}
            </div>

            <div className="space-y-4 px-5 py-5 sm:px-7">
              {/* Arrival estimate for the family's own house: counts and real distance only. */}
              {!allDone && (
                <div className="rounded-2xl bg-[#F8F5EB] px-4 py-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#123D2E]/70">
                    When will they reach you?
                  </p>
                  <p className="mt-1 text-lg font-semibold leading-snug text-[#0B2920]">
                    {!homeStop
                      ? 'Choose your family above'
                      : homeStop.status === 'completed'
                        ? `Carols done at your house${homeStop.completedAt ? ` at ${formatClock(homeStop.completedAt)}` : ''} ✓`
                        : homeIsCurrent
                          ? hasArrived
                            ? 'The carol group is at your house now!'
                            : 'Your house is next!'
                          : housesBeforeHome === 1
                            ? '1 house before yours'
                            : `${housesBeforeHome} houses before yours`}
                  </p>
                  {distToHome !== null && !(homeIsCurrent && hasArrived) && (
                    <p className="mt-0.5 text-[15px] text-[#123D2E]/80">
                      Carol car is {formatDistance(distToHome)} (straight line)
                    </p>
                  )}
                  <p className="mt-1.5 text-xs leading-relaxed text-[#123D2E]/60">
                    We don't guess arrival times — each visit can take a different length of time.
                  </p>
                </div>
              )}
              {allDone && homeStop && homeStop.completedAt && (
                <p className="rounded-2xl bg-[#F8F5EB] px-4 py-3.5 text-base font-semibold text-[#0B2920]">
                  Carols at your house finished at {formatClock(homeStop.completedAt)} ✓
                </p>
              )}

              {/* GPS freshness */}
              <div className="flex items-start gap-3">
                <span
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    isLive ? 'bg-[#123D2E] text-[#D6AD55]' : 'bg-[#123D2E]/10 text-[#123D2E]/70'
                  }`}
                >
                  <Car className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 text-[15px] leading-snug">
                  <p className="font-semibold text-[#0B2920]">
                    {gpsState === 'live' && 'Carol car location is live'}
                    {gpsState === 'delayed' && 'Carol car location is delayed'}
                    {gpsState === 'paused' && 'Carol car location is paused'}
                    {gpsState === 'none' && 'Carol car location is not available yet'}
                  </p>
                  <p className="text-[#123D2E]/70">
                    {hasFix
                      ? `Last update ${formatAgo(gpsAgeMs)} (${gpsClock})`
                      : 'It will appear here as soon as the lead car starts sharing.'}
                  </p>
                </div>
              </div>

              {mapsUrl ? (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#D6AD55] px-5 text-base font-bold text-[#0B2920] shadow-sm transition hover:brightness-105"
                >
                  <Navigation className="h-5 w-5" aria-hidden="true" />
                  Directions to your house
                </a>
              ) : (
                <p className="rounded-2xl border border-dashed border-[#123D2E]/25 px-4 py-3 text-center text-sm text-[#123D2E]/65">
                  Choose your family above to get Google Maps directions to your house.
                </p>
              )}
            </div>
          </section>

          {/* ---------- Route progress ---------- */}
          <section className="rounded-3xl border border-[#123D2E]/12 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h3 className="font-serif text-xl font-bold text-[#0B2920]">Route progress</h3>
              <p className="text-sm font-semibold text-[#123D2E]/75">{progressPercent}% done</p>
            </div>
            <p className="mt-2 text-lg text-[#0B2920]">
              <strong>{completedCount}</strong> of <strong>{totalStops}</strong> houses completed
              <span className="text-[#123D2E]/70"> · {remainingCount} remaining</span>
            </p>
            <div
              className="mt-3 h-3.5 w-full overflow-hidden rounded-full bg-[#123D2E]/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={totalStops}
              aria-valuenow={completedCount}
              aria-label={`${completedCount} of ${totalStops} houses completed`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#B88E35] to-[#D6AD55] transition-all duration-700"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <ol className="mt-5" aria-label="Visiting order">
              {stops.map((stop, i) => {
                if (!visibleIdx.has(i)) {
                  // Show one "…" row for each hidden run.
                  return visibleIdx.has(i - 1) || i === 0 ? (
                    <li key={`gap-${stop.id}`} aria-hidden="true" className="flex gap-3 py-1">
                      <span className="flex w-9 justify-center text-[#123D2E]/40">⋮</span>
                    </li>
                  ) : null;
                }
                const isDone = stop.status === 'completed';
                const isCurrent = stop.id === currentDestination?.id;
                const isHome = stop.id === homeStop?.id;
                return (
                  <li key={stop.id} className="flex gap-3">
                    <div className="flex w-9 shrink-0 flex-col items-center">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${
                          isDone
                            ? 'bg-[#123D2E]/12 text-[#123D2E]'
                            : isCurrent
                              ? 'bg-[#D6AD55] text-[#0B2920] ring-4 ring-[#D6AD55]/30'
                              : 'border-2 border-[#123D2E]/25 bg-white text-[#123D2E]/75'
                        }`}
                      >
                        {isDone ? <Check className="h-4 w-4" aria-label="Completed" /> : stop.visitOrder}
                      </span>
                      {i < totalStops - 1 && (
                        <span
                          className={`my-1 w-0.5 flex-1 rounded-full ${isDone ? 'bg-[#123D2E]/25' : 'bg-[#123D2E]/10'}`}
                        />
                      )}
                    </div>
                    <div
                      className={`mb-3 min-w-0 flex-1 rounded-2xl px-3.5 py-2.5 ${
                        isCurrent ? 'bg-[#D6AD55]/15 ring-1 ring-[#D6AD55]/60' : isHome ? 'bg-[#F8F5EB]' : ''
                      }`}
                    >
                      <p
                        className={`break-words text-base font-semibold leading-snug ${
                          isDone ? 'text-[#123D2E]/60' : 'text-[#0B2920]'
                        }`}
                      >
                        {stop.familyName}
                        {isHome && (
                          <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-full bg-[#0B2920] px-2 py-0.5 align-middle text-[11px] font-bold text-[#F8F5EB]">
                            <House className="h-3 w-3 text-[#D6AD55]" aria-hidden="true" />
                            Your house
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-[#123D2E]/65">
                        {isDone
                          ? `Visited${stop.completedAt ? ` · ${formatClock(stop.completedAt)}` : ''}`
                          : isCurrent
                            ? hasArrived
                              ? 'Carol group is here now'
                              : 'Next house'
                            : 'Upcoming'}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

            {collapsible && (
              <button
                type="button"
                onClick={onToggleShowAll}
                aria-expanded={showAllStops}
                className="mt-1 min-h-12 w-full rounded-xl border border-[#123D2E]/20 text-sm font-semibold text-[#123D2E] hover:bg-[#F8F5EB]"
              >
                {showAllStops ? 'Show fewer houses' : `Show all ${totalStops} houses`}
              </button>
            )}
          </section>

          {/* ---------- Live map ---------- */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2 px-1">
              <h3 className="font-serif text-xl font-bold text-[#0B2920]">Live map</h3>
              {hasFix && (
                <p className="text-sm text-[#123D2E]/70">Car updated {formatAgo(gpsAgeMs)}</p>
              )}
            </div>
            <RouteMap
              stops={stops}
              currentStopId={currentDestination?.id}
              gpsLocation={gpsLocation}
              heightClass="h-[52svh] min-h-72 max-h-[30rem] sm:h-[460px]"
              showAddresses={false}
              family={{
                homeStopId: homeStop?.id ?? null,
                vehicleStatus: gpsState,
                vehicleUpdatedLabel: gpsClock,
              }}
            />
            <ul className="flex flex-wrap gap-x-4 gap-y-2 px-1 text-sm text-[#123D2E]/80" aria-label="Map key">
              <LegendItem
                swatch={
                  <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#0B2920] bg-[#D6AD55]">
                    <Car className="h-3 w-3 text-[#0B2920]" />
                  </span>
                }
              >
                Carol car
              </LegendItem>
              <LegendItem swatch={<span className="h-4 w-4 rounded-full bg-[#D6AD55] ring-2 ring-[#D6AD55]/40" />}>
                Next house
              </LegendItem>
              <LegendItem swatch={<span className="h-4 w-4 rounded-full bg-[#123D2E]" />}>Upcoming</LegendItem>
              <LegendItem swatch={<span className="h-4 w-4 rounded-full bg-[#6B8F7E]" />}>Visited</LegendItem>
              {homeStop && (
                <LegendItem swatch={<span className="h-4 w-4 rounded-full bg-[#123D2E] ring-2 ring-[#0B2920] ring-offset-1" />}>
                  Your house
                </LegendItem>
              )}
            </ul>
            {gpsState !== 'live' && (
              <p className="px-1 text-sm text-[#123D2E]/70">
                {gpsState === 'none'
                  ? 'The carol car will appear on the map when live location starts.'
                  : 'The faded car shows the last known location, not where the car is now.'}
              </p>
            )}
          </section>
        </>
      )}

      <div className="flex flex-col items-center gap-3 pt-2 text-center">
        <button
          type="button"
          onClick={onCopyLink}
          className="inline-flex min-h-12 items-center gap-2 rounded-full border border-[#123D2E]/20 bg-white px-5 text-sm font-semibold text-[#123D2E] hover:bg-[#F8F5EB]"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Link copied' : 'Copy tracking link'}
        </button>
        <p className="text-xs text-[#123D2E]/60">
          This page updates automatically
          {lastSyncedAt ? ` · last checked ${formatClock(lastSyncedAt)}` : ''}
        </p>
      </div>
    </div>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function GpsBadge({ state }: { state: GpsState }) {
  const config = {
    live: { label: 'GPS LIVE', cls: 'bg-[#D6AD55] text-[#0B2920]', Icon: Radio, pulse: true },
    delayed: { label: 'GPS DELAYED', cls: 'bg-amber-200 text-amber-950', Icon: SignalLow, pulse: false },
    paused: { label: 'LOCATION PAUSED', cls: 'bg-[#F8F5EB]/15 text-[#F8F5EB] ring-1 ring-[#F8F5EB]/30', Icon: CirclePause, pulse: false },
    none: { label: 'LOCATION PAUSED', cls: 'bg-[#F8F5EB]/15 text-[#F8F5EB] ring-1 ring-[#F8F5EB]/30', Icon: CirclePause, pulse: false },
  }[state];
  const { Icon } = config;
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold tracking-wider ${config.cls}`}
    >
      {config.pulse ? (
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0B2920]/60 motion-reduce:animate-none" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#0B2920]" />
        </span>
      ) : (
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {config.label}
    </span>
  );
}

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="inline-flex items-center gap-2">
      <span className="inline-flex" aria-hidden="true">
        {swatch}
      </span>
      {children}
    </li>
  );
}
