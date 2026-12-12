import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  MapPin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { geocodeAddress } from '../lib/geocoding';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';
import { RouteMap } from './RouteMap';

interface AdminViewProps {
  event: CarolEvent;
  stops: FamilyStop[];
  currentDestination: FamilyStop | null;
  gpsLocation: LiveGpsLocation;
  onAddFamily: (input: {
    familyName: string;
    address: string;
    latitude: number;
    longitude: number;
    notes?: string;
  }) => Promise<void>;
  onUpdateFamily: (
    stopId: string,
    updates: Partial<Pick<FamilyStop, 'familyName' | 'address' | 'latitude' | 'longitude' | 'notes'>>
  ) => Promise<void>;
  onDeleteFamily: (stopId: string) => Promise<boolean>;
  onMoveOrder: (stopId: string, direction: 'up' | 'down') => Promise<void>;
  onCreateEvent: (input: { name: string; eventDate: string }) => Promise<CarolEvent>;
}

// Demo-only admin passcode (used ONLY when Supabase is not configured).
// import.meta.env.DEV is statically false in `vite build`, so this string is
// dead-code-eliminated and never ships in production bundles.
const DEMO_ADMIN_PASSCODE: string | null = import.meta.env.DEV ? 'STPAULS2026' : null;
const DEMO_ADMIN_ENABLED = !isSupabaseConfigured && DEMO_ADMIN_PASSCODE !== null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Generous box around Hyderabad: catches typos and swapped lat/lng.
const AREA_BOUNDS = { minLat: 17.0, maxLat: 18.0, minLng: 78.0, maxLng: 79.0 };

