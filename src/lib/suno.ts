const SUNO_SONG_PATH =
  /^\/(?:song|embed)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/?$/i;

export function getSunoSongId(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      !["suno.com", "www.suno.com"].includes(url.hostname.toLowerCase())
    ) {
      return null;
    }

    return url.pathname.match(SUNO_SONG_PATH)?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function normalizeSunoSongUrl(value: string): string | null {
  const songId = getSunoSongId(value);
  return songId ? `https://suno.com/song/${songId}` : null;
}

export function getSunoEmbedUrl(value: string | null | undefined): string | null {
  const songId = getSunoSongId(value);
  return songId ? `https://suno.com/embed/${songId}` : null;
}
