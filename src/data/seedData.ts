import type { CarolEvent, FamilyStop, LiveGpsLocation } from '../types/joyroute';

export const DEFAULT_EVENT: CarolEvent = {
  id: 'evt-carols-2026',
  name: 'Christmas Carols 2026',
  churchName: "CSI St. Paul's Church, KPHB",
  tagline: 'One Journey. Many Homes. Endless Joy.',
  eventDate: '2026-12-20',
  isActive: true,
  createdAt: '2026-12-01T10:00:00.000Z',
};

export const SEED_STOPS: FamilyStop[] = [
  {
    id: 'stop-1',
    eventId: 'evt-carols-2026',
    familyName: 'Mr. & Mrs. Samuel Raj',
    address: 'Plot 42, Road No. 3, KPHB Phase 1, Kukatpally, Hyderabad 500072',
    latitude: 17.4948,
    longitude: 78.3996,
    visitOrder: 1,
    status: 'pending',
  },
  {
    id: 'stop-2',
    eventId: 'evt-carols-2026',
    familyName: 'Dr. Grace & Family',
    address: 'H.No 15-24-108, MIG Colony, KPHB Phase 2, Hyderabad 500072',
    latitude: 17.4912,
    longitude: 78.4024,
    visitOrder: 2,
    status: 'pending',
  },
  {
    id: 'stop-3',
    eventId: 'evt-carols-2026',
    familyName: 'Mr. Ebenezer & Mrs. Priscilla',
    address: 'Flat 302, Shalom Residency, KPHB Phase 3, Hyderabad 500072',
    latitude: 17.4885,
    longitude: 78.3968,
    visitOrder: 3,
    status: 'pending',
  },
  {
    id: 'stop-4',
    eventId: 'evt-carols-2026',
    familyName: 'Mrs. Martha & Family',
    address: 'Plot 19, HIG Block, KPHB Phase 4, Near Forum Mall, Hyderabad 500072',
    latitude: 17.4847,
    longitude: 78.3895,
    visitOrder: 4,
    status: 'pending',
  },
  {
    id: 'stop-5',
    eventId: 'evt-carols-2026',
    familyName: 'Mr. David & Mrs. Ruth',
    address: 'H.No 8-12, KPHB Phase 6, Temple Bus Stop Road, Hyderabad 500085',
    latitude: 17.4979,
    longitude: 78.3872,
    visitOrder: 5,
    status: 'pending',
  },
];

export const DEFAULT_GPS: LiveGpsLocation = {
  eventId: 'evt-carols-2026',
  latitude: 17.4933,
  longitude: 78.3972,
  updatedAt: new Date().toISOString(),
  isSharing: false,
};
