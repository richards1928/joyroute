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
}

const DEFAULT_TRACKING_PASSCODE = 'JOY2026';

export function FamilyTrackingView({
  event,
  stops,
  currentDestination,
  completedStops,
  gpsLocation,
}: FamilyTrackingViewProps) {
  const [copied, setCopied] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [isVerified, setIsVerified] = useState<boolean>(() => {
    return sessionStorage.getItem('joyroute_tracking_verified') === 'true';
  });

  const handleVerifyPasscode = (e: FormEvent) => {
    e.preventDefault();
    if (passcodeInput.trim().toUpperCase() === DEFAULT_TRACKING_PASSCODE) {
      sessionStorage.setItem('joyroute_tracking_verified', 'true');
      setIsVerified(true);
      setPasscodeError('');
    } else {
      setPasscodeError('Incorrect tracking passcode. Please check with the church coordinator.');
    }
  };

  if (!isVerified) {
    return (
      <div className="mx-auto max-w-md py-8">
        <div className="rounded-3xl bg-white p-7 shadow-lg border border-[#123D2E]/15">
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
                type="password"
                required
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Enter passcode (JOY2026)"
                className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/50 px-3.5 py-2.5 text-sm focus:border-[#D6AD55] focus:outline-none"
              />
            </div>

            {passcodeError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {passcodeError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-[#123D2E] py-3 text-sm font-bold text-[#F8F5EB] transition hover:bg-[#0B2920]"
            >
              View Live Route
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
    <div className="mx-auto max-w-3xl space-y-5 pb-12">
      <section className="rounded-2xl bg-[#123D2E] p-5 text-[#F8F5EB] shadow-md border border-[#D6AD55]/25">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D6AD55]">
              {event.churchName}
            </p>
            <h2 className="mt-1 font-serif text-2xl font-semibold">{event.name}</h2>
            <p className="mt-0.5 text-xs text-[#F8F5EB]/75">{event.tagline}</p>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#D6AD55] px-3.5 py-1.5 text-xs font-bold text-[#0B2920] hover:brightness-105"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Link Copied' : 'Share Tracking Link'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex items-center gap-1.5 text-[#F8F5EB]/90">
              <Radio
                className={`h-3.5 w-3.5 ${
                  gpsLocation.isSharing ? 'text-[#D6AD55] animate-pulse' : 'text-[#F8F5EB]/50'
                }`}
              />
              {gpsLocation.isSharing
                ? 'Lead vehicle GPS is broadcasting live'
                : 'Live GPS is currently paused'}
            </span>
            <span className="text-[11px] text-[#F8F5EB]/65">
              Last updated: {new Date(gpsLocation.updatedAt).toLocaleTimeString()}
            </span>
          </div>
          <span className="font-semibold text-[#D6AD55]">
            {completedCount} of {totalStops} houses visited ({progressPercent}%)
          </span>
        </div>
      </section>

      {currentDestination && (
        <section className="rounded-2xl bg-white p-5 shadow-sm border border-[#D6AD55]/50">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#123D2E]">
            <MapPin className="h-3.5 w-3.5 text-[#D6AD55]" />
            Currently Visiting • Stop #{currentDestination.visitOrder}
          </span>
          <h3 className="mt-1 font-serif text-xl font-bold text-[#0B2920]">
            {currentDestination.familyName}
          </h3>
          <p className="mt-1 text-sm text-[#123D2E]/75">{currentDestination.address}</p>
        </section>
      )}

      <RouteMap
        stops={stops}
        currentStopId={currentDestination?.id}
        gpsLocation={gpsLocation}
        heightClass="h-80 sm:h-[420px]"
      />
    </div>
  );
}
