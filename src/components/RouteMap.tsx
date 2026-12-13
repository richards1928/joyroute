import { lazy, Suspense } from 'react';
import type { RouteMapProps } from './RouteMapLeaflet';

// Leaflet (and the map code) is split into its own chunk and fetched the first time a
// map is rendered. Same component name and props as before, so Admin, Coordinator and
// Family screens use it unchanged.
const RouteMapLeaflet = lazy(() =>
  import('./RouteMapLeaflet').then((m) => ({ default: m.RouteMapLeaflet }))
);

export function RouteMap(props: RouteMapProps) {
  const heightClass = props.heightClass ?? 'h-72 sm:h-96';
  return (
    <Suspense
      fallback={
        <div
          role="status"
          className={`flex w-full items-center justify-center rounded-2xl border border-[#123D2E]/15 bg-[#123D2E]/5 text-sm text-[#123D2E]/60 ${heightClass}`}
        >
          Loading map…
        </div>
      }
    >
      <RouteMapLeaflet {...props} />
    </Suspense>
  );
}
