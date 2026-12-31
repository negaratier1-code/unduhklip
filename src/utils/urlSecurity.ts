import type { PlatformId, PlatformInfo } from '../types';

export const LOCAL_SAMPLE_URL = 'unduhklip://sample/danau-alpine';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  hostname?: string;
  isLocalSample?: boolean;
  reason?: string;
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

export function isPrivateOrReservedIp(rawAddress: string): boolean {
  const addr = rawAddress.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!addr) return true;

  const ipv4 = parseIpv4(addr);
  if (ipv4) {
    const [a, b] = ipv4;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0) return true; // 192.0.0.0/24
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // IPv6 checks
  if (addr.includes(':')) {
    if (addr === '::' || addr === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    const mappedIdx = addr.lastIndexOf(':');
    const tail = addr.slice(mappedIdx + 1);
    if (tail.includes('.') && isPrivateOrReservedIp(tail)) {
      return true;
    }
    if (
      addr.startsWith('fc') ||
      addr.startsWith('fd') ||
      addr.startsWith('fe8') ||
      addr.startsWith('fe9') ||
      addr.startsWith('fea') ||
      addr.startsWith('feb') ||
      addr.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }

  return false;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }
  if (isPrivateOrReservedIp(host)) {
    return true;
  }
  // Block single-label internal hostnames (e.g. "redis", "db", "metadata")
  if (!host.includes('.') && !host.includes(':')) {
    return true;
  }
  return false;
}

export function validateMediaUrl(input: string): UrlValidationResult {
  const trimmed = (input ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Masukkan tautan video atau audio terlebih dahulu.' };
  }

  if (trimmed === LOCAL_SAMPLE_URL) {
    return {
      valid: true,
      normalizedUrl: LOCAL_SAMPLE_URL,
      hostname: 'sample.local',
      isLocalSample: true,
    };
  }

  if (trimmed.length > 2048) {
    return { valid: false, reason: 'Tautan terlalu panjang (maksimal 2048 karakter).' };
  }

  if (/[\r\n\0]/.test(trimmed)) {
    return { valid: false, reason: 'Tautan mengandung karakter tidak valid.' };
  }

  // Ensure users without protocol get a helpful parse attempt only for domain-like strings
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : trimmed.includes('.')
      ? `https://${trimmed}`
      : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, reason: 'Format tautan tidak valid. Pastikan diawali https:// atau http://.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Hanya tautan dengan protokol http:// atau https:// yang didukung.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Tautan tidak boleh menyertakan kredensial login di dalam URL.' };
  }

  if (isBlockedHostname(parsed.hostname)) {
    return {
      valid: false,
      reason: 'Alamat lokal atau jaringan privat tidak diizinkan demi keamanan server.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
    isLocalSample: false,
  };
}

export function detectPlatform(url: string): PlatformInfo {
  const trimmed = (url ?? '').trim();
  if (trimmed === LOCAL_SAMPLE_URL) {
    return {
      id: 'local_sample',
      name: 'Video Uji Lokal',
      supported: true,
      hint: 'Dibuat langsung dengan FFmpeg untuk menguji konversi MP4/WebM/MKV & MP3/FLAC/WAV.',
    };
  }

  let host = '';
  try {
    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
    host = new URL(candidate).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return { id: 'other', name: 'Tautan Lainnya', supported: true, hint: 'Mendukung lebih dari 1.700 situs media.' };
  }

  const matches = (domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

  const table: Array<{ id: PlatformId; name: string; domains: string[]; hint: string }> = [
    {
      id: 'youtube',
      name: 'YouTube',
      domains: ['youtube.com', 'youtu.be', 'music.youtube.com'],
      hint: 'Video, Shorts, dan YouTube Music hingga 4K/8K.',
    },
    {
      id: 'tiktok',
      name: 'TikTok',
      domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
      hint: 'Video vertikal HD dan ekstraksi audio MP3.',
    },
    {
      id: 'instagram',
      name: 'Instagram',
      domains: ['instagram.com', 'instagr.am'],
      hint: 'Reels, postingan video, dan audio.',
    },
    {
      id: 'twitter',
      name: 'X (Twitter)',
      domains: ['twitter.com', 'x.com', 't.co'],
      hint: 'Video dan GIF dari unggahan publik.',
    },
    {
      id: 'facebook',
      name: 'Facebook',
      domains: ['facebook.com', 'fb.watch', 'fb.com'],
      hint: 'Reels dan video publik HD.',
    },
    {
      id: 'vimeo',
      name: 'Vimeo',
      domains: ['vimeo.com', 'player.vimeo.com'],
      hint: 'Video kualitas studio hingga 4K.',
    },
    {
      id: 'reddit',
      name: 'Reddit',
      domains: ['reddit.com', 'v.redd.it'],
      hint: 'Video Reddit dengan penggabungan audio otomatis.',
    },
    {
      id: 'soundcloud',
      name: 'SoundCloud',
      domains: ['soundcloud.com', 'on.soundcloud.com'],
      hint: 'Audio musik dalam MP3, M4A, FLAC, atau WAV.',
    },
    {
      id: 'archive',
      name: 'Internet Archive',
      domains: ['archive.org'],
      hint: 'Arsip film dan audio publik Creative Commons.',
    },
    {
      id: 'twitch',
      name: 'Twitch',
      domains: ['twitch.tv', 'clips.twitch.tv'],
      hint: 'Klip dan siaran ulang publik.',
    },
    {
      id: 'dailymotion',
      name: 'Dailymotion',
      domains: ['dailymotion.com', 'dai.ly'],
      hint: 'Video HD dan konversi audio.',
    },
  ];

  for (const entry of table) {
    if (matches(entry.domains)) {
      return {
        id: entry.id,
        name: entry.name,
        supported: true,
        hint: entry.hint,
      };
    }
  }

  return {
    id: 'other',
    name: host || 'Platform Lain',
    supported: true,
    hint: 'Akan diproses melalui mesin ekstraksi universal (1.700+ situs).',
  };
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
