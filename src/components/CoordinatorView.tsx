import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Lock,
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

// Confirm (and backdrop dismiss) only respond once the dialog has been open this long.
const CONFIRM_ARM_DELAY_MS = 400;
// After the dialog closes, Mark Completed ignores taps for this long.
const REOPEN_COOLDOWN_MS = 700;

interface CoordinatorViewProps {
  event: CarolEvent;
  stops: FamilyStop[];
  currentDestination: FamilyStop | null;
  nextDestination: FamilyStop | null;
  completedStops: FamilyStop[];
  gpsLocation: LiveGpsLocation;
  isSharingHere: boolean;
  gpsError: string | null;
  isLoading: boolean;
  canManage: boolean;
  hasRealEvent: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;
  onOpenAdmin: () => void;
  onMarkCompleted: () => Promise<boolean>;
  onUndoCompleted: (stopId: string) => Promise<boolean>;
  onToggleGpsSharing: () => void;
}

export function CoordinatorView({
  event,
  stops,
  currentDestination,
  nextDestination,
  completedStops,
  gpsLocation,
  isSharingHere,
  gpsError,
  isLoading,
  canManage,
  hasRealEvent,
  syncError,
  lastSyncedAt,
  onOpenAdmin,
  onMarkCompleted,
  onUndoCompleted,
  onToggleGpsSharing,
}: CoordinatorViewProps) {
  const [showMap, setShowMap] = useState(false);
  const [showCompletedList, setShowCompletedList] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [undoingId, setUndoingId] = useState<string | null>(null);

  // Confirmation step for "Mark Completed" (guards against accidental taps on the
  // fixed mobile bar). Remembers WHICH house was shown when the dialog opened.
  const [confirmStop, setConfirmStop] = useState<FamilyStop | null>(null);
  const markButtonRef = useRef<HTMLButtonElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const savingRef = useRef(false); // synchronous guard against double submission
  // Tap-through guards. On phones the dialog's Confirm button sits over the fixed
  // bar's Mark Completed button, so rapid taps could otherwise chain
  // open -> confirm -> reopen -> confirm and complete several houses.
  const openedAtRef = useRef(0); // ignore Confirm/backdrop taps right after opening
  const closedAtRef = useRef(0); // ignore Mark Completed taps right after closing

  const openConfirm = () => {
    if (savingRef.current || !currentDestination) return;
    if (Date.now() - closedAtRef.current < REOPEN_COOLDOWN_MS) return;
    openedAtRef.current = Date.now();
    setConfirmStop(currentDestination);
  };

  const dismissConfirm = () => {
    closedAtRef.current = Date.now();
    setConfirmStop(null);
  };

  const closeConfirm = () => {
    if (savingRef.current) return;
    dismissConfirm();
    // Return focus to the button that opened the dialog.
    window.setTimeout(() => markButtonRef.current?.focus(), 0);
  };

  const handleBackdropClick = () => {
    if (Date.now() - openedAtRef.current < CONFIRM_ARM_DELAY_MS) return;
    closeConfirm();
  };

  const handleConfirmCompleted = async () => {
    if (savingRef.current || !confirmStop) return;
    // A double-tap on Mark Completed must not also confirm.
    if (Date.now() - openedAtRef.current < CONFIRM_ARM_DELAY_MS) return;
    // The route moved on (e.g. another phone completed it): never complete a
    // different house from the one the coordinator confirmed.
    if (currentDestination?.id !== confirmStop.id) {
      dismissConfirm();
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    try {
      await onMarkCompleted();
    } finally {
      savingRef.current = false;
      setIsSaving(false);
      dismissConfirm();
      window.setTimeout(() => markButtonRef.current?.focus(), 0);
    }
  };

  // Close the dialog if the current house changes underneath it (not while saving).
  useEffect(() => {
    if (confirmStop && !savingRef.current && currentDestination?.id !== confirmStop.id) {
      closedAtRef.current = Date.now();
      setConfirmStop(null);
    }
  }, [confirmStop, currentDestination?.id]);

  const closeConfirmRef = useRef(closeConfirm);
  closeConfirmRef.current = closeConfirm;

  // While open: focus Cancel (the safe default), stop the page scrolling behind it,
  // and handle Escape / Tab at document level so they work wherever focus is
  // (e.g. after tapping the dialog's text).
  useEffect(() => {
    if (!confirmStop) return;
    cancelButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeConfirmRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      // Keep keyboard focus inside the dialog (Cancel <-> Confirm).
      const first = cancelButtonRef.current;
      const last = confirmButtonRef.current;
      if (!first || !last) return;
      const active = document.activeElement;
      if (active !== first && active !== last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [confirmStop]);

  const handleUndo = async (stopId: string) => {
    if (undoingId) return;
    setUndoingId(stopId);
    try {
      await onUndoCompleted(stopId);
    } finally {
      setUndoingId(null);
    }
  };

  if (isLoading && stops.length === 0) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center text-sm text-[#123D2E]/70">
        Loading the carol route…
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="mx-auto max-w-md py-8">
        <div className="rounded-3xl bg-white p-6 text-center shadow-lg border border-[#123D2E]/15 sm:p-7">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-serif text-2xl font-bold text-[#0B2920]">
            Coordinator Sign-in Required
          </h2>
          <p className="mt-2 text-sm text-[#123D2E]/75">
            The lead vehicle&apos;s phone runs the route and shares GPS. Sign in with the church
            admin account on the Admin tab, then come back here.
          </p>
          <p className="mt-2 text-xs text-[#123D2E]/60">
            Families: please use the Live Track tab and the tracking passcode.
          </p>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="mt-5 min-h-12 w-full rounded-xl bg-[#123D2E] py-3 text-sm font-bold text-[#F8F5EB] transition hover:bg-[#0B2920]"
          >
            Go to Admin Sign-in
          </button>
        </div>
      </div>
    );
  }

  const totalStops = stops.length;
  const completedCount = completedStops.length;
  const progressPercent = totalStops > 0 ? Math.round((completedCount / totalStops) * 100) : 0;

  return (
    <div
      className={`mx-auto max-w-xl space-y-4 sm:space-y-5 sm:pb-12 ${
        currentDestination && hasRealEvent ? 'pb-36 short:pb-24' : 'pb-12'
      }`}
    >
      {/* Route Progress Header Card */}
      <section className="rounded-2xl bg-[#123D2E] p-4 text-[#F8F5EB] shadow-md border border-[#D6AD55]/25 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D6AD55]">
              {event.churchName}
            </p>
            <h2 className="mt-1 break-words font-serif text-lg font-semibold leading-snug text-[#F8F5EB] sm:text-xl">
              {event.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onToggleGpsSharing}
            disabled={!hasRealEvent}
            aria-pressed={isSharingHere}
            className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40 ${
              isSharingHere
                ? 'bg-[#D6AD55] text-[#0B2920] shadow-sm'
                : 'bg-[#0B2920] text-[#F8F5EB]/85 border border-[#F8F5EB]/20 hover:border-[#D6AD55]/50'
            }`}
          >
            <Radio className={`h-4 w-4 ${isSharingHere ? 'animate-pulse' : ''}`} />
            {isSharingHere ? 'GPS Live' : 'Share GPS'}
          </button>
        </div>

        {isSharingHere && (
          <p className="mt-3 rounded-lg border border-[#D6AD55]/40 bg-[#0B2920] px-3 py-2 text-xs text-[#F8F5EB]/90">
            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#D6AD55] align-middle" />
            Sharing this phone&apos;s location
            {gpsLocation.isSharing
              ? ` • last sent ${new Date(gpsLocation.updatedAt).toLocaleTimeString()}`
              : ' • waiting for first GPS fix'}
            . Keep this page open and the screen on.
          </p>
        )}
        {!isSharingHere && gpsLocation.isSharing && (
          <p className="mt-3 rounded-lg bg-[#0B2920] px-3 py-2 text-xs text-[#F8F5EB]/85">
            Families still see GPS as live from an earlier session, but this phone is not
            sending. Tap Share GPS to resume.
          </p>
        )}
        {gpsError && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
            {gpsError}
          </p>
        )}

        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[#F8F5EB]/80">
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

      {syncError && (
        <p className="rounded-xl bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 border border-amber-200">
          Connection problem, showing data from{' '}
          {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : 'earlier'}. Retrying…
        </p>
      )}

      {/* CURRENT DESTINATION */}
      {!hasRealEvent ? (
        <section className="rounded-3xl bg-white p-8 text-center shadow-lg border-2 border-[#D6AD55]">
          <h2 className="font-serif text-2xl font-bold text-[#0B2920]">No Active Carol Event</h2>
          <p className="mt-2 text-sm text-[#123D2E]/75">
            No active event was found in Supabase. Check the Admin tab.
          </p>
        </section>
      ) : totalStops === 0 ? (
        <section className="rounded-3xl bg-white p-8 text-center shadow-lg border-2 border-[#D6AD55]">
          <h2 className="font-serif text-2xl font-bold text-[#0B2920]">No Houses Yet</h2>
          <p className="mt-2 text-sm text-[#123D2E]/75">
            Add families on the Admin tab to build the route.
          </p>
        </section>
      ) : currentDestination ? (
        <section className="rounded-3xl bg-white p-5 shadow-lg border-2 border-[#D6AD55] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#123D2E] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#D6AD55] sm:text-xs">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Now • Stop #{currentDestination.visitOrder}</span>
              <span className="hidden sm:inline">
                Current Destination • Stop #{currentDestination.visitOrder}
              </span>
            </span>
            <span className="text-xs font-medium text-[#123D2E]/60">
              {totalStops - completedCount} remaining
            </span>
          </div>

          <h1 className="mt-3 break-words font-serif text-2xl font-bold leading-tight text-[#0B2920] sm:mt-4 sm:text-3xl">
            {currentDestination.familyName}
          </h1>

          <p className="mt-2 break-words text-base leading-relaxed text-[#123D2E]/85 [overflow-wrap:anywhere]">
            {currentDestination.address}
          </p>

          {currentDestination.notes && (
            <p className="mt-2 break-words rounded-xl bg-[#F8F5EB] px-3.5 py-2 text-xs font-medium text-[#123D2E] [overflow-wrap:anywhere]">
              Note: {currentDestination.notes}
            </p>
          )}

          {/* Phones: fixed to the bottom (thumb reach, always visible). sm+: inline in the card. */}
          <div className="pb-safe fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 gap-2 border-t border-[#123D2E]/15 bg-[#F8F5EB]/95 px-safe pt-2 shadow-[0_-6px_20px_rgba(11,41,32,0.12)] backdrop-blur sm:static sm:mt-6 sm:grid-cols-1 sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none">
            <a
              href={getGoogleMapsDirectionsUrl(
                currentDestination.latitude,
                currentDestination.longitude
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-[#123D2E] px-2 py-2.5 text-sm font-bold short:min-h-12 short:flex-row short:gap-2 short:py-2 text-[#F8F5EB] shadow-md transition hover:bg-[#0B2920] active:scale-[0.99] sm:flex-row sm:gap-2.5 sm:px-5 sm:py-4 sm:text-base"
            >
              <Navigation className="h-5 w-5 shrink-0 text-[#D6AD55]" />
              <span className="sm:hidden">Navigate</span>
              <span className="hidden sm:inline">Navigate in Google Maps</span>
            </a>

            <button
              type="button"
              ref={markButtonRef}
              onClick={openConfirm}
              aria-haspopup="dialog"
              disabled={isSaving}
              className="flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-[#D6AD55] px-2 py-2.5 text-sm font-bold short:min-h-12 short:flex-row short:gap-2 short:py-2 text-[#0B2920] shadow-md transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60 sm:flex-row sm:gap-2.5 sm:px-5 sm:py-4 sm:text-base"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span className="sm:hidden">{isSaving ? 'Saving…' : 'Mark Completed'}</span>
              <span className="hidden sm:inline">{isSaving ? 'SAVING…' : 'MARK AS COMPLETED'}</span>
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
        <section className="rounded-2xl bg-white/90 p-4 shadow-sm border border-[#123D2E]/15 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#123D2E]/65">
              Next Destination • Stop #{nextDestination.visitOrder}
            </span>
          </div>
          <h3 className="mt-1.5 break-words font-serif text-lg font-bold text-[#0B2920]">
            {nextDestination.familyName}
          </h3>
          <p className="mt-1 break-words text-sm text-[#123D2E]/75 [overflow-wrap:anywhere]">
            {nextDestination.address}
          </p>
        </section>
      )}

      {/* Interactive Map Toggle */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          aria-expanded={showMap}
          className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-[#123D2E] shadow-sm border border-[#123D2E]/10 hover:border-[#D6AD55]"
        >
          <span>{showMap ? 'Hide Route Map' : 'View Full Carol Route Map'}</span>
          {showMap ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showMap && (
          <RouteMap
            stops={stops}
            currentStopId={currentDestination?.id}
            gpsLocation={gpsLocation}
            heightClass="h-[55svh] min-h-64 max-h-[26rem]"
          />
        )}
      </div>

      {/* Completed Houses History (with quick Undo) */}
      {completedStops.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowCompletedList((v) => !v)}
            aria-expanded={showCompletedList}
            className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-white/70 px-5 py-3 text-sm font-semibold text-[#123D2E]/80 border border-[#123D2E]/10"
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
                    onClick={() => handleUndo(stop.id)}
                    disabled={undoingId !== null}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-[#123D2E] hover:bg-[#F8F5EB]"
                    title="Mark as pending again"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {undoingId === stop.id ? 'Saving…' : 'Undo'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mark-completed confirmation dialog */}
      {confirmStop && (
        <div
          className="pb-safe fixed inset-0 z-50 flex items-end justify-center bg-[#0B2920]/60 px-safe pt-6 backdrop-blur-sm sm:items-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleBackdropClick();
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-complete-title"
            aria-describedby="confirm-complete-house"
            tabIndex={-1}
            className="w-full max-w-sm rounded-3xl border-2 border-[#D6AD55] bg-white p-5 shadow-2xl outline-none sm:p-6"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <h2
                id="confirm-complete-title"
                className="font-serif text-lg font-bold leading-snug text-[#0B2920]"
              >
                Mark this house as completed?
              </h2>
            </div>

            <div id="confirm-complete-house" className="mt-4 rounded-2xl bg-[#F8F5EB] px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#123D2E]/65">
                Stop #{confirmStop.visitOrder}
              </p>
              <p className="mt-0.5 break-words font-serif text-xl font-bold text-[#0B2920]">
                {confirmStop.familyName}
              </p>
              {confirmStop.address && (
                <p className="mt-1 break-words text-xs text-[#123D2E]/75 [overflow-wrap:anywhere]">
                  {confirmStop.address}
                </p>
              )}
            </div>

            <p className="mt-3 text-xs text-[#123D2E]/70">
              The route will move to the next house. You can undo this from Completed Houses.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                ref={cancelButtonRef}
                type="button"
                onClick={closeConfirm}
                disabled={isSaving}
                className="min-h-12 rounded-2xl border border-[#123D2E]/25 bg-white px-3 text-sm font-semibold text-[#123D2E] transition hover:bg-[#F8F5EB] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                ref={confirmButtonRef}
                type="button"
                onClick={handleConfirmCompleted}
                disabled={isSaving}
                aria-busy={isSaving}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#D6AD55] px-3 text-sm font-bold text-[#0B2920] shadow-md transition hover:brightness-105 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {isSaving ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
