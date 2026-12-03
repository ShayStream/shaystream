import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const hasPublishableKey =
  Boolean(supabaseAnonKey) && !supabaseAnonKey.toLowerCase().includes("your_publishable_key");

export const supabase =
  supabaseUrl && hasPublishableKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  media_type: "audio" | "video" | "both";
  audio_path: string | null;
  suno_url: string | null;
  kinescope_id: string | null;
  lyrics: string | null;
  cover_path: string | null;
  created_at: string;
  updated_at: string;
};

export type TrackDraft = Omit<Track, "id" | "created_at" | "updated_at"> & {
  id?: string;
  audioFile: File | null;
  coverFile: File | null;
};

export function getMediaUrl(path: string | null): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from("family-media").getPublicUrl(path).data.publicUrl;
}
