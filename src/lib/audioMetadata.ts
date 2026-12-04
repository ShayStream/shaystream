export type AudioMetadata = {
  title: string | null;
  artist: string | null;
  album: string | null;
  coverFile: File | null;
  hasEmbeddedCover: boolean;
};

const imageExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const nonEmpty = (value: string | undefined) => value?.trim() || null;

export async function readAudioMetadata(file: File): Promise<AudioMetadata> {
  const { parseBlob } = await import("music-metadata");
  const metadata = await parseBlob(file);
  const pictures = metadata.common.picture ?? [];
  const picture = pictures.find((candidate) =>
    Boolean(imageExtensions[candidate.format.toLowerCase()]) && candidate.data.length > 0,
  );
  const mimeType = picture?.format.toLowerCase();
  const extension = mimeType ? imageExtensions[mimeType] : undefined;
  let coverFile: File | null = null;

  if (picture && mimeType && extension) {
    const imageBuffer = new ArrayBuffer(picture.data.byteLength);
    new Uint8Array(imageBuffer).set(picture.data);
    coverFile = new File([imageBuffer], `embedded-artwork.${extension}`, {
      type: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
    });
  }

  return {
    title: nonEmpty(metadata.common.title),
    artist: nonEmpty(metadata.common.artist),
    album: nonEmpty(metadata.common.album),
    coverFile,
    hasEmbeddedCover: pictures.length > 0,
  };
}
