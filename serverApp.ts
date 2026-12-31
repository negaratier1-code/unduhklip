import express, { type Request, type Response } from 'express';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectPlatform,
  isPrivateOrReservedIp,
  LOCAL_SAMPLE_URL,
  validateMediaUrl,
} from './src/utils/urlSecurity';
import { isValidContainer } from './src/utils/mediaFormats';
import { isValidFormatId, sanitizeFilename } from './src/utils/formatters';
import type {
  DownloadJob,
  MediaAnalysis,
  MediaContainer,
  MediaKind,
  RawFormatInfo,
} from './src/types';

const JOBS_BASE_DIR = path.resolve(os.tmpdir(), 'unduhklip-jobs');
const SAMPLE_IMAGE_CANDIDATES = [
  path.resolve(process.cwd(), 'src/assets/images/sample_studio_reel_1798700291369.jpg'),
  path.resolve(process.cwd(), 'dist/src/assets/images/sample_studio_reel_1798700291369.jpg'),
];
const LOCAL_YTDLP_PATH = path.resolve(process.cwd(), 'bin', 'yt-dlp');
const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_CONCURRENT_JOBS = 4;
const MAX_COOKIE_BYTES = 128 * 1024;
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

interface RuntimeCapabilities {
  hasYtDlpBinary: boolean;
  ytDlpBinary: string;
  hasPython3: boolean;
  hasFfmpeg: boolean;
  isVercel: boolean;
  canRunYtDlp: boolean;
}

