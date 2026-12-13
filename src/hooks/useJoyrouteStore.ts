import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_EVENT, DEFAULT_GPS, SEED_STOPS } from '../data/seedData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';

const STORAGE_KEYS = {
  events: 'joyroute_events_v1',
  stops: 'joyroute_stops_v1',
  gps: 'joyroute_gps_v1',
};

// The family's own device remembers the tracking passcode it entered, so a
// refresh or re-opened link does not ask again. Re-checked by Supabase on every load.
const TRACKING_PASSCODE_KEY = 'joyroute_tracking_passcode';

// How often every screen re-reads the route and GPS from Supabase (default).
// Callers can pass a different interval (the family tracking page uses 10 s).
const DEFAULT_POLL_INTERVAL_MS = 15000;

// Placeholder used when the database has no GPS row yet. It carries NO timestamp
// (updatedAt: '') so no screen can show a fake "last update" time, and
// isSharing: false so no map draws its (non-real) coordinates.
const NO_GPS_FIX: LiveGpsLocation = { ...DEFAULT_GPS, isSharing: false, updatedAt: '' };

// Demo mode only (Supabase not configured). Never used against the real database.
const DEMO_TRACKING_PASSCODE = 'JOY2026';

function generateSecurePasscode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function readStoredPasscode(): string | null {
  try {
    return isSupabaseConfigured
      ? localStorage.getItem(TRACKING_PASSCODE_KEY)
      : sessionStorage.getItem(TRACKING_PASSCODE_KEY);
  } catch {
    return null;
  }
}

interface StopRow {
  id: string;
  event_id: string;
  family_name: string;
  address?: string | null;
  latitude: number;
  longitude: number;
  visit_order: number;
  status: FamilyStop['status'];
  completed_at: string | null;
  notes?: string | null;
}

interface GpsRow {
  event_id: string;
  latitude: number;
  longitude: number;
  is_sharing: boolean;
  updated_at: string;
}

function mapStopRow(row: StopRow): FamilyStop {
  return {
    id: row.id,
    eventId: row.event_id,
    familyName: row.family_name,
    // The public tracking RPC never returns addresses or notes.
    address: row.address ?? '',
    latitude: row.latitude,
    longitude: row.longitude,
    visitOrder: row.visit_order,
    status: row.status,
    completedAt: row.completed_at,
    notes: row.notes ?? undefined,
  };
}

interface CarolEventRow {
  id: string;
  name: string;
  church_name: string;
  tagline: string;
  event_date: string;
  tracking_passcode: string;
  is_active: boolean;
  created_at: string;
}

function createEventErrorMessage(err: { code?: string; message?: string } | null): string {
  const prefix = 'New event was not created; the current event is still active.';
  if (!err) return `${prefix} The database returned no event.`;
  switch (err.code) {
    case 'PGRST202':
      return `${prefix} The database is missing create_carol_event(). Apply migration 20261213110000_create_carol_event_rpc.sql.`;
    case '42501':
      return `${prefix} Only church administrators can create events. Please sign in again.`;
    case '23505':
      return `${prefix} Another event was being created at the same time. Refresh and try again.`;
    default:
      return `${prefix} ${err.message ?? 'Unknown database error.'}`;
  }
}

function mapGpsRow(row: GpsRow): LiveGpsLocation {
  return {
    eventId: row.event_id,
    latitude: row.latitude,
    longitude: row.longitude,
    isSharing: row.is_sharing,
    updatedAt: row.updated_at,
  };
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return fallback;
}

