import path from "node:path";
import fsp from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";

import { prisma } from "../db";
import { config } from "../config";
import { FFMPEG_SAFE_INPUT_ARGS } from "../lib/uploadFilename";

const execFileAsync = promisify(execFile);

export const TUBE_VIDEO_FOLDER = "tube-videos";
export const TUBE_THUMB_FOLDER = "tube-thumbs";

const uploadsRoot = () => path.resolve(config.storageDir);
const publicBase = () => `${(config.apiUrl || "").replace(/\/$/, "")}/uploads`;

export function publicUploadUrl(relPath: string): string {
  return `${publicBase()}/${relPath.split("/").map(encodeURIComponent).join("/")}`;
}

/** Ruta en disco a partir de la URL pública guardada en la base. */
export function relPathFromUrl(url: string): string | null {
  const idx = url.indexOf("/uploads/");
  if (idx < 0) return null;
  const rel = decodeURIComponent(url.slice(idx + "/uploads/".length));
  if (rel.includes("..")) return null;
  return rel;
}

export function absUploadPath(relPath: string): string {
  return path.join(uploadsRoot(), relPath);
}

type Probe = { durationSec: number; width: number | null; height: number | null; videoCodec: string | null; audioCodec: string | null };

export async function probeVideo(absPath: string): Promise<Probe | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [...FFMPEG_SAFE_INPUT_ARGS, "-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height", "-of", "json", absPath],
      { timeout: 30000 },
    );
    const data = JSON.parse(stdout);
    const streams: any[] = data?.streams || [];
    const video = streams.find((s) => s.codec_type === "video");
    const audio = streams.find((s) => s.codec_type === "audio");
    if (!video) return null;
    return {
      durationSec: Math.round(Number(data?.format?.duration) || 0),
      width: Number(video.width) || null,
      height: Number(video.height) || null,
      videoCodec: video.codec_name || null,
      audioCodec: audio?.codec_name || null,
    };
  } catch {
    return null;
  }
}

/** Miniatura WebP 1280px desde un punto del video (10% de la duración). */
export async function generateThumbnail(absVideo: string, durationSec: number): Promise<string | null> {
  const at = durationSec > 4 ? Math.min(30, Math.max(1, Math.round(durationSec * 0.1))) : 0;
  const tmp = `${absVideo}.thumb.jpg`;
  try {
    await execFileAsync(
      "ffmpeg",
      ["-y", ...FFMPEG_SAFE_INPUT_ARGS, "-ss", String(at), "-i", absVideo, "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "3", tmp],
      { timeout: 30000 },
    );
    return await saveThumbnailBuffer(await fsp.readFile(tmp));
  } catch {
    return null;
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
  }
}

export async function saveThumbnailBuffer(buffer: Buffer): Promise<string | null> {
  try {
    const out = await sharp(buffer, { failOn: "none" })
      .rotate()
      .resize(1280, 720, { fit: "cover", position: "attention", withoutEnlargement: false })
      .webp({ quality: 78 })
      .toBuffer();
    const dir = path.join(uploadsRoot(), TUBE_THUMB_FOLDER);
    await fsp.mkdir(dir, { recursive: true });
    const name = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.webp`;
    await fsp.writeFile(path.join(dir, name), out);
    return publicUploadUrl(`${TUBE_THUMB_FOLDER}/${name}`);
  } catch {
    return null;
  }
}

/**
 * Deja el video listo para la web: MP4 H.264/AAC con `faststart` (el índice
 * va al principio y el navegador empieza a reproducir sin bajar todo).
 * Si ya viene en H.264 sólo se re-empaqueta (segundos); si no (HEVC de iPhone,
 * etc.) se convierte.
 */
async function transcodeForWeb(absIn: string, probe: Probe): Promise<string> {
  const absOut = absIn.replace(/\.[a-z0-9]+$/i, "") + ".web.mp4";
  const copyVideo = probe.videoCodec === "h264";
  const copyAudio = !probe.audioCodec || probe.audioCodec === "aac";
  const args = [
    "-y",
    ...FFMPEG_SAFE_INPUT_ARGS,
    "-i",
    absIn,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    ...(copyVideo
      ? ["-c:v", "copy"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-vf", "scale='min(1920,iw)':-2"]),
    ...(copyAudio ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k"]),
    "-movflags",
    "+faststart",
    absOut,
  ];
  await execFileAsync("ffmpeg", args, { timeout: 60 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 });
  return absOut;
}

// ── Cola en proceso (de a un video para no ahogar la CPU de la API) ─────────

const queue: string[] = [];
let running = false;

export function enqueueTubeProcessing(videoId: string) {
  if (!queue.includes(videoId)) queue.push(videoId);
  void drain();
}

async function drain() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      await processOne(id).catch((err) => console.error("[tube] processing failed", id, err?.message));
    }
  } finally {
    running = false;
  }
}

async function processOne(videoId: string) {
  const video = await prisma.tubeVideo.findUnique({ where: { id: videoId } });
  if (!video || video.status !== "PROCESSING") return;
  const rel = relPathFromUrl(video.videoUrl);
  if (!rel) return;
  const absIn = absUploadPath(rel);

  const probe = await probeVideo(absIn);
  if (!probe) {
    await prisma.tubeVideo.update({ where: { id: videoId }, data: { status: "REJECTED" } });
    return;
  }

  let finalAbs = absIn;
  try {
    finalAbs = await transcodeForWeb(absIn, probe);
    if (finalAbs !== absIn) await fsp.rm(absIn, { force: true }).catch(() => undefined);
  } catch (err) {
    console.warn("[tube] transcode failed, se publica el original", videoId, (err as Error).message);
    finalAbs = absIn;
  }

  const finalRel = path.relative(uploadsRoot(), finalAbs).split(path.sep).join("/");
  const thumbnailUrl = video.thumbnailUrl || (await generateThumbnail(finalAbs, probe.durationSec));
  const stat = await fsp.stat(finalAbs).catch(() => null);

  await prisma.tubeVideo.update({
    where: { id: videoId },
    data: {
      status: "PUBLISHED",
      videoUrl: publicUploadUrl(finalRel),
      thumbnailUrl,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      sizeBytes: BigInt(stat?.size || 0),
    },
  });
}

/** Al arrancar: retoma los videos que quedaron a medio procesar. */
export async function resumeTubeProcessing() {
  try {
    const pending = await prisma.tubeVideo.findMany({ where: { status: "PROCESSING" }, select: { id: true }, take: 200 });
    for (const v of pending) enqueueTubeProcessing(v.id);
  } catch {
    // Tabla aún no migrada: no es fatal.
  }
}