function commandExists(command: string, args: string[]): boolean {
  try {
    const res = spawnSync(command, args, {
      shell: false,
      stdio: 'ignore',
      timeout: 3000,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

let cachedCaps: RuntimeCapabilities | null = null;

function getCapabilities(): RuntimeCapabilities {
  if (cachedCaps) return cachedCaps;
  const isVercel = Boolean(process.env.VERCEL);
  const hasLocalBinary = fs.existsSync(LOCAL_YTDLP_PATH);
  const hasGlobalYtDlp = !hasLocalBinary && commandExists('yt-dlp', ['--version']);
  const hasPython3 = commandExists('python3', ['--version']);
  const hasFfmpeg = commandExists('ffmpeg', ['-version']);
  const ytDlpBinary = hasLocalBinary ? LOCAL_YTDLP_PATH : 'yt-dlp';
  // Local yt-dlp in ./bin/yt-dlp is a Python zipapp, so it needs python3 on PATH.
  const canRunYtDlp = hasGlobalYtDlp || (hasLocalBinary && hasPython3);

  cachedCaps = {
    hasYtDlpBinary: hasLocalBinary || hasGlobalYtDlp,
    ytDlpBinary,
    hasPython3,
    hasFfmpeg,
    isVercel,
    canRunYtDlp,
  };
  return cachedCaps;
}

function ensureJobsDir(): void {
  try {
    if (!fs.existsSync(JOBS_BASE_DIR)) {
      fs.mkdirSync(JOBS_BASE_DIR, { recursive: true });
    }
  } catch {
    // Vercel serverless environments allow /tmp writes; defer failure to request time if blocked.
  }
}

function findSampleImagePath(): string | null {
  for (const candidate of SAMPLE_IMAGE_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

interface InternalJobRecord {
  job: DownloadJob;
  filePath: string | null;
  jobDir: string;
  process: ChildProcess | null;
  cancelled: boolean;
  createdAtMs: number;
}

const jobs = new Map<string, InternalJobRecord>();
const allowedThumbnailUrls = new Set<string>();
const MAX_ALLOWED_THUMBNAILS = 200;

let cleanupTimerStarted = false;

function startCleanupTimer(): void {
  if (cleanupTimerStarted || process.env.VERCEL) return;
  cleanupTimerStarted = true;
  setInterval(() => {
    const now = Date.now();
    for (const [id, record] of jobs.entries()) {
      if (
        now - record.createdAtMs > JOB_TTL_MS &&
        record.job.status !== 'downloading' &&
        record.job.status !== 'converting'
      ) {
        cleanupJobFiles(record);
        jobs.delete(id);
      }
    }
  }, 60 * 1000).unref();
}

function trackThumbnailUrl(url: string | null): void {
  if (!url || !url.startsWith('http')) return;
  if (allowedThumbnailUrls.size >= MAX_ALLOWED_THUMBNAILS) {
    const first = allowedThumbnailUrls.values().next().value;
    if (first) allowedThumbnailUrls.delete(first);
  }
  allowedThumbnailUrls.add(url);
}

function cleanupJobFiles(record: InternalJobRecord): void {
  try {
    const resolved = path.resolve(record.jobDir);
    if (resolved.startsWith(JOBS_BASE_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup failures
  }
}

async function assertSafeResolvedUrl(
  rawUrl: string
): Promise<{ valid: boolean; normalizedUrl?: string; isLocalSample?: boolean; reason?: string }> {
  const check = validateMediaUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl) {
    return check;
  }
  if (check.isLocalSample) {
    return check;
  }
  const hostname = check.hostname;
  if (!hostname) {
    return { valid: false, reason: 'Nama host tautan tidak valid.' };
  }
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records.length) {
      return { valid: false, reason: 'Domain tautan tidak dapat ditemukan.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          valid: false,
          reason: 'Domain mengarah ke alamat jaringan internal yang tidak diizinkan.',
        };
      }
    }
  } catch {
    return {
      valid: false,
      reason: 'Tidak dapat menghubungi domain tautan tersebut. Periksa koneksi atau ejaan URL.',
    };
  }
  return check;
}

function writeTempCookiesFile(cookiesText: unknown, dir: string): string | null {
  if (typeof cookiesText !== 'string') return null;
  const trimmed = cookiesText.trim();
  if (!trimmed) return null;
  if (Buffer.byteLength(trimmed, 'utf8') > MAX_COOKIE_BYTES) {
    throw new Error('Ukuran file cookies melebihi batas maksimal 128 KB.');
  }
  const cookiePath = path.resolve(dir, 'cookies.txt');
  if (!cookiePath.startsWith(path.resolve(dir) + path.sep)) {
    throw new Error('Lokasi file cookies tidak valid.');
  }
  fs.writeFileSync(cookiePath, trimmed + '\n', { encoding: 'utf8', mode: 0o600 });
  return cookiePath;
}

function safeUnlink(filePath: string | null): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
}

function getLocalSampleAnalysis(): MediaAnalysis {
  const sampleDuration = 8;
  const rawFormats: RawFormatInfo[] = [
    { formatId: 'sample-1080', ext: 'mp4', width: 1920, height: 1080, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 4200, filesize: 4_200_000, hasVideo: true, hasAudio: true },
    { formatId: 'sample-720', ext: 'mp4', width: 1280, height: 720, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 2400, filesize: 2_400_000, hasVideo: true, hasAudio: true },
    { formatId: 'sample-480', ext: 'mp4', width: 854, height: 480, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 1100, filesize: 1_100_000, hasVideo: true, hasAudio: true },
    { formatId: 'sample-360', ext: 'mp4', width: 640, height: 360, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 650, filesize: 650_000, hasVideo: true, hasAudio: true },
    { formatId: 'sample-240', ext: 'mp4', width: 426, height: 240, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 380, filesize: 380_000, hasVideo: true, hasAudio: true },
    { formatId: 'sample-144', ext: 'mp4', width: 256, height: 144, fps: 30, vcodec: 'h264', acodec: 'aac', tbr: 180, filesize: 180_000, hasVideo: true, hasAudio: true },
  ];

  return {
    id: 'local-sample-danau-alpine',
    url: LOCAL_SAMPLE_URL,
    title: 'Danau Alpine Saat Senja — Video Uji UnduhKlip',
    uploader: 'Studio Uji Lokal (FFmpeg)',
    duration: sampleDuration,
    thumbnail: '/src/assets/images/sample_studio_reel_1798700291369.jpg',
    platform: detectPlatform(LOCAL_SAMPLE_URL),
    maxHeight: 1080,
    extractor: 'local_ffmpeg',
    isLocalSample: true,
    rawFormats,
    analyzedAt: new Date().toISOString(),
  };
}

function classifyYtDlpError(
  stderr: string,
  platformName: string
): {
  error: string;
  code: 'AUTH_REQUIRED' | 'UNSUPPORTED' | 'TIMEOUT' | 'ENGINE_ERROR';
  needsCookies?: boolean;
} {
  const lower = stderr.toLowerCase();
  if (
    lower.includes('sign in to confirm') ||
    lower.includes('not a bot') ||
    lower.includes('cookies') ||
    lower.includes('logged-in') ||
    lower.includes('login required') ||
    lower.includes('private video')
  ) {
    return {
      error: `${platformName} meminta verifikasi login atau cookies pada server cloud ini.`,
      code: 'AUTH_REQUIRED',
      needsCookies: true,
    };
  }
  if (lower.includes('unsupported url')) {
    return {
      error: 'Tautan ini belum didukung secara langsung oleh mesin ekstraksi.',
      code: 'UNSUPPORTED',
    };
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return {
      error: `Waktu tunggu habis saat menghubungi ${platformName}. Silakan coba lagi.`,
      code: 'TIMEOUT',
    };
  }
  return {
    error: `Gagal mengambil informasi media dari ${platformName}. Pastikan tautan bersifat publik dan dapat diakses.`,
    code: 'ENGINE_ERROR',
  };
}

function runCaptureProcess(
  command: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const child = spawn(command, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 10 * 1024 * 1024) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 2 * 1024 * 1024) stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: err.message, code: 1, timedOut });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}

