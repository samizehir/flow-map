import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js'

import type { FlowFeature, LineGeometry } from '../types'

/**
 * Supabase client, or null when the app has not been configured with a
 * project.
 *
 * Everything downstream treats null as "no backend": the map falls back to
 * public/flows.geojson and the submission and moderation views hide
 * themselves. That keeps the static deployment working unchanged and means a
 * misconfigured environment degrades rather than breaking.
 *
 * Only the anon key belongs here. It is safe in client code because the
 * row-level security policies in supabase/migrations decide what it can
 * actually do. The service_role key bypasses those policies and must never
 * reach the browser.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true },
      })
    : null

export const isBackendConfigured = supabase !== null

export type FlowStatus = 'pending' | 'approved' | 'rejected'

export interface FlowRow {
  id: string
  status: FlowStatus
  geometry: LineGeometry
  properties: Record<string, unknown>
  submitted_by: string | null
  submitted_at: string
  reviewed_by: string | null
  reviewed_at: string | null
  review_note: string | null
  legacy_id: string | null
  updated_at: string
}

export interface Profile {
  id: string
  email: string | null
  display_name: string | null
  role: 'contributor' | 'admin'
}

/** A database row rendered as the GeoJSON feature the map already understands. */
export function rowToFeature(row: FlowRow): FlowFeature {
  return {
    type: 'Feature',
    id: row.id,
    geometry: row.geometry,
    properties: {
      ...(row.properties as FlowFeature['properties']),
      __status: row.status,
      __submitted_at: row.submitted_at,
    } as FlowFeature['properties'],
  }
}

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session
}

export async function getProfile(userId: string): Promise<Profile | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, display_name, role')
    .eq('id', userId)
    .maybeSingle()
  if (error) return null
  return (data as Profile) ?? null
}

/**
 * Approved flows only. This is what the public map reads, and the policy of the
 * same name enforces it server-side, so an altered client cannot widen it.
 */
export async function fetchApprovedFlows(): Promise<FlowFeature[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('status', 'approved')
    .order('submitted_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as FlowRow[]).map(rowToFeature)
}

/** Everything awaiting review. Returns rows only for an admin. */
export async function fetchPendingFlows(): Promise<FlowRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('status', 'pending')
    .order('submitted_at', { ascending: true })
  if (error) throw new Error(error.message)
  return data as FlowRow[]
}

/** The signed-in contributor's own submissions, whatever their status. */
export async function fetchMySubmissions(userId: string): Promise<FlowRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('flows')
    .select('*')
    .eq('submitted_by', userId)
    .order('submitted_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data as FlowRow[]
}

export async function submitFlow(
  geometry: LineGeometry,
  properties: Record<string, unknown>,
): Promise<FlowRow> {
  if (!supabase) throw new Error('No backend configured.')
  // status and submitted_by are set by database triggers, not sent from here.
  const { data, error } = await supabase
    .from('flows')
    .insert({ geometry, properties })
    .select()
    .single()
  if (error) throw new Error(error.message)
  return data as FlowRow
}

export async function reviewFlow(
  id: string,
  status: Extract<FlowStatus, 'approved' | 'rejected'>,
  note?: string,
): Promise<void> {
  if (!supabase) throw new Error('No backend configured.')
  const { error } = await supabase
    .from('flows')
    .update({ status, review_note: note ?? null })
    .eq('id', id)
  if (error) throw new Error(error.message)
}