export function AdminView({
  event,
  stops,
  currentDestination,
  gpsLocation,
  onAddFamily,
  onUpdateFamily,
  onDeleteFamily,
  onMoveOrder,
  onCreateEvent,
}: AdminViewProps) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    // Production: only the Supabase session check below can authenticate.
    if (!DEMO_ADMIN_ENABLED) return false;
    return sessionStorage.getItem('joyroute_admin_auth') === 'true';
  });

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    const verifyAdminSession = async (hasSession: boolean) => {
      if (!hasSession) {
        setIsAuthenticated(false);
        return;
      }
      const { data: isAdmin } = await client.rpc('is_admin');
      setIsAuthenticated(Boolean(isAdmin));
    };

    client.auth.getSession().then(({ data }) => {
      void verifyAdminSession(Boolean(data.session));
    });
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      void verifyAdminSession(Boolean(session));
    });
    return () => subscription.unsubscribe();
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  // Family form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [familyName, setFamilyName] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isSavingFamily, setIsSavingFamily] = useState(false);
  const [notes, setNotes] = useState('');
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodeStatus, setGeocodeStatus] = useState('');
  const [formError, setFormError] = useState('');

  // New event form state
  const [showEventForm, setShowEventForm] = useState(false);
  const [newEventName, setNewEventName] = useState('');
  const [newEventDate, setNewEventDate] = useState('2026-12-13');
  const [eventError, setEventError] = useState('');
  const [createdEvent, setCreatedEvent] = useState<CarolEvent | null>(null);
  const [copiedPasscode, setCopiedPasscode] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);

  const completedCount = stops.filter((s) => s.status === 'completed').length;
  const remainingCount = stops.length - completedCount;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');

    // Supabase configured => Supabase email/password is the ONLY login path.
    if (isSupabaseConfigured) {
      if (!supabase) {
        setAuthError('Admin sign-in is unavailable: the database client failed to start.');
        return;
      }
      const trimmedEmail = email.trim();
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        setAuthError('Please enter a valid admin email address.');
        return;
      }
      if (!password) {
        setAuthError('Please enter your password.');
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      const { data: isAdmin } = await supabase.rpc('is_admin');
      if (!isAdmin) {
        await supabase.auth.signOut();
        setAuthError('Access denied: this account is not an authorised church administrator.');
        return;
      }
      setIsAuthenticated(true);
      return;
    }

    // Demo mode (development builds without Supabase only).
    if (!DEMO_ADMIN_ENABLED || DEMO_ADMIN_PASSCODE === null) {
      setAuthError('Admin sign-in is unavailable: Supabase is not configured.');
      return;
    }
    if (password === DEMO_ADMIN_PASSCODE) {
      sessionStorage.setItem('joyroute_admin_auth', 'true');
      setIsAuthenticated(true);
    } else {
      setAuthError('Invalid admin passcode.');
    }
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    sessionStorage.removeItem('joyroute_admin_auth');
    setIsAuthenticated(false);
  };

  const handleGeocode = async () => {
    if (!address.trim()) return;
    setIsGeocoding(true);
    setGeocodeStatus('');
    const result = await geocodeAddress(address);
    setIsGeocoding(false);

    if (result) {
      setLatitude(result.latitude.toFixed(6));
      setLongitude(result.longitude.toFixed(6));
      setGeocodeStatus(
        'Approximate coordinates found from address. Check the pin on the map before the event.'
      );
    } else {
      setGeocodeStatus('Could not auto-locate address. You can enter coordinates manually.');
    }
  };

  const resetFamilyForm = () => {
    setEditingId(null);
    setFamilyName('');
    setAddress('');
    setLatitude('');
    setLongitude('');
    setNotes('');
    setFormError('');
    setGeocodeStatus('');
  };

  const handleSaveFamily = async (e: FormEvent) => {
    e.preventDefault();
    if (!familyName.trim() || !address.trim()) return;
    setFormError('');

    const lat = Number(latitude.trim());
    const lng = Number(longitude.trim());
    if (!latitude.trim() || !longitude.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setFormError(
        'Please set coordinates: use "Convert Address to Coordinates", "Use My Current Location", or type them in.'
      );
      return;
    }
    if (
      lat < AREA_BOUNDS.minLat ||
      lat > AREA_BOUNDS.maxLat ||
      lng < AREA_BOUNDS.minLng ||
      lng > AREA_BOUNDS.maxLng
    ) {
      setFormError(
        'These coordinates are outside the Hyderabad area. Check that latitude (about 17.4) and longitude (about 78.4) are not swapped.'
      );
      return;
    }

    setIsSavingFamily(true);
    try {
      if (editingId) {
        await onUpdateFamily(editingId, {
          familyName,
          address,
          latitude: lat,
          longitude: lng,
          notes,
        });
      } else {
        await onAddFamily({
          familyName,
          address,
          latitude: lat,
          longitude: lng,
          notes,
        });
      }
      resetFamilyForm();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save family to Supabase.'
      );
    } finally {
      setIsSavingFamily(false);
    }
  };

  // Pin a house precisely by standing at its gate with this phone.
  const handleUseCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeocodeStatus('This browser cannot read your location.');
      return;
    }
    setIsLocating(true);
    setGeocodeStatus('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setGeocodeStatus(
          `Using this phone's location (accurate to about ${Math.round(pos.coords.accuracy)} m).`
        );
      },
      (err) => {
        setIsLocating(false);
        setGeocodeStatus(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission is blocked for this site.'
            : 'Could not get a GPS fix. Try again outdoors.'
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const handleDelete = async (stopId: string) => {
    if (confirmDeleteId !== stopId) {
      setConfirmDeleteId(stopId);
      return;
    }
    setDeletingId(stopId);
    try {
      await onDeleteFamily(stopId);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const startEdit = (stop: FamilyStop) => {
    setEditingId(stop.id);
    setFamilyName(stop.familyName);
    setAddress(stop.address);
    setLatitude(String(stop.latitude));
    setLongitude(String(stop.longitude));
    setNotes(stop.notes ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!newEventName.trim()) return;
    setEventError('');
    try {
      const created = await onCreateEvent({ name: newEventName, eventDate: newEventDate });
      setCreatedEvent(created);
      setNewEventName('');
      setShowEventForm(false);
    } catch (err) {
      setEventError(
        err instanceof Error ? err.message : 'Failed to create carol event in Supabase.'
      );
    }
  };

  const handleCopyPasscode = async (code?: string) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedPasscode(true);
      setTimeout(() => setCopiedPasscode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-md py-8">
        <div className="rounded-3xl bg-white p-7 shadow-lg border border-[#123D2E]/15">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#123D2E] text-[#D6AD55]">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-center font-serif text-2xl font-bold text-[#0B2920]">
            Admin Login
          </h2>
          <p className="mt-1 text-center text-xs text-[#123D2E]/70">
            CSI St. Paul&apos;s Church, KPHB • Route Management
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            {isSupabaseConfigured && (
              <div>
                <label className="block text-xs font-semibold text-[#123D2E]">
                  Admin Email
                </label>
                <input
                  type="email"
                  required={isSupabaseConfigured}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="coordinator@stpaulskphb.org"
                  className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/50 px-3.5 py-2.5 text-sm focus:border-[#D6AD55] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#123D2E]">
                {isSupabaseConfigured ? 'Password' : 'Admin Passcode'}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isSupabaseConfigured ? 'current-password' : 'off'}
                placeholder={isSupabaseConfigured ? 'Enter password' : 'Enter demo passcode'}
                className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/50 px-3.5 py-2.5 text-sm focus:border-[#D6AD55] focus:outline-none"
              />
            </div>

            {authError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {authError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-[#123D2E] py-3 text-sm font-bold text-[#F8F5EB] transition hover:bg-[#0B2920]"
            >
              Sign In to Admin Dashboard
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      {/* Admin Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#123D2E] p-5 text-[#F8F5EB] shadow-md">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D6AD55]">
            Admin Route Management
          </p>
          <h2 className="font-serif text-xl font-semibold">{event.name}</h2>
          {event.trackingPasscode && (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-[#F8F5EB]/85">
              <span>Tracking Passcode:</span>
              <code className="rounded bg-[#0B2920] px-2 py-0.5 font-mono font-bold text-[#D6AD55]">
                {showPasscode ? event.trackingPasscode : '••••••••'}
              </code>
              <button
                type="button"
                onClick={() => setShowPasscode((v) => !v)}
                className="text-[#F8F5EB]/70 hover:text-white"
                title={showPasscode ? 'Hide passcode' : 'Show passcode'}
              >
                {showPasscode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => handleCopyPasscode(event.trackingPasscode)}
                className="text-[#D6AD55] hover:underline"
                title="Copy passcode"
              >
                {copiedPasscode ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEventForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D6AD55] px-3.5 py-2 text-xs font-bold text-[#0B2920] hover:brightness-105"
          >
            <CalendarPlus className="h-4 w-4" />
            New Carol Event
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2920] px-3.5 py-2 text-xs font-semibold text-[#F8F5EB]/85 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Create Event Drawer */}
      {showEventForm && (
        <form
          onSubmit={handleCreateEvent}
          className="rounded-2xl bg-white p-5 shadow-sm border border-[#D6AD55]"
        >
          <h3 className="font-serif text-lg font-bold text-[#0B2920]">Create Carol Event</h3>
          <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            Creating a new event deactivates &ldquo;{event.name}&rdquo;. Its houses will disappear
            from the Coordinator and Family Tracking screens, and families will need the new
            passcode. Do not use this during the carol night.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={newEventName}
              onChange={(e) => setNewEventName(e.target.value)}
              placeholder="e.g., Christmas Carols 2026 - Day 2"
              className="rounded-xl border border-[#123D2E]/20 px-3.5 py-2 text-sm sm:col-span-2"
            />
            <input
              type="date"
              required
              value={newEventDate}
              onChange={(e) => setNewEventDate(e.target.value)}
              className="rounded-xl border border-[#123D2E]/20 px-3.5 py-2 text-sm"
            />
          </div>
          {eventError && (
            <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {eventError}
            </p>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowEventForm(false);
                setEventError('');
              }}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-[#123D2E]/70"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#123D2E] px-4 py-2 text-xs font-bold text-[#F8F5EB]"
            >
              Create &amp; Activate Event
            </button>
          </div>
        </form>
      )}

      {/* Event Created Confirmation Panel */}
      {createdEvent && (
        <div className="rounded-2xl bg-white p-5 shadow-sm border-2 border-[#D6AD55]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                Carol Event Created &amp; Activated
              </span>
              <h3 className="mt-1 font-serif text-lg font-bold text-[#0B2920]">
                {createdEvent.name}
              </h3>
              <p className="text-xs text-[#123D2E]/75">
                {createdEvent.churchName} • {createdEvent.eventDate}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedEvent(null)}
              className="text-xs font-semibold text-[#123D2E]/60 hover:text-[#0B2920]"
            >
              Dismiss
            </button>
          </div>

          {createdEvent.trackingPasscode && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F8F5EB] px-4 py-3 border border-[#123D2E]/10">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#123D2E]/70">
                  Family Tracking Passcode
                </p>
                <p className="mt-0.5 font-mono text-lg font-bold tracking-widest text-[#0B2920]">
                  {createdEvent.trackingPasscode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyPasscode(createdEvent.trackingPasscode)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#123D2E] px-3.5 py-2 text-xs font-bold text-[#F8F5EB] hover:bg-[#0B2920]"
              >
                {copiedPasscode ? <Check className="h-3.5 w-3.5 text-[#D6AD55]" /> : <Copy className="h-3.5 w-3.5 text-[#D6AD55]" />}
                {copiedPasscode ? 'Copied' : 'Copy Passcode'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-[#123D2E]/10">
          <p className="text-xs font-medium text-[#123D2E]/65">Total Families</p>
          <p className="mt-1 font-serif text-2xl font-bold text-[#0B2920]">{stops.length}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-[#123D2E]/10">
          <p className="text-xs font-medium text-[#123D2E]/65 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" /> Completed
          </p>
          <p className="mt-1 font-serif text-2xl font-bold text-emerald-800">{completedCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-sm border border-[#123D2E]/10">
          <p className="text-xs font-medium text-[#123D2E]/65 flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-[#D6AD55]" /> Remaining
          </p>
          <p className="mt-1 font-serif text-2xl font-bold text-[#0B2920]">{remainingCount}</p>
        </div>
      </div>

      {/* Add / Edit Family & Interactive Map */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveFamily}
          className="rounded-2xl bg-white p-5 shadow-sm border border-[#123D2E]/15 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg font-bold text-[#0B2920]">
              {editingId ? 'Edit Family Stop' : 'Add Participating Family'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetFamilyForm}
                className="text-xs font-semibold text-[#123D2E]/70 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#123D2E]">Family Name</label>
            <input
              type="text"
              required
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              placeholder="e.g., Mr. & Mrs. Samuel Raj"
              className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/40 px-3.5 py-2.5 text-sm focus:border-[#D6AD55] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#123D2E]">Complete Address</label>
            <textarea
              required
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Plot / House No, Street, KPHB Phase, Hyderabad"
              className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/40 px-3.5 py-2 text-sm focus:border-[#D6AD55] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleGeocode}
              disabled={isGeocoding || !address.trim()}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#F8F5EB] px-3 py-1.5 text-xs font-semibold text-[#123D2E] border border-[#123D2E]/20 hover:border-[#D6AD55] disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {isGeocoding ? 'Locating...' : 'Convert Address to Coordinates'}
            </button>
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={isLocating}
              className="mt-2 ml-2 inline-flex items-center gap-1.5 rounded-xl bg-[#F8F5EB] px-3 py-1.5 text-xs font-semibold text-[#123D2E] border border-[#123D2E]/20 hover:border-[#D6AD55] disabled:opacity-50"
            >
              <MapPin className="h-3.5 w-3.5" />
              {isLocating ? 'Getting location...' : 'Use My Current Location'}
            </button>
            {geocodeStatus && (
              <p className="mt-1 text-[11px] text-[#123D2E]/75">{geocodeStatus}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#123D2E]">Latitude</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={latitude}
                placeholder="e.g. 17.4933"
                onChange={(e) => setLatitude(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/40 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#123D2E]">Longitude</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={longitude}
                placeholder="e.g. 78.3972"
                onChange={(e) => setLongitude(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/40 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#123D2E]">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Gate code, landmark, parking tip"
              className="mt-1 w-full rounded-xl border border-[#123D2E]/20 bg-[#F8F5EB]/40 px-3.5 py-2 text-sm"
            />
          </div>

          {formError && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={isSavingFamily}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#123D2E] py-3 text-sm font-bold text-[#F8F5EB] transition hover:bg-[#0B2920] disabled:opacity-60"
          >
            <Plus className="h-4 w-4 text-[#D6AD55]" />
            {isSavingFamily ? 'Saving...' : editingId ? 'Save Changes' : 'Add Family to Route'}
          </button>
        </form>

        {/* Interactive Route Map */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg font-bold text-[#0B2920]">
              Interactive Route Map
            </h3>
            <span className="text-xs text-[#123D2E]/65">Single common route</span>
          </div>
          <RouteMap
            stops={stops}
            currentStopId={currentDestination?.id}
            gpsLocation={gpsLocation}
            heightClass="h-80 lg:h-[420px]"
          />
        </div>
      </div>

      {/* Ordered Visiting List */}
      <section className="rounded-2xl bg-white shadow-sm border border-[#123D2E]/15 overflow-hidden">
        <div className="border-b border-[#123D2E]/10 px-5 py-4 flex items-center justify-between">
          <h3 className="font-serif text-lg font-bold text-[#0B2920]">
            Visiting Order ({stops.length} Houses)
          </h3>
          <span className="text-xs text-[#123D2E]/65">Use arrows to adjust order</span>
        </div>

        <div className="divide-y divide-[#123D2E]/10">
          {stops.map((stop, idx) => (
            <div
              key={stop.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-[#F8F5EB]/40"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    stop.status === 'completed'
                      ? 'bg-emerald-100 text-emerald-800'
                      : stop.id === currentDestination?.id
                        ? 'bg-[#D6AD55] text-[#0B2920]'
                        : 'bg-[#123D2E] text-[#F8F5EB]'
                  }`}
                >
                  {stop.status === 'completed' ? '✓' : stop.visitOrder}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-[#0B2920] truncate">
                    {stop.familyName}
                  </p>
                  <p className="text-xs text-[#123D2E]/75">{stop.address}</p>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-[#123D2E]/55">
                    <MapPin className="h-3 w-3" />
                    {stop.latitude.toFixed(4)}, {stop.longitude.toFixed(4)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                <button
                  type="button"
                  disabled={idx === 0 || stops[idx - 1].status !== stop.status}
                  onClick={() => onMoveOrder(stop.id, 'up')}
                  className="rounded-lg p-2 text-[#123D2E] hover:bg-[#F8F5EB] disabled:opacity-30"
                  title="Move up"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={
                    idx === stops.length - 1 || stops[idx + 1].status !== stop.status
                  }
                  onClick={() => onMoveOrder(stop.id, 'down')}
                  className="rounded-lg p-2 text-[#123D2E] hover:bg-[#F8F5EB] disabled:opacity-30"
                  title="Move down"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(stop)}
                  className="rounded-lg p-2 text-[#123D2E] hover:bg-[#F8F5EB]"
                  title="Edit family"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                {confirmDeleteId === stop.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleDelete(stop.id)}
                      disabled={deletingId !== null}
                      className="rounded-lg bg-red-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      {deletingId === stop.id ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[#123D2E]/70 hover:bg-[#F8F5EB]"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleDelete(stop.id)}
                    className="rounded-lg p-2 text-red-700 hover:bg-red-50"
                    title="Delete family"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