function sanitizeCookiePath(rawPath: string | undefined): string | null {
  if (!rawPath) return null;
  const resolved = path.resolve(rawPath);
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }
  return null;
}

function buildFfmpegSampleArgs(
  outPath: string,
  kind: MediaKind,
  container: MediaContainer,
  height: number,
  bitrateKbps: number
): string[] {
  const is8k = height >= 4000;
  const is4k = height >= 2000;
  const duration = is8k ? '3' : is4k ? '5' : '8';
  const audioInput = 'sine=frequency=220:sample_rate=44100,volume=0.14';

  if (kind === 'audio') {
    const base = ['-y', '-f', 'lavfi', '-t', '8', '-i', audioInput];
    if (container === 'mp3') {
      return [...base, '-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`, '-ar', '44100', outPath];
    }
    if (container === 'm4a') {
      return [...base, '-c:a', 'aac', '-b:a', `${bitrateKbps}k`, '-ar', '44100', outPath];
    }
    if (container === 'flac') {
      const ar = bitrateKbps >= 900 ? '48000' : '44100';
      return [...base, '-c:a', 'flac', '-ar', ar, outPath];
    }
    if (container === 'wav') {
      const ar = bitrateKbps >= 1500 ? '48000' : '44100';
      return [...base, '-c:a', 'pcm_s16le', '-ar', ar, outPath];
    }
    if (container === 'ogg') {
      return [...base, '-c:a', 'libvorbis', '-b:a', `${bitrateKbps}k`, outPath];
    }
    return [...base, '-c:a', 'libopus', '-b:a', `${bitrateKbps}k`, outPath];
  }

  const safeHeight = Math.max(144, Math.min(4320, Math.round(height / 2) * 2));
  const safeWidth = Math.round(((safeHeight * 16) / 9) / 2) * 2;
  const scaleFilter = `scale=${safeWidth}:${safeHeight}:flags=lanczos,format=yuv420p`;

  const sampleImagePath = findSampleImagePath();
  const inputSource = sampleImagePath
    ? ['-loop', '1', '-framerate', '24', '-t', duration, '-i', sampleImagePath]
    : ['-f', 'lavfi', '-t', duration, '-i', `testsrc=size=${Math.min(1280, safeWidth)}x${Math.min(720, safeHeight)}:rate=24`];

  const base = [
    '-y',
    ...inputSource,
    '-f', 'lavfi',
    '-t', duration,
    '-i', audioInput,
    '-vf', scaleFilter,
    '-shortest',
  ];

  if (container === 'webm') {
    const crf = safeHeight >= 2000 ? '36' : '32';
    return [...base, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-crf', crf, '-b:v', '0', '-c:a', 'libopus', '-b:a', '128k', outPath];
  }
  const preset = safeHeight >= 1440 ? 'ultrafast' : 'veryfast';
  const crf = safeHeight >= 2000 ? '28' : '23';
  const extra = container === 'mp4' ? ['-movflags', '+faststart'] : [];
  return [...base, '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-c:a', 'aac', '-b:a', '128k', ...extra, outPath];
}

function runFfmpegWithProgress(
  record: InternalJobRecord,
  args: string[],
  expectedDurationSec: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    record.process = child;
    let stderrTail = '';

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderrTail = (stderrTail + text).slice(-2000);
      const timeMatch = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (timeMatch && expectedDurationSec > 0) {
        const secs = Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3]);
        const pct = Math.min(97, Math.max(5, Math.round((secs / expectedDurationSec) * 100)));
        record.job.progress = Math.max(record.job.progress, pct);
      }
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      record.process = null;
      if (record.cancelled) {
        reject(new Error('CANCELLED'));
        return;
      }
      if (code !== 0) {
        reject(new Error(stderrTail.trim().split('\n').slice(-2).join(' ') || `FFmpeg keluar dengan kode ${code}`));
        return;
      }
      resolve();
    });
  });
}

