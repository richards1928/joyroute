// Leaflet map implementation. Loaded lazily through ./RouteMap so the Leaflet library is
// downloaded only when a map is actually shown (keeps the first page load small).
import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import type { FamilyStop, LiveGpsLocation } from '../types/joyroute';

export interface RouteMapProps {
  stops: FamilyStop[];
  currentStopId?: string | null;
  gpsLocation?: LiveGpsLocation | null;
  heightClass?: string;
  showAddresses?: boolean;
  /** Admin only: draft pin for the family being added/edited (drag it or tap the map). */
  pickLocation?: { latitude: number; longitude: number } | null;
  onPickLocation?: (latitude: number, longitude: number) => void;
  /**
   * Family tracking page only. When set, the carol car marker is kept separate from the
   * house markers (it glides to each new real GPS position without closing popups), the
   * family's own house is highlighted, and "Show carol car / Show whole route" buttons
   * are drawn over the map. Admin and Coordinator never pass this.
   */
  family?: {
    homeStopId?: string | null;
    /** 'none' = no real GPS position has ever been received: nothing is drawn. */
    vehicleStatus: 'live' | 'delayed' | 'paused' | 'none';
    /** Human time of the last real GPS update, for the faded "last known" marker. */
    vehicleUpdatedLabel?: string;
  };
}

const FAMILY_VEHICLE_STYLE = {
  live: { bg: '#D6AD55', border: '#0B2920', halo: 'rgba(214,173,85,0.45)', opacity: 1 },
  delayed: { bg: '#E9D3A1', border: '#8A6A1F', halo: 'rgba(214,173,85,0.2)', opacity: 0.85 },
  paused: { bg: '#C9CFC9', border: '#55675E', halo: 'rgba(85,103,94,0.18)', opacity: 0.8 },
} as const;

