import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { FamilyStop, LiveGpsLocation } from '../types/joyroute';

interface RouteMapProps {
  stops: FamilyStop[];
  currentStopId?: string | null;
  gpsLocation?: LiveGpsLocation | null;
  heightClass?: string;
  showAddresses?: boolean;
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
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  // Re-fit the view only when the set of stops changes, not on every GPS update,
  // so people can zoom and pan while tracking.
  const lastFitKeyRef = useRef<string>('');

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

    return () => {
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
      marker.bindPopup(`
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
      `);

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

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-2xl overflow-hidden border border-[#123D2E]/15 shadow-sm ${heightClass}`}
    />
  );
}
