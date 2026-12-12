import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { FamilyStop, LiveGpsLocation } from '../types/joyroute';

interface RouteMapProps {
  stops: FamilyStop[];
  currentStopId?: string | null;
  gpsLocation?: LiveGpsLocation | null;
  heightClass?: string;
  showAddresses?: boolean;
  /** Admin only: draft pin for the family being added/edited (drag it or tap the map). */
  pickLocation?: { latitude: number; longitude: number } | null;
  onPickLocation?: (latitude: number, longitude: number) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function RouteMap({
  stops,
  currentStopId,
  gpsLocation,
  heightClass = 'h-72 sm:h-96',
  showAddresses = true,
  pickLocation = null,
  onPickLocation,
}: RouteMapProps) {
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
    });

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
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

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
      const ring = isCurrent ? 'box-shadow: 0 0 0 4px rgba(214,173,85,0.45);' : '';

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

      const marker = L.marker([stop.latitude, stop.longitude], { icon }).addTo(group);
      marker.bindPopup(
        `
        <div style="font-family: 'Plus Jakarta Sans', sans-serif; min-width: 180px;">
          <div style="font-size: 11px; font-weight: 700; color: #123D2E; text-transform: uppercase; letter-spacing: 0.05em;">
            Stop #${stop.visitOrder} ${isCurrent ? '• Current' : isCompleted ? '• Completed' : ''}
          </div>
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

    const fitKey = stops.map((s) => `${s.id}:${s.latitude}:${s.longitude}`).join('|');
    const gpsKey = gpsLocation?.isSharing ? 'gps' : '';
    if (bounds.length > 0 && `${fitKey}#${gpsKey}` !== lastFitKeyRef.current) {
      lastFitKeyRef.current = `${fitKey}#${gpsKey}`;
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 15 });
    }
  }, [stops, currentStopId, gpsLocation, showAddresses]);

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

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-2xl overflow-hidden border border-[#123D2E]/15 shadow-sm ${heightClass}`}
    />
  );
}
