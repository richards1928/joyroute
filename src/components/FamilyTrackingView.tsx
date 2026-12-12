import { Check, Copy, Lock, MapPin, Radio } from 'lucide-react';
import { useState, type FormEvent } from 'react';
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

// GPS older than this is shown as possibly stale.
const GPS_STALE_MS = 2 * 60 * 1000;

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

  if (!isVerified) {
    return (
      <div className="mx-auto max-w-md py-8">
        <div className="rounded-3xl bg-white p-6 shadow-lg border border-[#123D2E]/15 sm:p-7">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-center font-serif text-2xl font-bold text-[#0B2920]">
            Family Live Tracking
          </h2>
          <p className="mt-1 text-center text-xs text-[#123D2E]/70">
            Enter the church carol tracking passcode to view live progress.
          </p>

          <form onSubmit={handleVerifyPasscode} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#123D2E]">
                Tracking Passcode
              </label>
              <input
                type="text"
                required
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Passcode from the church coordinator"
                enterKeyHint="go"
                className="mt-1 min-h-12 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/50 px-3.5 py-2.5 text-base font-mono tracking-widest uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case focus:border-[#D6AD55] focus:outline-none sm:text-sm"
              />
            </div>

            {passcodeError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {passcodeError}
              </p>
            )}

            <button
              type="submit"
              disabled={isChecking}
              className="min-h-12 w-full rounded-xl bg-[#123D2E] py-3 text-sm font-bold text-[#F8F5EB] transition hover:bg-[#0B2920] disabled:opacity-60"
            >
              {isChecking ? 'Checking…' : 'View Live Route'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const totalStops = stops.length;
  const completedCount = completedStops.length;
  const progressPercent = totalStops > 0 ? Math.round((completedCount / totalStops) * 100) : 0;

  const shareUrl = `${window.location.origin}${window.location.pathname}?view=tracking`;

  const gpsAgeMs = Date.now() - new Date(gpsLocation.updatedAt).getTime();
  const gpsIsStale = gpsLocation.isSharing && gpsAgeMs > GPS_STALE_MS;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-12 sm:space-y-5">
      <section className="rounded-2xl bg-[#123D2E] p-4 text-[#F8F5EB] shadow-md border border-[#D6AD55]/25 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D6AD55]">
              {event.churchName}
            </p>
            <h2 className="mt-1 break-words font-serif text-xl font-semibold leading-snug sm:text-2xl">
              {event.name}
            </h2>
            <p className="mt-0.5 text-xs text-[#F8F5EB]/75">{event.tagline}</p>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[#D6AD55] px-4 py-2 text-xs font-bold text-[#0B2920] hover:brightness-105"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Link Copied' : 'Share Tracking Link'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-col gap-1">
            <span
              role="status"
              className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold ${
                gpsLocation.isSharing && !gpsIsStale
                  ? 'bg-[#D6AD55] text-[#0B2920]'
                  : gpsLocation.isSharing
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-[#0B2920] text-[#F8F5EB]/85'
              }`}
            >
              <Radio
                className={`h-4 w-4 shrink-0 ${
                  gpsLocation.isSharing && !gpsIsStale ? 'animate-pulse' : 'opacity-60'
                }`}
              />
              {!gpsLocation.isSharing
                ? 'Live GPS is currently paused'
                : gpsIsStale
                  ? 'Lead vehicle GPS signal delayed'
                  : 'Lead vehicle GPS is broadcasting live'}
            </span>
            <span className="text-[11px] text-[#F8F5EB]/65">
              Last GPS update: {new Date(gpsLocation.updatedAt).toLocaleTimeString()}
            </span>
          </div>
          <span className="font-semibold text-[#D6AD55]">
            {completedCount} of {totalStops} houses visited ({progressPercent}%)
          </span>
        </div>
        <div
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#0B2920]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
          aria-label="Route progress"
        >
          <div
            className="h-full rounded-full bg-[#D6AD55] transition-all duration-500"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </section>

      {syncError && (
        <p className="rounded-xl bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 border border-amber-200">
          Connection problem, showing data from{' '}
          {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString() : 'earlier'}. Retrying…
        </p>
      )}

      {!isLoading && totalStops === 0 && !isAdmin && (
        <section className="rounded-2xl bg-white p-5 text-center shadow-sm border border-[#D6AD55]/50">
          <p className="text-sm text-[#123D2E]/80">
            No route is showing. The passcode may have changed, or the route has not been set up
            yet.
          </p>
          <button
            type="button"
            onClick={onForgetPasscode}
            className="mt-3 min-h-11 rounded-xl bg-[#123D2E] px-5 py-2 text-xs font-bold text-[#F8F5EB]"
          >
            Enter Passcode Again
          </button>
        </section>
      )}

      {currentDestination && (
        <section className="rounded-2xl bg-white p-5 shadow-sm border border-[#D6AD55]/50">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#123D2E]">
            <MapPin className="h-3.5 w-3.5 text-[#D6AD55]" />
            Currently Visiting • Stop #{currentDestination.visitOrder}
          </span>
          <h3 className="mt-1 break-words font-serif text-xl font-bold text-[#0B2920]">
            {currentDestination.familyName}
          </h3>
        </section>
      )}

      {totalStops > 0 && !currentDestination && (
        <section className="rounded-2xl bg-white p-5 text-center shadow-sm border border-[#D6AD55]/50">
          <h3 className="font-serif text-xl font-bold text-[#0B2920]">All Houses Visited</h3>
          <p className="mt-1 text-sm text-[#123D2E]/75">Merry Christmas!</p>
        </section>
      )}

      <RouteMap
        stops={stops}
        currentStopId={currentDestination?.id}
        gpsLocation={gpsLocation}
        heightClass="h-[55svh] min-h-64 max-h-[26rem] sm:h-[420px] sm:max-h-[80svh]"
        showAddresses={false}
      />

      <p className="text-center text-[11px] text-[#123D2E]/55">
        Updates automatically every few seconds
        {lastSyncedAt ? ` • last checked ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
      </p>
    </div>
  );
}
