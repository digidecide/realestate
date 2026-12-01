import { db, PREVIEW } from './supabase';
import type { Property } from './types';

export const PARCEL_CHECKS = {
  boundary: ['Plot boundaries and dimensions', 'Record the survey sketch reference, parcel extent and any boundary discrepancy.'],
  roads: ['Road access and measurements', 'Record frontage, road width and route distance separately, with units. Note any access rights still to be confirmed.'],
  adjoining: ['Adjoining parcels', 'Record adjacent survey numbers or landmarks and their direction.'],
  ownership: ['Ownership history', 'Record the period and documents reviewed and any gaps. Leave personal names and private identifiers out of the public summary.'],
  guideline_value: ['Government guideline value', 'Record the rate, unit, land category and effective date.'],
  projects: ['Nearby and upcoming projects', 'Record the project, status, approximate distance and announcement or registration reference.'],
} as const;

export type ParcelCategory = keyof typeof PARCEL_CHECKS;
export type Coordinate = [number, number];
export const PARCEL_OUTCOMES = {
  documented: 'Documented finding',
  estimate: 'Map estimate',
  unavailable: 'Record unavailable',
} as const;
export type ParcelOutcome = keyof typeof PARCEL_OUTCOMES;
type ParcelReference = Pick<Property, 'district' | 'mandal' | 'village' | 'survey_number'>;

export interface ParcelFinding extends ParcelReference {
  property_id: string;
  category: ParcelCategory;
  outcome: ParcelOutcome;
  summary: string;
  source: string;
  checked_on: string;
  boundary: Coordinate[] | null;
}

export interface NearbyListing {
  id: string;
  title: string;
  price: number;
  distance_km: number;
}

export function parcelReference({ district, mandal, village, survey_number }: ParcelReference): ParcelReference {
  return { district, mandal, village, survey_number };
}

export function hasParcelReference(property: ParcelReference): boolean {
  return Object.values(parcelReference(property)).every((value) => value.trim() !== '');
}

export function matchesParcel(finding: ParcelReference, property: ParcelReference): boolean {
  return finding.district === property.district && finding.mandal === property.mandal &&
    finding.village === property.village && finding.survey_number === property.survey_number;
}

export function parseBoundary(text: string): Coordinate[] | null {
  const lines = text.trim().split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return null;

  const coordinates = lines.map((line): Coordinate => {
    const values = line.split(',').map((value) => value.trim());
    const [lat, lng] = values.map(Number);
    if (values.length !== 2 || values.some((value) => !value) ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('Enter one valid latitude, longitude pair per line.');
    }
    return [lat, lng];
  });
  if (coordinates.length > 1 && coordinates[0].join() === coordinates[coordinates.length - 1].join()) coordinates.pop();
  if (coordinates.length > 100 || new Set(coordinates.map((point) => point.join())).size < 3) {
    throw new Error('Enter between three and 100 boundary points, with at least three distinct points.');
  }
  return coordinates;
}

export async function parcelFindings(propertyId: string): Promise<ParcelFinding[]> {
  if (PREVIEW) return [];
  const { data, error } = await db().from('parcel_findings').select('*').eq('property_id', propertyId);
  if (error) throw error;
  return data as ParcelFinding[];
}

export async function nearbyListings(propertyId: string): Promise<NearbyListing[]> {
  if (PREVIEW) return [];
  const { data, error } = await db().rpc('nearby_parcel_listings', { listing_id: propertyId });
  if (error) throw error;
  return data as NearbyListing[];
}

export async function saveParcelFinding(finding: ParcelFinding) {
  const { error } = await db().from('parcel_findings').upsert(finding);
  if (error) throw error;
}

export async function removeParcelFinding(finding: ParcelFinding) {
  const { error } = await db().from('parcel_findings').delete()
    .eq('property_id', finding.property_id).eq('category', finding.category).select('property_id').single();
  if (error) throw error;
}

export interface ParcelLocationMatch extends ParcelReference {
  property_id: string;
  title: string;
}

export async function parcelsAtLocation(latitude: number, longitude: number): Promise<ParcelLocationMatch[]> {
  if (PREVIEW) return [];
  const { data, error } = await db().rpc('parcels_at_location', { latitude, longitude });
  if (error) throw error;
  return data as ParcelLocationMatch[];
}