export function useJoyrouteStore(options: { pollIntervalMs?: number } = {}) {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const [events, setEvents] = useState<CarolEvent[]>(() =>
    isSupabaseConfigured
      ? []
      : loadFromStorage<CarolEvent[]>(STORAGE_KEYS.events, [DEFAULT_EVENT])
  );
  const [stops, setStops] = useState<FamilyStop[]>(() =>
    isSupabaseConfigured
      ? []
      : loadFromStorage<FamilyStop[]>(STORAGE_KEYS.stops, SEED_STOPS)
  );
  const [gpsLocation, setGpsLocation] = useState<LiveGpsLocation>(() =>
    isSupabaseConfigured
      ? NO_GPS_FIX
      : loadFromStorage<LiveGpsLocation>(STORAGE_KEYS.gps, NO_GPS_FIX)
  );
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [trackingPasscode, setTrackingPasscode] = useState<string | null>(readStoredPasscode);

  // Refs read by the polling loop, so it always sees the latest values.
  const passcodeRef = useRef<string | null>(trackingPasscode);
  // True while THIS device is broadcasting GPS: its own position is fresher than the DB copy.
  const localSharingRef = useRef(false);
  // Bumped around every write. A load that overlaps a write is discarded (the next poll re-syncs).
  const mutationVersionRef = useRef(0);
  const bumpMutation = () => {
    mutationVersionRef.current += 1;
  };

  const activeEvent = useMemo(
    () => events.find((e) => e.isActive) ?? events[0] ?? DEFAULT_EVENT,
    [events]
  );
  const hasRealEvent = events.length > 0;

  // Persist to localStorage ONLY in explicit demo mode (when Supabase is not configured)
  useEffect(() => {
    if (isSupabaseConfigured) {
      localStorage.removeItem(STORAGE_KEYS.events);
      localStorage.removeItem(STORAGE_KEYS.stops);
      localStorage.removeItem(STORAGE_KEYS.gps);
      return;
    }
    localStorage.setItem(STORAGE_KEYS.events, JSON.stringify(events));
  }, [events]);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    localStorage.setItem(STORAGE_KEYS.stops, JSON.stringify(stops));
  }, [stops]);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    localStorage.setItem(STORAGE_KEYS.gps, JSON.stringify(gpsLocation));
  }, [gpsLocation]);

  /**
   * Loads events, stops and GPS from Supabase (single source of truth).
   * - Admin session: reads tables directly (RLS: is_admin()).
   * - Everyone else: public RPCs; route + GPS only with a valid tracking passcode.
   * silent = background poll: no spinner; a failure goes to syncError and the
   * last good data stays on screen.
   */
  const loadData = useCallback(async (silent = false) => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;
    const startVersion = mutationVersionRef.current;
    if (!silent) setIsLoading(true);

    try {
      const { data: sessionData } = await client.auth.getSession();
      let admin = false;
      if (sessionData.session) {
        const { data: adminFlag, error: adminErr } = await client.rpc('is_admin');
        if (adminErr) throw adminErr;
        admin = Boolean(adminFlag);
      }

      let mappedEvents: CarolEvent[] = [];
      if (admin) {
        const { data: eventRows, error: eventErr } = await client
          .from('carol_events')
          .select('*')
          .order('created_at', { ascending: false });
        if (eventErr) throw eventErr;
        mappedEvents = (eventRows ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          churchName: row.church_name,
          tagline: row.tagline,
          eventDate: row.event_date,
          trackingPasscode: row.tracking_passcode,
          isActive: row.is_active,
          createdAt: row.created_at,
        }));
      } else {
        const { data: publicEventRows, error: pubEventErr } = await client.rpc(
          'get_public_active_event'
        );
        if (pubEventErr) throw pubEventErr;
        mappedEvents = (publicEventRows ?? []).map(
          (row: {
            id: string;
            name: string;
            church_name: string;
            tagline: string;
            event_date: string;
            is_active: boolean;
          }) => ({
            id: row.id,
            name: row.name,
            churchName: row.church_name,
            tagline: row.tagline,
            eventDate: row.event_date,
            isActive: row.is_active,
            createdAt: '',
          })
        );
      }

      const targetEventId =
        mappedEvents.find((e) => e.isActive)?.id ?? mappedEvents[0]?.id;

      let nextStops: FamilyStop[] = [];
      let nextGps: LiveGpsLocation | null = null;

      if (targetEventId && admin) {
        const [stopRes, gpsRes] = await Promise.all([
          client
            .from('family_stops')
            .select('*')
            .eq('event_id', targetEventId)
            .order('visit_order', { ascending: true }),
          client
            .from('live_gps_locations')
            .select('*')
            .eq('event_id', targetEventId)
            .maybeSingle(),
        ]);
        if (stopRes.error) throw stopRes.error;
        if (gpsRes.error) throw gpsRes.error;
        nextStops = ((stopRes.data ?? []) as StopRow[]).map(mapStopRow);
        nextGps = gpsRes.data ? mapGpsRow(gpsRes.data as GpsRow) : null;
      } else if (targetEventId && passcodeRef.current) {
        const passcode = passcodeRef.current;
        const [stopRes, gpsRes] = await Promise.all([
          client.rpc('get_public_route_stops', {
            p_event_id: targetEventId,
            p_passcode: passcode,
          }),
          client.rpc('get_public_live_gps', {
            p_event_id: targetEventId,
            p_passcode: passcode,
          }),
        ]);
        if (stopRes.error) throw stopRes.error;
        if (gpsRes.error) throw gpsRes.error;
        nextStops = ((stopRes.data ?? []) as StopRow[]).map(mapStopRow);
        const gpsRows = (gpsRes.data ?? []) as GpsRow[];
        nextGps = gpsRows[0] ? mapGpsRow(gpsRows[0]) : null;
      }

      // A write happened while this load was in flight: its result may be stale.
      if (mutationVersionRef.current !== startVersion) return;

      setIsAdmin(admin);
      setEvents(mappedEvents);
      setStops(nextStops);
      if (!localSharingRef.current) {
        setGpsLocation(
          nextGps ?? { ...NO_GPS_FIX, eventId: targetEventId ?? '' }
        );
      }
      setLastSyncedAt(new Date().toISOString());
      setSyncError(null);
    } catch (err) {
      const msg = errorMessage(err, 'Failed to load data from Supabase.');
      if (silent) {
        setSyncError(msg);
      } else {
        setError(msg);
      }
      // Keep the last good data on screen rather than blanking the route.
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  // Initial load, reload on sign-in / sign-out, background polling.
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    void loadData(false);

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((authEvent) => {
      if (authEvent === 'SIGNED_IN' || authEvent === 'SIGNED_OUT' || authEvent === 'USER_UPDATED') {
        // Deferred: calling Supabase inside this callback can deadlock the auth lock.
        setTimeout(() => void loadData(false), 0);
      }
    });

    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadData(true);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadData]);

  // Background polling (own effect so changing the interval does not re-run the initial load).
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadData(true);
    }, pollIntervalMs);
    return () => window.clearInterval(interval);
  }, [loadData, pollIntervalMs]);

  const refresh = useCallback(() => loadData(false), [loadData]);
  const clearError = useCallback(() => setError(null), []);

  const eventStops = useMemo(
    () =>
      stops
        .filter((s) => s.eventId === activeEvent.id)
        .sort((a, b) => a.visitOrder - b.visitOrder),
    [stops, activeEvent.id]
  );

  const pendingStops = useMemo(
    () => eventStops.filter((s) => s.status === 'pending'),
    [eventStops]
  );

  const completedStops = useMemo(
    () => eventStops.filter((s) => s.status === 'completed'),
    [eventStops]
  );

  const currentDestination = pendingStops[0] ?? null;
  const nextDestination = pendingStops[1] ?? null;

  /**
   * Family tracking: checks the passcode with Supabase (get_public_route_stops).
   * The passcode is only remembered after the database accepts it.
   */
  const verifyTrackingPasscode = useCallback(
    async (input: string): Promise<{ ok: boolean; message?: string }> => {
      const code = input.trim().toUpperCase();
      if (!code) return { ok: false, message: 'Please enter the tracking passcode.' };

      if (!isSupabaseConfigured || !supabase) {
        const expected = (activeEvent.trackingPasscode ?? DEMO_TRACKING_PASSCODE).toUpperCase();
        if (code !== expected) {
          return {
            ok: false,
            message: 'Incorrect tracking passcode. Please check with the church coordinator.',
          };
        }
        sessionStorage.setItem(TRACKING_PASSCODE_KEY, code);
        passcodeRef.current = code;
        setTrackingPasscode(code);
        return { ok: true };
      }

      if (!hasRealEvent) {
        return { ok: false, message: 'There is no active carol event right now. Please try again shortly.' };
      }

      const { data, error: rpcErr } = await supabase.rpc('get_public_route_stops', {
        p_event_id: activeEvent.id,
        p_passcode: code,
      });
      if (rpcErr) {
        return { ok: false, message: `Could not check the passcode: ${rpcErr.message}` };
      }
      const rows = (data ?? []) as StopRow[];
      if (rows.length === 0) {
        return {
          ok: false,
          message:
            'Incorrect tracking passcode (or no houses have been added yet). Please check with the church coordinator.',
        };
      }

      try {
        localStorage.setItem(TRACKING_PASSCODE_KEY, code);
      } catch {
        // storage unavailable (private browsing): passcode kept for this page only
      }
      passcodeRef.current = code;
      setTrackingPasscode(code);
      setStops(rows.map(mapStopRow));
      void loadData(true);
      return { ok: true };
    },
    [activeEvent.id, activeEvent.trackingPasscode, hasRealEvent, loadData]
  );

  const forgetTrackingPasscode = useCallback(() => {
    try {
      localStorage.removeItem(TRACKING_PASSCODE_KEY);
      sessionStorage.removeItem(TRACKING_PASSCODE_KEY);
    } catch {
      // ignore
    }
    passcodeRef.current = null;
    setTrackingPasscode(null);
    if (isSupabaseConfigured && !isAdmin) setStops([]);
  }, [isAdmin]);

  /** Marks the current house completed. The screen advances only after Supabase confirms. */
  const markCurrentCompleted = useCallback(async (): Promise<boolean> => {
    if (!currentDestination) return false;
    const target = currentDestination;
    const completedAt = new Date().toISOString();

    if (isSupabaseConfigured && supabase) {
      bumpMutation();
      const { data, error: updateErr } = await supabase
        .from('family_stops')
        .update({ status: 'completed', completed_at: completedAt })
        .eq('id', target.id)
        .select('id');
      bumpMutation();
      if (updateErr) {
        setError(`Could not mark "${target.familyName}" as completed: ${updateErr.message}`);
        return false;
      }
      if (!data || data.length === 0) {
        setError(
          `"${target.familyName}" was not saved. Make sure this phone is signed in with the admin account.`
        );
        return false;
      }
    }

    setStops((prev) =>
      prev.map((stop) =>
        stop.id === target.id ? { ...stop, status: 'completed', completedAt } : stop
      )
    );
    return true;
  }, [currentDestination]);

  const undoStopCompleted = useCallback(async (stopId: string): Promise<boolean> => {
    if (isSupabaseConfigured && supabase) {
      bumpMutation();
      const { data, error: undoErr } = await supabase
        .from('family_stops')
        .update({ status: 'pending', completed_at: null })
        .eq('id', stopId)
        .select('id');
      bumpMutation();
      if (undoErr) {
        setError(`Could not undo completion: ${undoErr.message}`);
        return false;
      }
      if (!data || data.length === 0) {
        setError('Undo was not saved. Make sure this phone is signed in with the admin account.');
        return false;
      }
    }

    setStops((prev) =>
      prev.map((stop) =>
        stop.id === stopId ? { ...stop, status: 'pending', completedAt: null } : stop
      )
    );
    return true;
  }, []);

  const addFamilyStop = useCallback(
    async (input: {
      familyName: string;
      address: string;
      latitude: number;
      longitude: number;
      notes?: string;
    }) => {
      const nextOrder =
        eventStops.length > 0
          ? Math.max(...eventStops.map((s) => s.visitOrder)) + 1
          : 1;

      if (isSupabaseConfigured && supabase) {
        if (events.length === 0) {
          const msg =
            'No active carol event found in Supabase. Please create a Carol Event first.';
          setError(msg);
          throw new Error(msg);
        }

        const newId = crypto.randomUUID();
        bumpMutation();
        const { data: inserted, error: insertErr } = await supabase
          .from('family_stops')
          .insert({
            id: newId,
            event_id: activeEvent.id,
            family_name: input.familyName.trim(),
            address: input.address.trim(),
            latitude: input.latitude,
            longitude: input.longitude,
            visit_order: nextOrder,
            status: 'pending',
            notes: input.notes?.trim() || null,
          })
          .select()
          .single();
        bumpMutation();

        if (insertErr) {
          setError(insertErr.message);
          throw new Error(insertErr.message);
        }

        const confirmedStop = mapStopRow(inserted as StopRow);
        setStops((prev) => [...prev, confirmedStop]);
        return;
      }

      const newStop: FamilyStop = {
        id: `stop-${Date.now()}`,
        eventId: activeEvent.id,
        familyName: input.familyName.trim(),
        address: input.address.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
        visitOrder: nextOrder,
        status: 'pending',
        notes: input.notes?.trim() || undefined,
      };
      setStops((prev) => [...prev, newStop]);
    },
    [activeEvent.id, eventStops, events.length]
  );

  /** Saves edits; the screen changes only after Supabase confirms. Throws on failure. */
  const updateFamilyStop = useCallback(
    async (
      stopId: string,
      updates: Partial<Pick<FamilyStop, 'familyName' | 'address' | 'latitude' | 'longitude' | 'notes'>>
    ) => {
      if (isSupabaseConfigured && supabase) {
        bumpMutation();
        const { data, error: updateErr } = await supabase
          .from('family_stops')
          .update({
            family_name: updates.familyName?.trim(),
            address: updates.address?.trim(),
            latitude: updates.latitude,
            longitude: updates.longitude,
            notes: updates.notes === undefined ? undefined : updates.notes.trim() || null,
          })
          .eq('id', stopId)
          .select()
          .single();
        bumpMutation();
        if (updateErr) {
          setError(updateErr.message);
          throw new Error(updateErr.message);
        }
        const confirmed = mapStopRow(data as StopRow);
        setStops((prev) => prev.map((stop) => (stop.id === stopId ? confirmed : stop)));
        return;
      }

      setStops((prev) =>
        prev.map((stop) => (stop.id === stopId ? { ...stop, ...updates } : stop))
      );
    },
    []
  );

  /** Deletes a stop after Supabase confirms. Remaining stops keep their saved order. */
  const deleteFamilyStop = useCallback(
    async (stopId: string): Promise<boolean> => {
      if (isSupabaseConfigured && supabase) {
        bumpMutation();
        const { data, error: delErr } = await supabase
          .from('family_stops')
          .delete()
          .eq('id', stopId)
          .select('id');
        bumpMutation();
        if (delErr) {
          setError(`Could not delete family: ${delErr.message}`);
          return false;
        }
        if (!data || data.length === 0) {
          setError('Delete was not saved. Make sure you are signed in with the admin account.');
          return false;
        }
        setStops((prev) => prev.filter((s) => s.id !== stopId));
        return true;
      }

      setStops((prev) => {
        const remaining = prev.filter((s) => s.id !== stopId);
        let order = 1;
        return remaining.map((s) =>
          s.eventId === activeEvent.id ? { ...s, visitOrder: order++ } : s
        );
      });
      return true;
    },
    [activeEvent.id]
  );

  const moveStopOrder = useCallback(
    async (stopId: string, direction: 'up' | 'down') => {
      const ordered = [...eventStops];
      const index = ordered.findIndex((s) => s.id === stopId);
      if (index === -1) return;

      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= ordered.length) return;

      // Prevent completed stops from crossing into pending stops (and vice versa)
      if (ordered[index].status !== ordered[targetIndex].status) return;

      const [moved] = ordered.splice(index, 1);
      ordered.splice(targetIndex, 0, moved);

      const reindexed = ordered.map((s, idx) => ({ ...s, visitOrder: idx + 1 }));

      if (isSupabaseConfigured && supabase) {
        bumpMutation();
        const results = await Promise.all(
          reindexed.map((s) =>
            supabase!
              .from('family_stops')
              .update({ visit_order: s.visitOrder })
              .eq('id', s.id)
          )
        );
        bumpMutation();

        const failed = results.find((r) => r.error);
        if (failed?.error) {
          setError(failed.error.message);
          // Re-fetch latest stop order from Supabase so UI stays consistent with DB
          const { data: freshRows } = await supabase
            .from('family_stops')
            .select('*')
            .eq('event_id', activeEvent.id)
            .order('visit_order', { ascending: true });

          if (freshRows) {
            const mapped = (freshRows as StopRow[]).map(mapStopRow);
            setStops((prev) => [
              ...prev.filter((s) => s.eventId !== activeEvent.id),
              ...mapped,
            ]);
          }
          return;
        }
      }

      setStops((prev) => {
        const otherEvents = prev.filter((s) => s.eventId !== activeEvent.id);
        return [...otherEvents, ...reindexed];
      });
    },
    [activeEvent.id, eventStops]
  );

  const createCarolEvent = useCallback(
    async (input: { name: string; eventDate: string }): Promise<CarolEvent> => {
      const passcode = generateSecurePasscode(8);

      if (isSupabaseConfigured && supabase) {
        // One database transaction (create_carol_event RPC): deactivates the current
        // event and inserts the new one together. On any error nothing changes,
        // so the previous event stays active.
        bumpMutation();
        const { data, error: createErr } = await supabase.rpc('create_carol_event', {
          p_name: input.name.trim(),
          p_event_date: input.eventDate,
          p_tracking_passcode: passcode,
        });
        bumpMutation();

        const inserted = data as CarolEventRow | null;
        if (createErr || !inserted?.id) {
          const msg = createEventErrorMessage(createErr);
          setError(msg);
          // Re-sync with the database so the screen matches what is really active.
          void loadData(true);
          throw new Error(msg);
        }

        const confirmedEvent: CarolEvent = {
          id: inserted.id,
          name: inserted.name,
          churchName: inserted.church_name,
          tagline: inserted.tagline,
          eventDate: inserted.event_date,
          trackingPasscode: inserted.tracking_passcode,
          isActive: inserted.is_active,
          createdAt: inserted.created_at,
        };

        setEvents((prev) => [
          confirmedEvent,
          ...prev.map((e) => ({ ...e, isActive: false })),
        ]);
        return confirmedEvent;
      }

      const newEvent: CarolEvent = {
        id: `evt-${Date.now()}`,
        name: input.name.trim(),
        churchName: "CSI St. Paul's Church, KPHB",
        tagline: 'One Journey. Many Homes. Endless Joy.',
        eventDate: input.eventDate,
        trackingPasscode: passcode,
        isActive: true,
        createdAt: new Date().toISOString(),
      };

      setEvents((prev) => [
        newEvent,
        ...prev.map((e) => ({ ...e, isActive: false })),
      ]);
      return newEvent;
    },
    [loadData]
  );

  const updateGpsLocation = useCallback(
    async (latitude: number, longitude: number, isSharing: boolean) => {
      localSharingRef.current = isSharing;
      const updated: LiveGpsLocation = {
        eventId: activeEvent.id,
        latitude,
        longitude,
        isSharing,
        updatedAt: new Date().toISOString(),
      };
      setGpsLocation(updated);

      if (isSupabaseConfigured && supabase) {
        if (!hasRealEvent) {
          setError('GPS not sent: no active carol event is loaded on this phone.');
          return;
        }
        const { error: gpsErr } = await supabase.from('live_gps_locations').upsert({
          event_id: updated.eventId,
          latitude: updated.latitude,
          longitude: updated.longitude,
          is_sharing: updated.isSharing,
          updated_at: updated.updatedAt,
        });
        if (gpsErr) setError(`GPS update not saved: ${gpsErr.message}`);
      }
    },
    [activeEvent.id, hasRealEvent]
  );

  return {
    activeEvent,
    events,
    hasRealEvent,
    eventStops,
    pendingStops,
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
    refresh,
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
  };
}