function runYtDlpDownload(record: InternalJobRecord, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const caps = getCapabilities();
    const child = spawn(caps.ytDlpBinary, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    record.process = child;
    let stderrTail = '';

    const handleLine = (line: string) => {
      const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?([^\s]+))?(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([^\s]+))?/);
      if (match) {
        const pct = Number(match[1]);
        if (Number.isFinite(pct)) {
          record.job.progress = Math.min(95, Math.max(1, Math.round(pct)));
        }
        if (match[3] && match[3] !== 'Unknown') record.job.speed = match[3];
        if (match[4] && match[4] !== 'Unknown') record.job.eta = match[4];
      }
      if (line.includes('[Merger]') || line.includes('[ExtractAudio]') || line.includes('[VideoConvertor]')) {
        record.job.status = 'converting';
        record.job.progress = Math.max(record.job.progress, 92);
      }
    };

    let stdoutBuf = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? '';
      for (const l of lines) handleLine(l);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-3000);
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      record.process = null;
      if (record.cancelled) {
        reject(new Error('CANCELLED'));
        return;
      }
      if (code !== 0) {
        reject(new Error(stderrTail || `yt-dlp keluar dengan kode ${code}`));
        return;
      }
      resolve();
    });
  });
}

function findLargestDownloadedFile(dir: string, excludedNames: Set<string>): string | null {
  const entries = fs.readdirSync(dir);
  let bestPath: string | null = null;
  let bestSize = -1;
  for (const name of entries) {
    if (excludedNames.has(name) || name.endsWith('.part') || name.endsWith('.ytdl') || name === 'cookies.txt') {
      continue;
    }
    const full = path.resolve(dir, name);
    if (!full.startsWith(path.resolve(dir) + path.sep)) continue;
    const stat = fs.statSync(full);
    if (stat.isFile() && stat.size > bestSize) {
      bestSize = stat.size;
      bestPath = full;
    }
  }
  return bestPath;
}

