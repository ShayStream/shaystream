const SPOTIFY_TRACK_PATH =
  /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?track\/([a-z0-9]{22})\/?$/i;

export function getSpotifyTrackId(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "open.spotify.com"
    ) {
      return null;
    }

    return url.pathname.match(SPOTIFY_TRACK_PATH)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function normalizeSpotifyTrackUrl(value: string): string | null {
  const trackId = getSpotifyTrackId(value);
  return trackId ? `https://open.spotify.com/track/${trackId}` : null;
}

export function getSpotifyEmbedUrl(value: string | null | undefined): string | null {
  const trackId = getSpotifyTrackId(value);
  return trackId ? `https://open.spotify.com/embed/track/${trackId}` : null;
}
