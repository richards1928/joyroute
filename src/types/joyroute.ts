export type StopStatus = 'pending' | 'completed';

export interface CarolEvent {
  id: string;
  name: string;
  churchName: string;
  tagline: string;
  eventDate: string;
  trackingPasscode?: string;
  isActive: boolean;
  createdAt: string;
}

export interface FamilyStop {
  id: string;
  eventId: string;
  familyName: string;
  address: string;
  latitude: number;
  longitude: number;
  visitOrder: number;
  status: StopStatus;
  completedAt?: string | null;
  notes?: string;
}

export interface LiveGpsLocation {
  eventId: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
  isSharing: boolean;
}

export type AppView = 'coordinator' | 'admin' | 'tracking';