function familyVehicleIcon(status: 'live' | 'delayed' | 'paused'): L.DivIcon {
  const st = FAMILY_VEHICLE_STYLE[status];
  const pulse =
    status === 'live'
      ? '<span class="joyroute-car-pulse" style="position:absolute;inset:-10px;border-radius:9999px;background:rgba(214,173,85,0.35);"></span>'
      : '';
  return L.divIcon({
    className: 'joyroute-gps-marker',
    html: `<div style="position:relative;width:40px;height:40px;opacity:${st.opacity};">
      ${pulse}
      <div style="position:relative;width:40px;height:40px;border-radius:9999px;background:${st.bg};
        border:3px solid ${st.border};box-shadow:0 0 0 5px ${st.halo},0 4px 10px rgba(11,41,32,0.35);
        display:flex;align-items:center;justify-content:center;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${st.border}" stroke-width="2.2"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
          <circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>
        </svg>
      </div>
    </div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function RouteMapLeaflet({
  stops,
  currentStopId,
  gpsLocation,
  heightClass = 'h-72 sm:h-96',
  showAddresses = true,
  pickLocation = null,
  onPickLocation,
  family,
}: RouteMapProps) {
  const isFamily = Boolean(family);
  const homeStopId = family?.homeStopId ?? null;
  const vehicleStatus = family?.vehicleStatus ?? 'none';
  const vehicleUpdatedLabel = family?.vehicleUpdatedLabel ?? '';
  const vehicleMarkerRef = useRef<L.Marker | null>(null);
  const userMovedMapRef = useRef(false);
  const vehicleFittedRef = useRef(false);
  // Family mode: stops arrive as a new array on every poll. Redraw house markers only
  // when something visible actually changed, so open popups are not closed every 10 s.
  const stopsKey = useMemo(
    () =>
      stops
        .map((s) => `${s.id}:${s.latitude}:${s.longitude}:${s.visitOrder}:${s.status}:${s.familyName}`)
        .join('|'),
    [stops]
  );
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  // In family mode the car is drawn by its own effect, not the house-marker effect.
  const legacyGps = isFamily ? null : gpsLocation;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  // Re-fit the view only when the set of stops changes, not on every GPS update,
  // so people can zoom and pan while tracking.
  const lastFitKeyRef = useRef<string>('');
  const pickMarkerRef = useRef<L.Marker | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;
  const isPicking = Boolean(onPickLocation);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] =
      stops.length > 0
        ? [stops[0].latitude, stops[0].longitude]
        : [17.4933, 78.3972];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 14,
      zoomControl: true,
      // Family page: the mouse wheel scrolls the page instead of zooming the map.
      scrollWheelZoom: !isFamily,
    });
    if (isFamily) {
      map.on('dragstart', () => {
        userMovedMapRef.current = true;
      });
    }

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    // Keep tiles correct when the container changes size (rotation, panels opening).
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => map.invalidateSize({ pan: false }))
        : null;
    resizeObserver?.observe(containerRef.current);

    return () => {
      resizeObserver?.disconnect();
      pickMarkerRef.current = null;
      vehicleMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    const stops = stopsRef.current;
    const gpsLocation = legacyGps;

    group.clearLayers();

    const bounds: L.LatLngExpression[] = [];

    // Draw single common route polyline
    if (stops.length > 1) {
      const latLngs: L.LatLngExpression[] = stops.map((s) => [s.latitude, s.longitude]);
      L.polyline(latLngs, {
        color: '#123D2E',
        weight: 3.5,
        opacity: 0.75,
        dashArray: '8, 8',
      }).addTo(group);
    }

    // Draw numbered stop markers
    stops.forEach((stop) => {
      const isCurrent = stop.id === currentStopId;
      const isCompleted = stop.status === 'completed';

      const bgColor = isCurrent
        ? '#D6AD55'
        : isCompleted
          ? '#6B8F7E'
          : '#123D2E';
      const textColor = isCurrent ? '#0B2920' : '#F8F5EB';
      const isHome = isFamily && stop.id === homeStopId;
      const ring = isHome
        ? 'box-shadow: 0 0 0 3px #F8F5EB, 0 0 0 6px #0B2920;'
        : isCurrent
          ? 'box-shadow: 0 0 0 4px rgba(214,173,85,0.45);'
          : '';

      const icon = L.divIcon({
        className: 'joyroute-marker',
        html: `<div style="
          width: 30px;
          height: 30px;
          border-radius: 9999px;
          background: ${bgColor};
          color: ${textColor};
          border: 2px solid #F8F5EB;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 700;
          font-size: 12px;
          ${ring}
        ">${isCompleted ? '✓' : stop.visitOrder}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const marker = L.marker([stop.latitude, stop.longitude], {
        icon,
        zIndexOffset: isHome ? 500 : isCurrent ? 400 : 0,
      }).addTo(group);
      if (isHome) {
        marker.bindTooltip('Your house', {
          permanent: true,
          direction: 'top',
          offset: [0, -18],
          className: 'joyroute-home-tooltip',
        });
      }
      marker.bindPopup(
        `
        <div style="font-family: 'Plus Jakarta Sans', sans-serif; min-width: 180px;">
          <div style="font-size: 11px; font-weight: 700; color: #123D2E; text-transform: uppercase; letter-spacing: 0.05em;">
            Stop #${stop.visitOrder} ${isCurrent ? (isFamily ? '• Next house' : '• Current') : isCompleted ? (isFamily ? '• Visited' : '• Completed') : ''}
          </div>
          ${isHome ? '<div style="font-size: 11px; font-weight: 700; color: #8A6A1F; margin-top: 2px;">★ Your house</div>' : ''}
          <div style="font-weight: 700; font-size: 14px; margin-top: 2px; color: #0B2920;">
            ${escapeHtml(stop.familyName)}
          </div>
          ${
            showAddresses && stop.address
              ? `<div style="font-size: 12px; color: #374151; margin-top: 4px;">${escapeHtml(stop.address)}</div>`
              : ''
          }
        </div>
      `,
        { maxWidth: 240, autoPanPadding: [16, 16] }
      );

      bounds.push([stop.latitude, stop.longitude]);
    });

    // Draw lead vehicle live GPS marker
    if (gpsLocation?.isSharing) {
      const gpsIcon = L.divIcon({
        className: 'joyroute-gps-marker',
        html: `<div style="
          width: 22px;
          height: 22px;
          border-radius: 9999px;
          background: #D6AD55;
          border: 3px solid #0B2920;
          box-shadow: 0 0 0 6px rgba(214, 173, 85, 0.35);
        "></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      L.marker([gpsLocation.latitude, gpsLocation.longitude], { icon: gpsIcon })
        .addTo(group)
        .bindPopup('<strong>Carol Group Lead Vehicle</strong><br/>Live GPS Location');

      bounds.push([gpsLocation.latitude, gpsLocation.longitude]);
    }

    // Family mode: include the car (if a real position exists) in the first fit.
    const vehicle = vehicleMarkerRef.current;
    if (isFamily && vehicle) bounds.push(vehicle.getLatLng());

    const fitKey = stops.map((s) => `${s.id}:${s.latitude}:${s.longitude}`).join('|');
    const gpsKey = gpsLocation?.isSharing ? 'gps' : '';
    if (bounds.length > 0 && `${fitKey}#${gpsKey}` !== lastFitKeyRef.current) {
      lastFitKeyRef.current = `${fitKey}#${gpsKey}`;
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 15 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFamily ? stopsKey : stops, currentStopId, legacyGps, showAddresses, homeStopId, isFamily]);

  // Family mode: the carol car marker. Only a real GPS position from the database is ever
  // drawn; with no position at all ('none') nothing is shown. A paused or delayed signal is
  // drawn faded as the last known position, never as live.
  const vehicleLat = gpsLocation?.latitude;
  const vehicleLng = gpsLocation?.longitude;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isFamily) return;

    if (vehicleStatus === 'none' || vehicleLat === undefined || vehicleLng === undefined) {
      vehicleMarkerRef.current?.remove();
      vehicleMarkerRef.current = null;
      return;
    }

    const latLng = L.latLng(vehicleLat, vehicleLng);
    const popupHtml =
      vehicleStatus === 'live'
        ? '<strong>Carol car</strong><br/>Live location'
        : `<strong>Carol car</strong><br/>Last known location${
            vehicleUpdatedLabel ? ` · ${escapeHtml(vehicleUpdatedLabel)}` : ''
          }<br/><span style="color:#8A6A1F">${
            vehicleStatus === 'paused' ? 'Location sharing is paused' : 'Signal delayed'
          }</span>`;

    let marker = vehicleMarkerRef.current;
    if (!marker) {
      marker = L.marker(latLng, {
        icon: familyVehicleIcon(vehicleStatus),
        zIndexOffset: 1000,
        keyboard: true,
        title: 'Carol car',
      }).addTo(map);
      marker.bindPopup(popupHtml, { maxWidth: 240 });
      vehicleMarkerRef.current = marker;

      // First time the car appears: bring it into view unless the person has moved the map.
      if (!vehicleFittedRef.current && !userMovedMapRef.current) {
        vehicleFittedRef.current = true;
        const pts: L.LatLngExpression[] = stopsRef.current.map((s) => [s.latitude, s.longitude]);
        pts.push(latLng);
        map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 15 });
      }
    } else {
      marker.setLatLng(latLng);
      marker.setIcon(familyVehicleIcon(vehicleStatus));
      marker.setPopupContent(popupHtml);
    }
  }, [isFamily, vehicleStatus, vehicleLat, vehicleLng, vehicleUpdatedLabel]);

  const showVehicle = () => {
    const map = mapRef.current;
    const marker = vehicleMarkerRef.current;
    if (!map || !marker) return;
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 16), { animate: true });
  };

  const showWholeRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: L.LatLngExpression[] = stopsRef.current.map((s) => [s.latitude, s.longitude]);
    const marker = vehicleMarkerRef.current;
    if (marker) pts.push(marker.getLatLng());
    if (pts.length > 0) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 15 });
  };

  // Admin pin picking: tap the map to drop the pin, or drag the pin (works with touch).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isPicking) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      onPickRef.current?.(e.latlng.lat, e.latlng.lng);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [isPicking]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!isPicking || !pickLocation) {
      pickMarkerRef.current?.remove();
      pickMarkerRef.current = null;
      return;
    }

    const latLng: L.LatLngExpression = [pickLocation.latitude, pickLocation.longitude];
    if (!pickMarkerRef.current) {
      const pinIcon = L.divIcon({
        className: 'joyroute-pick-marker',
        html: `<div style="
          width: 36px;
          height: 36px;
          border-radius: 9999px 9999px 9999px 0;
          transform: rotate(-45deg);
          background: #D6AD55;
          border: 3px solid #0B2920;
          box-shadow: 0 4px 10px rgba(11,41,32,0.35);
        "></div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 36],
      });
      const marker = L.marker(latLng, {
        icon: pinIcon,
        draggable: true,
        autoPan: true,
        zIndexOffset: 1000,
      }).addTo(map);
      marker.bindTooltip('Drag to the gate of the house', { direction: 'top', offset: [0, -34] });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPickRef.current?.(pos.lat, pos.lng);
      });
      pickMarkerRef.current = marker;
    } else {
      pickMarkerRef.current.setLatLng(latLng);
    }

    if (!map.getBounds().pad(-0.1).contains(latLng)) {
      map.panTo(latLng);
    }
  }, [isPicking, pickLocation?.latitude, pickLocation?.longitude]);

  if (isFamily) {
    return (
      <div className="relative">
        <div
          ref={containerRef}
          className={`w-full rounded-2xl overflow-hidden border border-[#123D2E]/15 shadow-sm ${heightClass}`}
        />
        <div className="pointer-events-none absolute right-2 top-2 z-[500] flex max-w-[70%] flex-wrap justify-end gap-2">
          {vehicleStatus !== 'none' && (
            <button
              type="button"
              onClick={showVehicle}
              className="pointer-events-auto min-h-11 rounded-full bg-[#0B2920] px-4 text-sm font-semibold text-[#F8F5EB] shadow-lg ring-1 ring-[#D6AD55]/50"
            >
              Show carol car
            </button>
          )}
          <button
            type="button"
            onClick={showWholeRoute}
            className="pointer-events-auto min-h-11 rounded-full bg-[#F8F5EB] px-4 text-sm font-semibold text-[#0B2920] shadow-lg ring-1 ring-[#123D2E]/20"
          >
            Whole route
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-2xl overflow-hidden border border-[#123D2E]/15 shadow-sm ${heightClass}`}
    />
  );
}
