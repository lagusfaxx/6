/**
 * Achica una foto en el navegador antes de subirla y la deja en memoria.
 *
 * - Las fotos del celular pesan 3-10 MB; el servidor igual las deja en
 *   1200 px, así que a 1600 px no se pierde nada y suben ~10 veces más rápido.
 * - La copia queda en memoria: en Android, una foto elegida desde la galería o
 *   Google Photos puede dejar de poder leerse minutos después (el envío falla
 *   al instante con "Failed to fetch").
 *
 * Si el navegador no puede leer el formato (HEIC en Chrome, por ejemplo), se
 * devuelve una copia en memoria del original. Si ni eso se puede, null.
 */
const MAX_SIDE = 1600;
const QUALITY = 0.86;

async function decode(file: File): Promise<{ img: CanvasImageSource; w: number; h: number; close?: () => void } | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { img: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* se intenta con <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { img, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function shrinkImage(file: File): Promise<File | null> {
  const baseName = (file.name || "foto").replace(/\.[^.]+$/, "");
  try {
    const decoded = await decode(file);
    if (decoded && decoded.w > 0 && decoded.h > 0) {
      const scale = Math.min(1, MAX_SIDE / Math.max(decoded.w, decoded.h));
      const w = Math.round(decoded.w * scale);
      const h = Math.round(decoded.h * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(decoded.img, 0, 0, w, h);
        decoded.close?.();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
        if (blob && blob.size > 0) return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
      }
      decoded.close?.();
    }
  } catch {
    /* sigue con la copia */
  }
  try {
    const bytes = await file.arrayBuffer();
    return new File([bytes], file.name || `${baseName}.jpg`, { type: file.type || "image/jpeg" });
  } catch {
    return null;
  }
}
