// server.ts
import "dotenv/config";
import express from "express";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// src/utils/urlSecurity.ts
var LOCAL_SAMPLE_URL = "unduhklip://sample/danau-alpine";
function parseIpv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}
function isPrivateOrReservedIp(rawAddress) {
  const addr = rawAddress.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!addr) return true;
  const ipv4 = parseIpv4(addr);
  if (ipv4) {
    const [a, b] = ipv4;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a >= 224) return true;
    return false;
  }
  if (addr.includes(":")) {
    if (addr === "::" || addr === "::1") return true;
    const mappedIdx = addr.lastIndexOf(":");
    const tail = addr.slice(mappedIdx + 1);
    if (tail.includes(".") && isPrivateOrReservedIp(tail)) {
      return true;
    }
    if (addr.startsWith("fc") || addr.startsWith("fd") || addr.startsWith("fe8") || addr.startsWith("fe9") || addr.startsWith("fea") || addr.startsWith("feb") || addr.startsWith("ff")) {
      return true;
    }
    return false;
  }
  return false;
}
function isBlockedHostname(hostname) {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "metadata.google.internal" || host === "metadata") {
    return true;
  }
  if (isPrivateOrReservedIp(host)) {
    return true;
  }
  if (!host.includes(".") && !host.includes(":")) {
    return true;
  }
  return false;
}
function validateMediaUrl(input) {
  const trimmed = (input ?? "").trim();
  if (!trimmed) {
    return { valid: false, reason: "Masukkan tautan video atau audio terlebih dahulu." };
  }
  if (trimmed === LOCAL_SAMPLE_URL) {
    return {
      valid: true,
      normalizedUrl: LOCAL_SAMPLE_URL,
      hostname: "sample.local",
      isLocalSample: true
    };
  }
  if (trimmed.length > 2048) {
    return { valid: false, reason: "Tautan terlalu panjang (maksimal 2048 karakter)." };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { valid: false, reason: "Tautan mengandung karakter tidak valid." };
  }
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : trimmed.includes(".") ? `https://${trimmed}` : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, reason: "Format tautan tidak valid. Pastikan diawali https:// atau http://." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, reason: "Hanya tautan dengan protokol http:// atau https:// yang didukung." };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: "Tautan tidak boleh menyertakan kredensial login di dalam URL." };
  }
  if (isBlockedHostname(parsed.hostname)) {
    return {
      valid: false,
      reason: "Alamat lokal atau jaringan privat tidak diizinkan demi keamanan server."
    };
  }
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
    isLocalSample: false
  };
}
function detectPlatform(url) {
  const trimmed = (url ?? "").trim();
  if (trimmed === LOCAL_SAMPLE_URL) {
    return {
      id: "local_sample",
      name: "Video Uji Lokal",
      supported: true,
      hint: "Dibuat langsung dengan FFmpeg untuk menguji konversi MP4/WebM/MKV & MP3/FLAC/WAV."
    };
  }
  let host = "";
  try {
    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    host = new URL(candidate).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return { id: "other", name: "Tautan Lainnya", supported: true, hint: "Mendukung lebih dari 1.700 situs media." };
  }
  const matches = (domains) => domains.some((d) => host === d || host.endsWith(`.${d}`));
  const table = [
    {
      id: "youtube",
      name: "YouTube",
      domains: ["youtube.com", "youtu.be", "music.youtube.com"],
      hint: "Video, Shorts, dan YouTube Music hingga 4K/8K."
    },
    {
      id: "tiktok",
      name: "TikTok",
      domains: ["tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
      hint: "Video vertikal HD dan ekstraksi audio MP3."
    },
    {
      id: "instagram",
      name: "Instagram",
      domains: ["instagram.com", "instagr.am"],
      hint: "Reels, postingan video, dan audio."
    },
    {
      id: "twitter",
      name: "X (Twitter)",
      domains: ["twitter.com", "x.com", "t.co"],
      hint: "Video dan GIF dari unggahan publik."
    },
    {
      id: "facebook",
      name: "Facebook",
      domains: ["facebook.com", "fb.watch", "fb.com"],
      hint: "Reels dan video publik HD."
    },
    {
      id: "vimeo",
      name: "Vimeo",
      domains: ["vimeo.com", "player.vimeo.com"],
      hint: "Video kualitas studio hingga 4K."
    },
    {
      id: "reddit",
      name: "Reddit",
      domains: ["reddit.com", "v.redd.it"],
      hint: "Video Reddit dengan penggabungan audio otomatis."
    },
    {
      id: "soundcloud",
      name: "SoundCloud",
      domains: ["soundcloud.com", "on.soundcloud.com"],
      hint: "Audio musik dalam MP3, M4A, FLAC, atau WAV."
    },
    {
      id: "archive",
      name: "Internet Archive",
      domains: ["archive.org"],
      hint: "Arsip film dan audio publik Creative Commons."
    },
    {
      id: "twitch",
      name: "Twitch",
      domains: ["twitch.tv", "clips.twitch.tv"],
      hint: "Klip dan siaran ulang publik."
    },
    {
      id: "dailymotion",
      name: "Dailymotion",
      domains: ["dailymotion.com", "dai.ly"],
      hint: "Video HD dan konversi audio."
    }
  ];
  for (const entry of table) {
    if (matches(entry.domains)) {
      return {
        id: entry.id,
        name: entry.name,
        supported: true,
        hint: entry.hint
      };
    }
  }
  return {
    id: "other",
    name: host || "Platform Lain",
    supported: true,
    hint: "Akan diproses melalui mesin ekstraksi universal (1.700+ situs)."
  };
}

// src/utils/mediaFormats.ts
var VIDEO_CONTAINERS = [
  { id: "mp4", label: "MP4", description: "Kompatibilitas universal di semua perangkat (H.264 / AAC)" },
  { id: "webm", label: "WebM", description: "Ukuran hemat dengan kualitas tinggi untuk web (VP9 / Opus)" },
  { id: "mkv", label: "MKV", description: "Wadah arsip fleksibel tanpa kehilangan kualitas" }
];
var AUDIO_CONTAINERS = [
  { id: "mp3", label: "MP3", description: "Format audio paling populer untuk semua pemutar" },
  { id: "m4a", label: "M4A", description: "Efisien dan jernih untuk perangkat Apple & seluler" },
  { id: "flac", label: "FLAC", description: "Audio lossless tanpa kompresi yang merusak kualitas" },
  { id: "wav", label: "WAV", description: "Audio PCM mentah untuk kebutuhan editing profesional" },
  { id: "ogg", label: "OGG", description: "Format terbuka dengan rasio kompresi seimbang" },
  { id: "opus", label: "Opus", description: "Efisiensi bitrate terbaik untuk suara & musik" }
];
function isValidContainer(kind, container) {
  const c = container.toLowerCase();
  if (kind === "video") {
    return VIDEO_CONTAINERS.some((item) => item.id === c);
  }
  return AUDIO_CONTAINERS.some((item) => item.id === c);
}

// src/utils/formatters.ts
function sanitizeFilename(raw, ext) {
  const safeBase = (raw || "unduhklip-media").normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 72);
  const safeExt = (ext || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6) || "mp4";
  return `${safeBase || "unduhklip-media"}.${safeExt}`;
}
function isValidFormatId(formatId) {
  if (!formatId) return true;
  return /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,39}$/.test(formatId);
}

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var HOST = "0.0.0.0";
var IS_PROD = process.env.NODE_ENV === "production";
var JOBS_BASE_DIR = path.resolve(os.tmpdir(), "unduhklip-jobs");
var SAMPLE_IMAGE_PATH = path.resolve(
  process.cwd(),
  "src/assets/images/sample_studio_reel_1798700291369.jpg"
);
var LOCAL_YTDLP_PATH = path.resolve(process.cwd(), "bin", "yt-dlp");
var JOB_TTL_MS = 15 * 60 * 1e3;
var MAX_CONCURRENT_JOBS = 4;
var MAX_COOKIE_BYTES = 128 * 1024;
var MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
fs.mkdirSync(JOBS_BASE_DIR, { recursive: true });
var jobs = /* @__PURE__ */ new Map();
var allowedThumbnailUrls = /* @__PURE__ */ new Set();
var MAX_ALLOWED_THUMBNAILS = 200;
function trackThumbnailUrl(url) {
  if (!url || !url.startsWith("http")) return;
  if (allowedThumbnailUrls.size >= MAX_ALLOWED_THUMBNAILS) {
    const first = allowedThumbnailUrls.values().next().value;
    if (first) allowedThumbnailUrls.delete(first);
  }
  allowedThumbnailUrls.add(url);
}
function resolveYtDlpBinary() {
  if (fs.existsSync(LOCAL_YTDLP_PATH)) {
    return LOCAL_YTDLP_PATH;
  }
  return "yt-dlp";
}
function cleanupJobFiles(record) {
  try {
    const resolved = path.resolve(record.jobDir);
    if (resolved.startsWith(JOBS_BASE_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  } catch {
  }
}
setInterval(() => {
  const now = Date.now();
  for (const [id, record] of jobs.entries()) {
    if (now - record.createdAtMs > JOB_TTL_MS && record.job.status !== "downloading" && record.job.status !== "converting") {
      cleanupJobFiles(record);
      jobs.delete(id);
    }
  }
}, 60 * 1e3).unref();
async function assertSafeResolvedUrl(rawUrl) {
  const check = validateMediaUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl) {
    return check;
  }
  if (check.isLocalSample) {
    return check;
  }
  const hostname = check.hostname;
  if (!hostname) {
    return { valid: false, reason: "Nama host tautan tidak valid." };
  }
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records.length) {
      return { valid: false, reason: "Domain tautan tidak dapat ditemukan." };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          valid: false,
          reason: "Domain mengarah ke alamat jaringan internal yang tidak diizinkan."
        };
      }
    }
  } catch {
    return {
      valid: false,
      reason: "Tidak dapat menghubungi domain tautan tersebut. Periksa koneksi atau ejaan URL."
    };
  }
  return check;
}
function writeTempCookiesFile(cookiesText, dir) {
  if (typeof cookiesText !== "string") return null;
  const trimmed = cookiesText.trim();
  if (!trimmed) return null;
  if (Buffer.byteLength(trimmed, "utf8") > MAX_COOKIE_BYTES) {
    throw new Error("Ukuran file cookies melebihi batas maksimal 128 KB.");
  }
  const cookiePath = path.resolve(dir, "cookies.txt");
  if (!cookiePath.startsWith(path.resolve(dir) + path.sep)) {
    throw new Error("Lokasi file cookies tidak valid.");
  }
  fs.writeFileSync(cookiePath, trimmed + "\n", { encoding: "utf8", mode: 384 });
  return cookiePath;
}
function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
  }
}
function getLocalSampleAnalysis() {
  const sampleDuration = 8;
  const rawFormats = [
    { formatId: "sample-1080", ext: "mp4", width: 1920, height: 1080, fps: 30, vcodec: "h264", acodec: "aac", tbr: 4200, filesize: 42e5, hasVideo: true, hasAudio: true },
    { formatId: "sample-720", ext: "mp4", width: 1280, height: 720, fps: 30, vcodec: "h264", acodec: "aac", tbr: 2400, filesize: 24e5, hasVideo: true, hasAudio: true },
    { formatId: "sample-480", ext: "mp4", width: 854, height: 480, fps: 30, vcodec: "h264", acodec: "aac", tbr: 1100, filesize: 11e5, hasVideo: true, hasAudio: true },
    { formatId: "sample-360", ext: "mp4", width: 640, height: 360, fps: 30, vcodec: "h264", acodec: "aac", tbr: 650, filesize: 65e4, hasVideo: true, hasAudio: true },
    { formatId: "sample-240", ext: "mp4", width: 426, height: 240, fps: 30, vcodec: "h264", acodec: "aac", tbr: 380, filesize: 38e4, hasVideo: true, hasAudio: true },
    { formatId: "sample-144", ext: "mp4", width: 256, height: 144, fps: 30, vcodec: "h264", acodec: "aac", tbr: 180, filesize: 18e4, hasVideo: true, hasAudio: true }
  ];
  return {
    id: "local-sample-danau-alpine",
    url: LOCAL_SAMPLE_URL,
    title: "Danau Alpine Saat Senja \u2014 Video Uji UnduhKlip",
    uploader: "Studio Uji Lokal (FFmpeg)",
    duration: sampleDuration,
    thumbnail: "/src/assets/images/sample_studio_reel_1798700291369.jpg",
    platform: detectPlatform(LOCAL_SAMPLE_URL),
    maxHeight: 1080,
    extractor: "local_ffmpeg",
    isLocalSample: true,
    rawFormats,
    analyzedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function classifyYtDlpError(stderr, platformName) {
  const lower = stderr.toLowerCase();
  if (lower.includes("sign in to confirm") || lower.includes("not a bot") || lower.includes("cookies") || lower.includes("logged-in") || lower.includes("login required") || lower.includes("private video")) {
    return {
      error: `${platformName} meminta verifikasi login atau cookies pada server cloud ini.`,
      code: "AUTH_REQUIRED",
      needsCookies: true
    };
  }
  if (lower.includes("unsupported url")) {
    return {
      error: `Tautan ini belum didukung secara langsung oleh mesin ekstraksi.`,
      code: "UNSUPPORTED"
    };
  }
  if (lower.includes("timed out") || lower.includes("timeout")) {
    return {
      error: `Waktu tunggu habis saat menghubungi ${platformName}. Silakan coba lagi.`,
      code: "TIMEOUT"
    };
  }
  return {
    error: `Gagal mengambil informasi media dari ${platformName}. Pastikan tautan bersifat publik dan dapat diakses.`,
    code: "ENGINE_ERROR"
  };
}
function runCaptureProcess(command, args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const child = spawn(command, args, {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONIOENCODING: "utf-8" }
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      if (stdout.length < 10 * 1024 * 1024) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      if (stderr.length < 2 * 1024 * 1024) stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: err.message, code: 1, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code, timedOut });
    });
  });
}
function sanitizeCookiePath(rawPath) {
  if (!rawPath) return null;
  const resolved = path.resolve(rawPath);
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }
  return null;
}
function buildFfmpegSampleArgs(outPath, kind, container, height, bitrateKbps) {
  const is8k = height >= 4e3;
  const is4k = height >= 2e3;
  const duration = is8k ? "3" : is4k ? "5" : "8";
  const audioInput = "sine=frequency=220:sample_rate=44100,volume=0.14";
  if (kind === "audio") {
    const base2 = [
      "-y",
      "-f",
      "lavfi",
      "-t",
      "8",
      "-i",
      audioInput
    ];
    if (container === "mp3") {
      return [...base2, "-c:a", "libmp3lame", "-b:a", `${bitrateKbps}k`, "-ar", "44100", outPath];
    }
    if (container === "m4a") {
      return [...base2, "-c:a", "aac", "-b:a", `${bitrateKbps}k`, "-ar", "44100", outPath];
    }
    if (container === "flac") {
      const ar = bitrateKbps >= 900 ? "48000" : "44100";
      return [...base2, "-c:a", "flac", "-ar", ar, outPath];
    }
    if (container === "wav") {
      const ar = bitrateKbps >= 1500 ? "48000" : "44100";
      return [...base2, "-c:a", "pcm_s16le", "-ar", ar, outPath];
    }
    if (container === "ogg") {
      return [...base2, "-c:a", "libvorbis", "-b:a", `${bitrateKbps}k`, outPath];
    }
    return [...base2, "-c:a", "libopus", "-b:a", `${bitrateKbps}k`, outPath];
  }
  const safeHeight = Math.max(144, Math.min(4320, Math.round(height / 2) * 2));
  const safeWidth = Math.round(safeHeight * 16 / 9 / 2) * 2;
  const scaleFilter = `scale=${safeWidth}:${safeHeight}:flags=lanczos,format=yuv420p`;
  const inputSource = fs.existsSync(SAMPLE_IMAGE_PATH) ? ["-loop", "1", "-framerate", "24", "-t", duration, "-i", SAMPLE_IMAGE_PATH] : ["-f", "lavfi", "-t", duration, "-i", `testsrc=size=${Math.min(1280, safeWidth)}x${Math.min(720, safeHeight)}:rate=24`];
  const base = [
    "-y",
    ...inputSource,
    "-f",
    "lavfi",
    "-t",
    duration,
    "-i",
    audioInput,
    "-vf",
    scaleFilter,
    "-shortest"
  ];
  if (container === "webm") {
    const crf2 = safeHeight >= 2e3 ? "36" : "32";
    return [...base, "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-crf", crf2, "-b:v", "0", "-c:a", "libopus", "-b:a", "128k", outPath];
  }
  const preset = safeHeight >= 1440 ? "ultrafast" : "veryfast";
  const crf = safeHeight >= 2e3 ? "28" : "23";
  const extra = container === "mp4" ? ["-movflags", "+faststart"] : [];
  return [...base, "-c:v", "libx264", "-preset", preset, "-crf", crf, "-c:a", "aac", "-b:a", "128k", ...extra, outPath];
}
function runFfmpegWithProgress(record, args, expectedDurationSec) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { shell: false, stdio: ["ignore", "pipe", "pipe"] });
    record.process = child;
    let stderrTail = "";
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderrTail = (stderrTail + text).slice(-2e3);
      const timeMatch = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (timeMatch && expectedDurationSec > 0) {
        const secs = Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3]);
        const pct = Math.min(97, Math.max(5, Math.round(secs / expectedDurationSec * 100)));
        record.job.progress = Math.max(record.job.progress, pct);
      }
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      record.process = null;
      if (record.cancelled) {
        reject(new Error("CANCELLED"));
        return;
      }
      if (code !== 0) {
        reject(new Error(stderrTail.trim().split("\n").slice(-2).join(" ") || `FFmpeg keluar dengan kode ${code}`));
        return;
      }
      resolve();
    });
  });
}
function runYtDlpDownload(record, args) {
  return new Promise((resolve, reject) => {
    const bin = resolveYtDlpBinary();
    const child = spawn(bin, args, {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONIOENCODING: "utf-8" }
    });
    record.process = child;
    let stderrTail = "";
    const handleLine = (line) => {
      const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?([^\s]+))?(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([^\s]+))?/);
      if (match) {
        const pct = Number(match[1]);
        if (Number.isFinite(pct)) {
          record.job.progress = Math.min(95, Math.max(1, Math.round(pct)));
        }
        if (match[3] && match[3] !== "Unknown") record.job.speed = match[3];
        if (match[4] && match[4] !== "Unknown") record.job.eta = match[4];
      }
      if (line.includes("[Merger]") || line.includes("[ExtractAudio]") || line.includes("[VideoConvertor]")) {
        record.job.status = "converting";
        record.job.progress = Math.max(record.job.progress, 92);
      }
    };
    let stdoutBuf = "";
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? "";
      for (const l of lines) handleLine(l);
    });
    child.stderr.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-3e3);
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      record.process = null;
      if (record.cancelled) {
        reject(new Error("CANCELLED"));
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
function findLargestDownloadedFile(dir, excludedNames) {
  const entries = fs.readdirSync(dir);
  let bestPath = null;
  let bestSize = -1;
  for (const name of entries) {
    if (excludedNames.has(name) || name.endsWith(".part") || name.endsWith(".ytdl") || name === "cookies.txt") {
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
async function processJob(record, payload) {
  let tempCookiePath = null;
  try {
    record.job.status = payload.isLocalSample ? "converting" : "downloading";
    record.job.progress = 3;
    const finalFilename = sanitizeFilename(payload.title, payload.container);
    const outPath = path.resolve(record.jobDir, finalFilename);
    if (!outPath.startsWith(path.resolve(record.jobDir) + path.sep)) {
      throw new Error("Jalur berkas keluaran tidak valid.");
    }
    if (payload.isLocalSample) {
      const targetHeight = payload.height || 1080;
      const targetBitrate = payload.bitrateKbps || 192;
      const args = buildFfmpegSampleArgs(outPath, payload.kind, payload.container, targetHeight, targetBitrate);
      const expectedDuration = payload.kind === "audio" ? 8 : targetHeight >= 4e3 ? 3 : targetHeight >= 2e3 ? 5 : 8;
      await runFfmpegWithProgress(record, args, expectedDuration);
      const stat2 = fs.statSync(outPath);
      record.filePath = outPath;
      record.job.filename = finalFilename;
      record.job.totalBytes = stat2.size;
      record.job.progress = 100;
      record.job.status = "done";
      return;
    }
    const ffmpegExpectedSec = payload.durationSeconds && payload.durationSeconds > 0 ? payload.durationSeconds : 60;
    tempCookiePath = writeTempCookiesFile(payload.cookiesText, record.jobDir);
    const envCookiePath = !tempCookiePath ? sanitizeCookiePath(process.env.YTDLP_COOKIES_PATH) : null;
    const cookiePath = tempCookiePath || envCookiePath;
    const rawTemplate = path.resolve(record.jobDir, "source.%(ext)s");
    const ytArgs = [
      "--newline",
      "--progress",
      "--no-playlist",
      "--no-warnings",
      "--socket-timeout",
      "20",
      "--retries",
      "3",
      "-o",
      rawTemplate
    ];
    if (cookiePath) {
      ytArgs.push("--cookies", cookiePath);
    }
    if (payload.kind === "audio") {
      ytArgs.push("-f", "bestaudio/best");
      const bitrate = Math.max(64, Math.min(320, payload.bitrateKbps || 192));
      if (payload.container === "mp3" || payload.container === "m4a" || payload.container === "ogg" || payload.container === "opus" || payload.container === "flac" || payload.container === "wav") {
        const audioFormat = payload.container === "ogg" ? "vorbis" : payload.container;
        ytArgs.push("-x", "--audio-format", audioFormat);
        if (payload.container !== "flac" && payload.container !== "wav") {
          ytArgs.push("--audio-quality", `${bitrate}K`);
        }
      }
      ytArgs.push("--", payload.url);
      await runYtDlpDownload(record, ytArgs);
      const downloaded = findLargestDownloadedFile(record.jobDir, /* @__PURE__ */ new Set());
      if (!downloaded) throw new Error("Berkas audio tidak ditemukan setelah proses selesai.");
      if (payload.container === "flac" || payload.container === "wav") {
        const ar = (payload.bitrateKbps || 0) >= 900 ? "48000" : "44100";
        record.job.status = "converting";
        const args = payload.container === "wav" ? ["-y", "-i", downloaded, "-c:a", "pcm_s16le", "-ar", ar, outPath] : ["-y", "-i", downloaded, "-c:a", "flac", "-ar", ar, outPath];
        await runFfmpegWithProgress(record, args, ffmpegExpectedSec);
        if (downloaded !== outPath) safeUnlink(downloaded);
        record.filePath = outPath;
      } else {
        if (downloaded !== outPath) fs.renameSync(downloaded, outPath);
        record.filePath = outPath;
      }
    } else {
      const targetHeight = Math.max(144, Math.min(4320, payload.height || 1080));
      const needsPostTranscode = payload.mode === "upscale" || payload.mode === "convert";
      if (payload.formatId && isValidFormatId(payload.formatId) && payload.mode === "native") {
        ytArgs.push("-f", `${payload.formatId}+bestaudio/${payload.formatId}/best`);
      } else if (payload.mode === "upscale") {
        ytArgs.push("-f", "bestvideo+bestaudio/best");
      } else {
        ytArgs.push("-f", `bestvideo[height<=${targetHeight}]+bestaudio/best[height<=${targetHeight}]/best`);
      }
      ytArgs.push("--merge-output-format", payload.container);
      ytArgs.push("--", payload.url);
      await runYtDlpDownload(record, ytArgs);
      const downloaded = findLargestDownloadedFile(record.jobDir, /* @__PURE__ */ new Set());
      if (!downloaded) throw new Error("Berkas video tidak ditemukan setelah proses selesai.");
      if (needsPostTranscode) {
        record.job.status = "converting";
        record.job.progress = Math.max(record.job.progress, 90);
        const safeHeight = Math.round(targetHeight / 2) * 2;
        const vf = `scale=-2:${safeHeight}:flags=lanczos,format=yuv420p`;
        const transcodeOut = downloaded === outPath ? path.resolve(record.jobDir, `converted-${finalFilename}`) : outPath;
        const ffArgs = payload.container === "webm" ? ["-y", "-i", downloaded, "-vf", vf, "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-crf", "33", "-b:v", "0", "-c:a", "libopus", "-b:a", "128k", transcodeOut] : ["-y", "-i", downloaded, "-vf", vf, "-c:v", "libx264", "-preset", safeHeight >= 1440 ? "ultrafast" : "veryfast", "-crf", "24", "-c:a", "aac", "-b:a", "128k", ...payload.container === "mp4" ? ["-movflags", "+faststart"] : [], transcodeOut];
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
    record.job.status = "done";
    record.job.speed = void 0;
    record.job.eta = void 0;
  } catch (err) {
    if (record.cancelled || err instanceof Error && err.message === "CANCELLED") {
      record.job.status = "cancelled";
      record.job.error = "Unduhan dibatalkan.";
      cleanupJobFiles(record);
      return;
    }
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan saat memproses media.";
    const classified = classifyYtDlpError(msg, record.job.platformName);
    record.job.status = "error";
    record.job.error = classified.code === "ENGINE_ERROR" ? msg.slice(0, 220) : classified.error;
    cleanupJobFiles(record);
  } finally {
    safeUnlink(tempCookiePath);
  }
}
async function createServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      hasYtdlp: fs.existsSync(LOCAL_YTDLP_PATH)
    });
  });
  app.post("/api/analyze", async (req, res) => {
    const rawUrl = typeof req.body?.url === "string" ? req.body.url : "";
    const cookiesText = typeof req.body?.cookies === "string" ? req.body.cookies : void 0;
    const validation = await assertSafeResolvedUrl(rawUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({
        error: validation.reason || "Tautan tidak valid.",
        code: validation.reason?.includes("lokal") || validation.reason?.includes("internal") ? "BLOCKED_URL" : "INVALID_URL"
      });
      return;
    }
    if (validation.isLocalSample) {
      res.json(getLocalSampleAnalysis());
      return;
    }
    const platform = detectPlatform(validation.normalizedUrl);
    const reqTmpDir = fs.mkdtempSync(path.resolve(JOBS_BASE_DIR, "meta-"));
    let tempCookiePath = null;
    try {
      tempCookiePath = writeTempCookiesFile(cookiesText, reqTmpDir);
      const envCookiePath = !tempCookiePath ? sanitizeCookiePath(process.env.YTDLP_COOKIES_PATH) : null;
      const cookiePath = tempCookiePath || envCookiePath;
      const args = [
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "--socket-timeout",
        "15"
      ];
      if (cookiePath) args.push("--cookies", cookiePath);
      args.push("--", validation.normalizedUrl);
      const bin = resolveYtDlpBinary();
      const result = await runCaptureProcess(bin, args, 28e3);
      if (result.timedOut) {
        res.status(504).json({
          error: `Waktu tunggu habis saat menganalisis tautan dari ${platform.name}.`,
          code: "TIMEOUT",
          platform
        });
        return;
      }
      if (result.code !== 0 || !result.stdout.trim() || result.stdout.trim() === "null") {
        const classified = classifyYtDlpError(result.stderr || result.stdout, platform.name);
        res.status(classified.code === "AUTH_REQUIRED" ? 403 : 422).json({
          error: classified.error,
          code: classified.code,
          needsCookies: classified.needsCookies,
          platform
        });
        return;
      }
      const data = JSON.parse(result.stdout);
      const rawList = Array.isArray(data.formats) ? data.formats : [];
      const parsedFormats = [];
      for (const f of rawList) {
        if (!f || typeof f !== "object") continue;
        const fmt = f;
        const formatId = typeof fmt.format_id === "string" ? fmt.format_id : "";
        if (!formatId || !isValidFormatId(formatId)) continue;
        const vcodec = typeof fmt.vcodec === "string" ? fmt.vcodec : "none";
        const acodec = typeof fmt.acodec === "string" ? fmt.acodec : "none";
        const height = typeof fmt.height === "number" && fmt.height > 0 ? Math.round(fmt.height) : void 0;
        const width = typeof fmt.width === "number" && fmt.width > 0 ? Math.round(fmt.width) : void 0;
        const hasVideo = vcodec !== "none" || Boolean(height && height > 0);
        const hasAudio = acodec !== "none" || !hasVideo && typeof fmt.abr === "number" && fmt.abr > 0;
        parsedFormats.push({
          formatId,
          ext: typeof fmt.ext === "string" ? fmt.ext : "mp4",
          resolution: typeof fmt.resolution === "string" ? fmt.resolution : void 0,
          width,
          height,
          fps: typeof fmt.fps === "number" ? Math.round(fmt.fps) : void 0,
          vcodec,
          acodec,
          abr: typeof fmt.abr === "number" ? Math.round(fmt.abr) : void 0,
          tbr: typeof fmt.tbr === "number" ? Math.round(fmt.tbr) : void 0,
          filesize: typeof fmt.filesize === "number" ? fmt.filesize : void 0,
          filesizeApprox: typeof fmt.filesize_approx === "number" ? fmt.filesize_approx : void 0,
          hasVideo,
          hasAudio,
          formatNote: typeof fmt.format_note === "string" ? fmt.format_note : void 0
        });
      }
      const maxHeight = parsedFormats.reduce((max, item) => Math.max(max, item.height || 0), 0);
      const rawThumb = typeof data.thumbnail === "string" && data.thumbnail.startsWith("http") ? data.thumbnail : null;
      if (rawThumb) trackThumbnailUrl(rawThumb);
      const analysis = {
        id: crypto.randomUUID(),
        url: validation.normalizedUrl,
        title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Media Tanpa Judul",
        uploader: typeof data.uploader === "string" && data.uploader.trim() || typeof data.channel === "string" && data.channel.trim() || platform.name,
        duration: typeof data.duration === "number" && Number.isFinite(data.duration) ? data.duration : 0,
        thumbnail: rawThumb ? `/api/thumbnail?url=${encodeURIComponent(rawThumb)}` : null,
        platform,
        maxHeight,
        extractor: typeof data.extractor_key === "string" ? data.extractor_key : platform.id,
        rawFormats: parsedFormats,
        analyzedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      res.json(analysis);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Gagal menganalisis tautan.",
        code: "ENGINE_ERROR"
      });
    } finally {
      safeUnlink(tempCookiePath);
      try {
        fs.rmSync(reqTmpDir, { recursive: true, force: true });
      } catch {
      }
    }
  });
  app.get("/api/thumbnail", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    if (!rawUrl || !allowedThumbnailUrls.has(rawUrl)) {
      res.status(404).end();
      return;
    }
    try {
      let currentUrl = rawUrl;
      let upstream = null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8e3);
      try {
        for (let hop = 0; hop < 3; hop += 1) {
          const safe = await assertSafeResolvedUrl(currentUrl);
          if (!safe.valid || !safe.normalizedUrl || safe.isLocalSample) {
            res.status(403).end();
            return;
          }
          const resp = await fetch(safe.normalizedUrl, {
            signal: controller.signal,
            redirect: "manual",
            headers: { "User-Agent": "Mozilla/5.0" }
          });
          if (resp.status >= 300 && resp.status < 400) {
            const location = resp.headers.get("location");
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
      const contentType = upstream.headers.get("content-type") || "";
      if (!contentType.startsWith("image/")) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > MAX_THUMBNAIL_BYTES) {
        res.status(413).end();
        return;
      }
      res.setHeader("Content-Type", contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });
  app.post("/api/download", async (req, res) => {
    const activeCount = [...jobs.values()].filter(
      (r) => r.job.status === "queued" || r.job.status === "downloading" || r.job.status === "converting"
    ).length;
    if (activeCount >= MAX_CONCURRENT_JOBS) {
      res.status(429).json({
        error: `Terlalu banyak unduhan aktif bersamaan (maks. ${MAX_CONCURRENT_JOBS}). Tunggu salah satu selesai.`
      });
      return;
    }
    const rawUrl = typeof req.body?.url === "string" ? req.body.url : "";
    const validation = await assertSafeResolvedUrl(rawUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({ error: validation.reason || "Tautan tidak valid." });
      return;
    }
    const kind = req.body?.kind === "audio" ? "audio" : "video";
    const rawContainer = typeof req.body?.container === "string" ? req.body.container.toLowerCase() : "";
    if (!isValidContainer(kind, rawContainer)) {
      res.status(400).json({ error: "Format wadah media tidak valid." });
      return;
    }
    const formatId = typeof req.body?.formatId === "string" ? req.body.formatId : void 0;
    if (!isValidFormatId(formatId)) {
      res.status(400).json({ error: "Pengidentifikasi format tidak valid." });
      return;
    }
    const height = typeof req.body?.height === "number" && Number.isFinite(req.body.height) ? Math.max(144, Math.min(4320, Math.round(req.body.height))) : void 0;
    const bitrateKbps = typeof req.body?.bitrateKbps === "number" && Number.isFinite(req.body.bitrateKbps) ? Math.max(64, Math.min(1536, Math.round(req.body.bitrateKbps))) : void 0;
    const mode = req.body?.mode === "native" || req.body?.mode === "upscale" ? req.body.mode : "convert";
    const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 120) : "unduhklip-media";
    const platform = detectPlatform(validation.normalizedUrl);
    const qualityLabel = typeof req.body?.qualityLabel === "string" && req.body.qualityLabel.trim() ? req.body.qualityLabel.trim().slice(0, 40) : kind === "audio" ? `${bitrateKbps || 192} kbps` : `${height || 1080}p`;
    const durationSeconds = typeof req.body?.durationSeconds === "number" && Number.isFinite(req.body.durationSeconds) ? Math.max(1, Math.min(86400, Math.round(req.body.durationSeconds))) : void 0;
    const cookiesText = typeof req.body?.cookies === "string" ? req.body.cookies : void 0;
    const id = crypto.randomUUID();
    const jobDir = path.resolve(JOBS_BASE_DIR, id);
    fs.mkdirSync(jobDir, { recursive: true });
    const job = {
      id,
      url: validation.normalizedUrl,
      title,
      platformName: platform.name,
      kind,
      container: rawContainer,
      qualityLabel,
      status: "queued",
      progress: 0,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      isLocalSample: Boolean(validation.isLocalSample)
    };
    const record = {
      job,
      filePath: null,
      jobDir,
      process: null,
      cancelled: false,
      createdAtMs: Date.now()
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
      isLocalSample: Boolean(validation.isLocalSample)
    });
    res.status(202).json({ job });
  });
  app.get("/api/jobs/:id", (req, res) => {
    const id = req.params.id;
    const record = jobs.get(id);
    if (!record) {
      res.status(404).json({ error: "Tugas unduhan tidak ditemukan atau sudah kedaluwarsa." });
      return;
    }
    res.json({ job: record.job });
  });
  app.get("/api/jobs/:id/file", (req, res) => {
    const id = req.params.id;
    const record = jobs.get(id);
    if (!record || record.job.status !== "done" || !record.filePath) {
      res.status(404).json({ error: "Berkas belum siap atau sudah kedaluwarsa." });
      return;
    }
    const resolved = path.resolve(record.filePath);
    if (!resolved.startsWith(JOBS_BASE_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: "Berkas tidak tersedia." });
      return;
    }
    const downloadName = sanitizeFilename(record.job.title, record.job.container);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.download(resolved, downloadName);
  });
  app.delete("/api/jobs/:id", (req, res) => {
    const id = req.params.id;
    const record = jobs.get(id);
    if (!record) {
      res.status(404).json({ error: "Tugas tidak ditemukan." });
      return;
    }
    record.cancelled = true;
    if (record.process) {
      try {
        record.process.kill("SIGTERM");
      } catch {
      }
    }
    cleanupJobFiles(record);
    jobs.delete(id);
    res.json({ ok: true });
  });
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }
  app.listen(PORT, HOST, () => {
    console.log(`UnduhKlip server berjalan di http://localhost:${PORT}`);
  });
}
createServer().catch((err) => {
  console.error("Gagal menjalankan server:", err);
  process.exit(1);
});
