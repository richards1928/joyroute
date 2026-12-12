import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_EVENT, DEFAULT_GPS, SEED_STOPS } from '../data/seedData';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';

const STORAGE_KEYS = {
  events: 'joyroute_events_v1',
  stops: 'joyroute_stops_v1',
  gps: 'joyroute_gps_v1',
};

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

export function useJoyrouteStore() {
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
      ? { ...DEFAULT_GPS, isSharing: false }
      : loadFromStorage<LiveGpsLocation>(STORAGE_KEYS.gps, DEFAULT_GPS)
  );
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(null);

  const activeEvent = useMemo(
    () => events.find((e) => e.isActive) ?? events[0] ?? DEFAULT_EVENT,
    [events]
  );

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

  // Supabase single source of truth fetch
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const client = supabase;

    const fetchInitial = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const { data: sessionData } = await client.auth.getSession();
        const isSignedIn = Boolean(sessionData.session);

        let mappedEvents: CarolEvent[] = [];

        if (isSignedIn) {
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

        setEvents(mappedEvents);

        const targetEventId =
          mappedEvents.find((e) => e.isActive)?.id ?? mappedEvents[0]?.id;

        if (!targetEventId) {
          setStops([]);
          setIsLoading(false);
          return;
        }

        if (isSignedIn) {
          const { data: stopRows, error: stopErr } = await client
            .from('family_stops')
            .select('*')
            .eq('event_id', targetEventId)
            .order('visit_order', { ascending: true });

          if (stopErr) throw stopErr;

          const mappedStops: FamilyStop[] = (stopRows ?? []).map((row) => ({
            id: row.id,
            eventId: row.event_id,
            familyName: row.family_name,
            address: row.address,
            latitude: row.latitude,
            longitude: row.longitude,
            visitOrder: row.visit_order,
            status: row.status,
            completedAt: row.completed_at,
            notes: row.notes ?? undefined,
          }));
          setStops(mappedStops);
        } else {
          setStops([]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load data from Supabase.');
        setStops([]);
      } finally {
        setIsLoading(false);
      }
    };

    void fetchInitial();
  }, []);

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

  const markCurrentCompleted = useCallback(async () => {
    if (!currentDestination) return;
    const completedAt = new Date().toISOString();

    setStops((prev) =>
      prev.map((stop) =>
        stop.id === currentDestination.id
          ? { ...stop, status: 'completed', completedAt }
          : stop
      )
    );

    if (isSupabaseConfigured && supabase) {
      const { error: updateErr } = await supabase
        .from('family_stops')
        .update({ status: 'completed', completed_at: completedAt })
        .eq('id', currentDestination.id);
      if (updateErr) setError(updateErr.message);
    }
  }, [currentDestination]);

  const undoStopCompleted = useCallback(async (stopId: string) => {
    setStops((prev) =>
      prev.map((stop) =>
        stop.id === stopId ? { ...stop, status: 'pending', completedAt: null } : stop
      )
    );

    if (isSupabaseConfigured && supabase) {
      const { error: undoErr } = await supabase
        .from('family_stops')
        .update({ status: 'pending', completed_at: null })
        .eq('id', stopId);
      if (undoErr) setError(undoErr.message);
    }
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

        if (insertErr) {
          setError(insertErr.message);
          throw new Error(insertErr.message);
        }

        const confirmedStop: FamilyStop = {
          id: inserted.id,
          eventId: inserted.event_id,
          familyName: inserted.family_name,
          address: inserted.address,
          latitude: inserted.latitude,
          longitude: inserted.longitude,
          visitOrder: inserted.visit_order,
          status: inserted.status,
          completedAt: inserted.completed_at,
          notes: inserted.notes ?? undefined,
        };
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

  const updateFamilyStop = useCallback(
    async (
      stopId: string,
      updates: Partial<Pick<FamilyStop, 'familyName' | 'address' | 'latitude' | 'longitude' | 'notes'>>
    ) => {
      setStops((prev) =>
        prev.map((stop) => (stop.id === stopId ? { ...stop, ...updates } : stop))
      );

      if (isSupabaseConfigured && supabase) {
        const { error: updateErr } = await supabase
          .from('family_stops')
          .update({
            family_name: updates.familyName,
            address: updates.address,
            latitude: updates.latitude,
            longitude: updates.longitude,
            notes: updates.notes,
          })
          .eq('id', stopId);
        if (updateErr) setError(updateErr.message);
      }
    },
    []
  );

  const deleteFamilyStop = useCallback(
    async (stopId: string) => {
      setStops((prev) => {
        const remaining = prev.filter((s) => s.id !== stopId);
        let order = 1;
        return remaining.map((s) =>
          s.eventId === activeEvent.id ? { ...s, visitOrder: order++ } : s
        );
      });

      if (isSupabaseConfigured && supabase) {
        const { error: delErr } = await supabase
          .from('family_stops')
          .delete()
          .eq('id', stopId);
        if (delErr) setError(delErr.message);
      }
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
        const results = await Promise.all(
          reindexed.map((s) =>
            supabase!
              .from('family_stops')
              .update({ visit_order: s.visitOrder })
              .eq('id', s.id)
          )
        );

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
            const mapped: FamilyStop[] = freshRows.map((row) => ({
              id: row.id,
              eventId: row.event_id,
              familyName: row.family_name,
              address: row.address,
              latitude: row.latitude,
              longitude: row.longitude,
              visitOrder: row.visit_order,
              status: row.status,
              completedAt: row.completed_at,
              notes: row.notes ?? undefined,
            }));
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
        const { data: inserted, error: createErr } = await supabase
          .from('carol_events')
          .insert({
            name: input.name.trim(),
            church_name: "CSI St. Paul's Church, KPHB",
            tagline: 'One Journey. Many Homes. Endless Joy.',
            event_date: input.eventDate,
            tracking_passcode: passcode,
            is_active: true,
          })
          .select()
          .single();

        if (createErr) {
          setError(createErr.message);
          throw new Error(createErr.message);
        }

        // Deactivate previous active events only after the new event is confirmed
        await supabase
          .from('carol_events')
          .update({ is_active: false })
          .neq('id', inserted.id);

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
    []
  );

  const updateGpsLocation = useCallback(
    async (latitude: number, longitude: number, isSharing: boolean) => {
      const updated: LiveGpsLocation = {
        eventId: activeEvent.id,
        latitude,
        longitude,
        isSharing,
        updatedAt: new Date().toISOString(),
      };
      setGpsLocation(updated);

      if (isSupabaseConfigured && supabase) {
        const { error: gpsErr } = await supabase.from('live_gps_locations').upsert({
          event_id: updated.eventId,
          latitude: updated.latitude,
          longitude: updated.longitude,
          is_sharing: updated.isSharing,
          updated_at: updated.updatedAt,
        });
        if (gpsErr) setError(gpsErr.message);
      }
    },
    [activeEvent.id]
  );

  return {
    activeEvent,
    events,
    eventStops,
    pendingStops,
    completedStops,
    currentDestination,
    nextDestination,
    gpsLocation,
    isLoading,
    error,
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