async function processJob(
  record: InternalJobRecord,
  payload: {
    url: string;
    title: string;
    kind: MediaKind;
    container: MediaContainer;
    height?: number;
    bitrateKbps?: number;
    formatId?: string;
    mode: 'native' | 'convert' | 'upscale';
    durationSeconds?: number;
    cookiesText?: string;
    isLocalSample: boolean;
  }
): Promise<void> {
  let tempCookiePath: string | null = null;
  try {
    record.job.status = payload.isLocalSample ? 'converting' : 'downloading';
    record.job.progress = 3;

    const finalFilename = sanitizeFilename(payload.title, payload.container);
    const outPath = path.resolve(record.jobDir, finalFilename);
    if (!outPath.startsWith(path.resolve(record.jobDir) + path.sep)) {
      throw new Error('Jalur berkas keluaran tidak valid.');
    }

    if (payload.isLocalSample) {
      const targetHeight = payload.height || 1080;
      const targetBitrate = payload.bitrateKbps || 192;
      const args = buildFfmpegSampleArgs(outPath, payload.kind, payload.container, targetHeight, targetBitrate);
      const expectedDuration = payload.kind === 'audio' ? 8 : targetHeight >= 4000 ? 3 : targetHeight >= 2000 ? 5 : 8;
      await runFfmpegWithProgress(record, args, expectedDuration);
      const stat = fs.statSync(outPath);
      record.filePath = outPath;
      record.job.filename = finalFilename;
      record.job.totalBytes = stat.size;
      record.job.progress = 100;
      record.job.status = 'done';
      return;
    }

    const ffmpegExpectedSec =
      payload.durationSeconds && payload.durationSeconds > 0 ? payload.durationSeconds : 60;
    tempCookiePath = writeTempCookiesFile(payload.cookiesText, record.jobDir);
    const envCookiePath = !tempCookiePath ? sanitizeCookiePath(process.env.YTDLP_COOKIES_PATH) : null;
    const cookiePath = tempCookiePath || envCookiePath;

    const rawTemplate = path.resolve(record.jobDir, 'source.%(ext)s');
    const ytArgs: string[] = [
      '--newline',
      '--progress',
      '--no-playlist',
      '--no-warnings',
      '--socket-timeout', '20',
      '--retries', '3',
      '-o', rawTemplate,
    ];
    if (cookiePath) {
      ytArgs.push('--cookies', cookiePath);
    }

    if (payload.kind === 'audio') {
      ytArgs.push('-f', 'bestaudio/best');
      const bitrate = Math.max(64, Math.min(320, payload.bitrateKbps || 192));
      if (
        payload.container === 'mp3' ||
        payload.container === 'm4a' ||
        payload.container === 'ogg' ||
        payload.container === 'opus' ||
        payload.container === 'flac' ||
        payload.container === 'wav'
      ) {
        const audioFormat = payload.container === 'ogg' ? 'vorbis' : payload.container;
        ytArgs.push('-x', '--audio-format', audioFormat);
        if (payload.container !== 'flac' && payload.container !== 'wav') {
          ytArgs.push('--audio-quality', `${bitrate}K`);
        }
      }
      ytArgs.push('--', payload.url);
      await runYtDlpDownload(record, ytArgs);
      const downloaded = findLargestDownloadedFile(record.jobDir, new Set());
      if (!downloaded) throw new Error('Berkas audio tidak ditemukan setelah proses selesai.');

      if (payload.container === 'flac' || payload.container === 'wav') {
        const ar = (payload.bitrateKbps || 0) >= 900 ? '48000' : '44100';
        record.job.status = 'converting';
        const args =
          payload.container === 'wav'
            ? ['-y', '-i', downloaded, '-c:a', 'pcm_s16le', '-ar', ar, outPath]
            : ['-y', '-i', downloaded, '-c:a', 'flac', '-ar', ar, outPath];
        await runFfmpegWithProgress(record, args, ffmpegExpectedSec);
        if (downloaded !== outPath) safeUnlink(downloaded);
        record.filePath = outPath;
      } else {
        if (downloaded !== outPath) fs.renameSync(downloaded, outPath);
        record.filePath = outPath;
      }
    } else {
      const targetHeight = Math.max(144, Math.min(4320, payload.height || 1080));
      const needsPostTranscode = payload.mode === 'upscale' || payload.mode === 'convert';

      if (payload.formatId && isValidFormatId(payload.formatId) && payload.mode === 'native') {
        ytArgs.push('-f', `${payload.formatId}+bestaudio/${payload.formatId}/best`);
      } else if (payload.mode === 'upscale') {
        ytArgs.push('-f', 'bestvideo+bestaudio/best');
      } else {
        ytArgs.push('-f', `bestvideo[height<=${targetHeight}]+bestaudio/best[height<=${targetHeight}]/best`);
      }
      ytArgs.push('--merge-output-format', payload.container);
      ytArgs.push('--', payload.url);

      await runYtDlpDownload(record, ytArgs);
      const downloaded = findLargestDownloadedFile(record.jobDir, new Set());
      if (!downloaded) throw new Error('Berkas video tidak ditemukan setelah proses selesai.');

      if (needsPostTranscode) {
        record.job.status = 'converting';
        record.job.progress = Math.max(record.job.progress, 90);
        const safeHeight = Math.round(targetHeight / 2) * 2;
        const vf = `scale=-2:${safeHeight}:flags=lanczos,format=yuv420p`;
        const transcodeOut =
          downloaded === outPath ? path.resolve(record.jobDir, `converted-${finalFilename}`) : outPath;
        const ffArgs =
          payload.container === 'webm'
            ? ['-y', '-i', downloaded, '-vf', vf, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-crf', '33', '-b:v', '0', '-c:a', 'libopus', '-b:a', '128k', transcodeOut]
            : ['-y', '-i', downloaded, '-vf', vf, '-c:v', 'libx264', '-preset', safeHeight >= 1440 ? 'ultrafast' : 'veryfast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', ...(payload.container === 'mp4' ? ['-movflags', '+faststart'] : []), transcodeOut];
        await runFfmpegWithProgress(record, ffArgs, ffmpegExpectedSec);
        if (transcodeOut !== outPath) {
          safeUnlink(downloaded);
          fs.renameSync(transcodeOut, outPath);
        } else {
          safeUnlink(downloaded);
        }
        record.filePath = outPath;
      } else {
        if (downloaded !== outPath) fs.renameSync(downloaded, outPath);
        record.filePath = outPath;
      }
    }

    const stat = fs.statSync(record.filePath);
    record.job.filename = finalFilename;
    record.job.totalBytes = stat.size;
    record.job.progress = 100;
    record.job.status = 'done';
    record.job.speed = undefined;
    record.job.eta = undefined;
  } catch (err) {
    if (record.cancelled || (err instanceof Error && err.message === 'CANCELLED')) {
      record.job.status = 'cancelled';
      record.job.error = 'Unduhan dibatalkan.';
      cleanupJobFiles(record);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses media.';
    const classified = classifyYtDlpError(msg, record.job.platformName);
    record.job.status = 'error';
    record.job.error = classified.code === 'ENGINE_ERROR' ? msg.slice(0, 220) : classified.error;
    cleanupJobFiles(record);
  } finally {
    safeUnlink(tempCookiePath);
  }
}

export function createApiApp(): express.Express {
  ensureJobsDir();
  startCleanupTimer();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const allowedOrigin = (process.env.ALLOWED_ORIGIN || '').trim();
  if (allowedOrigin) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    const caps = getCapabilities();
    res.json({
      ok: true,
      hasYtdlp: caps.canRunYtDlp,
      hasFfmpeg: caps.hasFfmpeg,
      hasPython3: caps.hasPython3,
      isServerless: caps.isVercel,
    });
  });

  app.post('/api/analyze', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const cookiesText = typeof req.body?.cookies === 'string' ? req.body.cookies : undefined;

    const validation = await assertSafeResolvedUrl(rawUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({
        error: validation.reason || 'Tautan tidak valid.',
        code:
          validation.reason?.includes('lokal') || validation.reason?.includes('internal')
            ? 'BLOCKED_URL'
            : 'INVALID_URL',
      });
      return;
    }

    if (validation.isLocalSample) {
      res.json(getLocalSampleAnalysis());
      return;
    }

    const caps = getCapabilities();
    if (!caps.canRunYtDlp) {
      res.status(503).json({
        error:
          'Server ini belum memiliki Python 3 dan yt-dlp (misalnya lingkungan serverless Vercel). Gunakan server Node.js/Docker dengan yt-dlp & FFmpeg atau hubungkan via VITE_API_BASE_URL.',
        code: 'ENGINE_ERROR',
      });
      return;
    }

    const platform = detectPlatform(validation.normalizedUrl);
    ensureJobsDir();
    const reqTmpDir = fs.mkdtempSync(path.resolve(JOBS_BASE_DIR, 'meta-'));
    let tempCookiePath: string | null = null;

    try {
      tempCookiePath = writeTempCookiesFile(cookiesText, reqTmpDir);
      const envCookiePath = !tempCookiePath ? sanitizeCookiePath(process.env.YTDLP_COOKIES_PATH) : null;
      const cookiePath = tempCookiePath || envCookiePath;

      const args = ['--dump-single-json', '--no-playlist', '--no-warnings', '--socket-timeout', '15'];
      if (cookiePath) args.push('--cookies', cookiePath);
      args.push('--', validation.normalizedUrl);

      const result = await runCaptureProcess(caps.ytDlpBinary, args, 28_000);

      if (result.timedOut) {
        res.status(504).json({
          error: `Waktu tunggu habis saat menganalisis tautan dari ${platform.name}.`,
          code: 'TIMEOUT',
          platform,
        });
        return;
      }

      if (result.code !== 0 || !result.stdout.trim() || result.stdout.trim() === 'null') {
        const classified = classifyYtDlpError(result.stderr || result.stdout, platform.name);
        res.status(classified.code === 'AUTH_REQUIRED' ? 403 : 422).json({
          error: classified.error,
          code: classified.code,
          needsCookies: classified.needsCookies,
          platform,
        });
        return;
      }

      const data = JSON.parse(result.stdout) as Record<string, unknown>;
      const rawList = Array.isArray(data.formats) ? data.formats : [];
      const parsedFormats: RawFormatInfo[] = [];

      for (const f of rawList) {
        if (!f || typeof f !== 'object') continue;
        const fmt = f as Record<string, unknown>;
        const formatId = typeof fmt.format_id === 'string' ? fmt.format_id : '';
        if (!formatId || !isValidFormatId(formatId)) continue;
        const vcodec = typeof fmt.vcodec === 'string' ? fmt.vcodec : 'none';
        const acodec = typeof fmt.acodec === 'string' ? fmt.acodec : 'none';
        const height = typeof fmt.height === 'number' && fmt.height > 0 ? Math.round(fmt.height) : undefined;
        const width = typeof fmt.width === 'number' && fmt.width > 0 ? Math.round(fmt.width) : undefined;
        const hasVideo = vcodec !== 'none' || Boolean(height && height > 0);
        const hasAudio = acodec !== 'none' || (!hasVideo && typeof fmt.abr === 'number' && fmt.abr > 0);

        parsedFormats.push({
          formatId,
          ext: typeof fmt.ext === 'string' ? fmt.ext : 'mp4',
          resolution: typeof fmt.resolution === 'string' ? fmt.resolution : undefined,
          width,
          height,
          fps: typeof fmt.fps === 'number' ? Math.round(fmt.fps) : undefined,
          vcodec,
          acodec,
          abr: typeof fmt.abr === 'number' ? Math.round(fmt.abr) : undefined,
          tbr: typeof fmt.tbr === 'number' ? Math.round(fmt.tbr) : undefined,
          filesize: typeof fmt.filesize === 'number' ? fmt.filesize : undefined,
          filesizeApprox: typeof fmt.filesize_approx === 'number' ? fmt.filesize_approx : undefined,
          hasVideo,
          hasAudio,
          formatNote: typeof fmt.format_note === 'string' ? fmt.format_note : undefined,
        });
      }

      const maxHeight = parsedFormats.reduce((max, item) => Math.max(max, item.height || 0), 0);
      const rawThumb =
        typeof data.thumbnail === 'string' && data.thumbnail.startsWith('http') ? data.thumbnail : null;
      if (rawThumb) trackThumbnailUrl(rawThumb);

      const analysis: MediaAnalysis = {
        id: crypto.randomUUID(),
        url: validation.normalizedUrl,
        title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Media Tanpa Judul',
        uploader:
          (typeof data.uploader === 'string' && data.uploader.trim()) ||
          (typeof data.channel === 'string' && data.channel.trim()) ||
          platform.name,
        duration: typeof data.duration === 'number' && Number.isFinite(data.duration) ? data.duration : 0,
        thumbnail: rawThumb ? `/api/thumbnail?url=${encodeURIComponent(rawThumb)}` : null,
        platform,
        maxHeight,
        extractor: typeof data.extractor_key === 'string' ? data.extractor_key : platform.id,
        rawFormats: parsedFormats,
        analyzedAt: new Date().toISOString(),
      };

      res.json(analysis);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menganalisis tautan.',
        code: 'ENGINE_ERROR',
      });
    } finally {
      safeUnlink(tempCookiePath);
      try {
        fs.rmSync(reqTmpDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  });

  app.get('/api/thumbnail', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || !allowedThumbnailUrls.has(rawUrl)) {
      res.status(404).end();
      return;
    }
    try {
      let currentUrl = rawUrl;
      let upstream: globalThis.Response | null = null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      try {
        for (let hop = 0; hop < 3; hop += 1) {
          const safe = await assertSafeResolvedUrl(currentUrl);
          if (!safe.valid || !safe.normalizedUrl || safe.isLocalSample) {
            res.status(403).end();
            return;
          }
          const resp = await fetch(safe.normalizedUrl, {
            signal: controller.signal,
            redirect: 'manual',
            headers: { 'User-Agent': 'Mozilla/5.0' },
          });
          if (resp.status >= 300 && resp.status < 400) {
            const location = resp.headers.get('location');
            if (!location) {
              res.status(502).end();
              return;
            }
            currentUrl = new URL(location, safe.normalizedUrl).toString();
            continue;
          }
          upstream = resp;
          break;
        }
      } finally {
        clearTimeout(timeout);
      }

      if (!upstream || !upstream.ok) {
        res.status(502).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > MAX_THUMBNAIL_BYTES) {
        res.status(413).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  app.post('/api/download', async (req: Request, res: Response) => {
    const activeCount = [...jobs.values()].filter(
      (r) => r.job.status === 'queued' || r.job.status === 'downloading' || r.job.status === 'converting'
    ).length;
    if (activeCount >= MAX_CONCURRENT_JOBS) {
      res.status(429).json({
        error: `Terlalu banyak unduhan aktif bersamaan (maks. ${MAX_CONCURRENT_JOBS}). Tunggu salah satu selesai.`,
      });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const validation = await assertSafeResolvedUrl(rawUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({ error: validation.reason || 'Tautan tidak valid.' });
      return;
    }

    const caps = getCapabilities();
    if (validation.isLocalSample && !caps.hasFfmpeg) {
      res.status(503).json({
        error:
          'FFmpeg belum tersedia di lingkungan server ini (misalnya Vercel Serverless). Jalankan backend di Cloud Run/Docker/VPS dengan FFmpeg atau atur VITE_API_BASE_URL.',
      });
      return;
    }
    if (!validation.isLocalSample && !caps.canRunYtDlp) {
      res.status(503).json({
        error:
          'yt-dlp dan Python 3 belum tersedia di lingkungan server ini (misalnya Vercel Serverless). Jalankan backend di Cloud Run/Docker/VPS atau atur VITE_API_BASE_URL.',
      });
      return;
    }

    const kind: MediaKind = req.body?.kind === 'audio' ? 'audio' : 'video';
    const rawContainer = typeof req.body?.container === 'string' ? req.body.container.toLowerCase() : '';
    if (!isValidContainer(kind, rawContainer)) {
      res.status(400).json({ error: 'Format wadah media tidak valid.' });
      return;
    }

    const formatId = typeof req.body?.formatId === 'string' ? req.body.formatId : undefined;
    if (!isValidFormatId(formatId)) {
      res.status(400).json({ error: 'Pengidentifikasi format tidak valid.' });
      return;
    }

    const height =
      typeof req.body?.height === 'number' && Number.isFinite(req.body.height)
        ? Math.max(144, Math.min(4320, Math.round(req.body.height)))
        : undefined;
    const bitrateKbps =
      typeof req.body?.bitrateKbps === 'number' && Number.isFinite(req.body.bitrateKbps)
        ? Math.max(64, Math.min(1536, Math.round(req.body.bitrateKbps)))
        : undefined;
    const mode =
      req.body?.mode === 'native' || req.body?.mode === 'upscale' ? req.body.mode : 'convert';

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : 'unduhklip-media';
    const platform = detectPlatform(validation.normalizedUrl);
    const qualityLabel =
      typeof req.body?.qualityLabel === 'string' && req.body.qualityLabel.trim()
        ? req.body.qualityLabel.trim().slice(0, 40)
        : kind === 'audio'
          ? `${bitrateKbps || 192} kbps`
          : `${height || 1080}p`;
    const durationSeconds =
      typeof req.body?.durationSeconds === 'number' && Number.isFinite(req.body.durationSeconds)
        ? Math.max(1, Math.min(86400, Math.round(req.body.durationSeconds)))
        : undefined;
    const cookiesText = typeof req.body?.cookies === 'string' ? req.body.cookies : undefined;

    ensureJobsDir();
    const id = crypto.randomUUID();
    const jobDir = path.resolve(JOBS_BASE_DIR, id);
    fs.mkdirSync(jobDir, { recursive: true });

    const job: DownloadJob = {
      id,
      url: validation.normalizedUrl,
      title,
      platformName: platform.name,
      kind,
      container: rawContainer,
      qualityLabel,
      status: 'queued',
      progress: 0,
      createdAt: new Date().toISOString(),
      isLocalSample: Boolean(validation.isLocalSample),
    };

    const record: InternalJobRecord = {
      job,
      filePath: null,
      jobDir,
      process: null,
      cancelled: false,
      createdAtMs: Date.now(),
    };
    jobs.set(id, record);

    void processJob(record, {
      url: validation.normalizedUrl,
      title,
      kind,
      container: rawContainer,
      height,
      bitrateKbps,
      formatId,
      mode,
      durationSeconds,
      cookiesText,
      isLocalSample: Boolean(validation.isLocalSample),
    });

    res.status(202).json({ job });
  });

  app.get('/api/jobs/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const record = jobs.get(id);
    if (!record) {
      res.status(404).json({ error: 'Tugas unduhan tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }
    res.json({ job: record.job });
  });

  app.get('/api/jobs/:id/file', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const record = jobs.get(id);
    if (!record || record.job.status !== 'done' || !record.filePath) {
      res.status(404).json({ error: 'Berkas belum siap atau sudah kedaluwarsa.' });
      return;
    }
    const resolved = path.resolve(record.filePath);
    if (!resolved.startsWith(JOBS_BASE_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Berkas tidak tersedia.' });
      return;
    }
    const downloadName = sanitizeFilename(record.job.title, record.job.container);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(resolved, downloadName);
  });

  app.delete('/api/jobs/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const record = jobs.get(id);
    if (!record) {
      res.status(404).json({ error: 'Tugas tidak ditemukan.' });
      return;
    }
    record.cancelled = true;
    if (record.process) {
      try {
        record.process.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    cleanupJobFiles(record);
    jobs.delete(id);
    res.json({ ok: true });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof SyntaxError
        ? 'Format permintaan JSON tidak valid.'
        : err instanceof Error
          ? err.message
          : 'Terjadi kesalahan internal pada server.';
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  });

  return app;
}
