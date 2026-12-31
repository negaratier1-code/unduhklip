import type {
  AudioContainer,
  DownloadOption,
  MediaAnalysis,
  MediaContainer,
  MediaKind,
  RawFormatInfo,
  SortDirection,
  VideoContainer,
} from '../types';

export const VIDEO_CONTAINERS: ReadonlyArray<{ id: VideoContainer; label: string; description: string }> = [
  { id: 'mp4', label: 'MP4', description: 'Kompatibilitas universal di semua perangkat (H.264 / AAC)' },
  { id: 'webm', label: 'WebM', description: 'Ukuran hemat dengan kualitas tinggi untuk web (VP9 / Opus)' },
  { id: 'mkv', label: 'MKV', description: 'Wadah arsip fleksibel tanpa kehilangan kualitas' },
];

export const AUDIO_CONTAINERS: ReadonlyArray<{ id: AudioContainer; label: string; description: string }> = [
  { id: 'mp3', label: 'MP3', description: 'Format audio paling populer untuk semua pemutar' },
  { id: 'm4a', label: 'M4A', description: 'Efisien dan jernih untuk perangkat Apple & seluler' },
  { id: 'flac', label: 'FLAC', description: 'Audio lossless tanpa kompresi yang merusak kualitas' },
  { id: 'wav', label: 'WAV', description: 'Audio PCM mentah untuk kebutuhan editing profesional' },
  { id: 'ogg', label: 'OGG', description: 'Format terbuka dengan rasio kompresi seimbang' },
  { id: 'opus', label: 'Opus', description: 'Efisiensi bitrate terbaik untuk suara & musik' },
];

export const VIDEO_QUALITY_LADDER: ReadonlyArray<{
  height: number;
  label: string;
  tierName: string;
  approxKbps: number;
}> = [
  { height: 4320, label: '8K (4320p)', tierName: 'Ultra HD 8K', approxKbps: 36000 },
  { height: 2160, label: '4K (2160p)', tierName: 'Ultra HD 4K', approxKbps: 18000 },
  { height: 1440, label: '2K (1440p)', tierName: 'Quad HD', approxKbps: 9000 },
  { height: 1080, label: '1080p', tierName: 'Full HD', approxKbps: 4800 },
  { height: 720, label: '720p', tierName: 'HD', approxKbps: 2500 },
  { height: 480, label: '480p', tierName: 'Standar', approxKbps: 1100 },
  { height: 360, label: '360p', tierName: 'Hemat Data', approxKbps: 650 },
  { height: 240, label: '240p', tierName: 'Rendah', approxKbps: 380 },
  { height: 144, label: '144p', tierName: 'Paling Rendah', approxKbps: 180 },
];

export const AUDIO_BITRATE_LADDER: ReadonlyArray<{
  bitrateKbps: number;
  label: string;
  tierName: string;
}> = [
  { bitrateKbps: 320, label: '320 kbps', tierName: 'Studio Tertinggi' },
  { bitrateKbps: 256, label: '256 kbps', tierName: 'Tinggi' },
  { bitrateKbps: 192, label: '192 kbps', tierName: 'Seimbang' },
  { bitrateKbps: 128, label: '128 kbps', tierName: 'Standar' },
  { bitrateKbps: 96, label: '96 kbps', tierName: 'Hemat Ruang' },
  { bitrateKbps: 64, label: '64 kbps', tierName: 'Paling Rendah' },
];

export function estimateBytesFromBitrate(durationSec: number, totalKbps: number): number | null {
  if (!durationSec || durationSec <= 0 || !totalKbps || totalKbps <= 0) return null;
  return Math.round((durationSec * totalKbps * 1000) / 8);
}

function getTierNameForHeight(height: number): string {
  if (height >= 4000) return 'Ultra HD 8K';
  if (height >= 2000) return 'Ultra HD 4K';
  if (height >= 1400) return 'Quad HD 2K';
  if (height >= 1000) return 'Full HD';
  if (height >= 700) return 'HD';
  if (height >= 450) return 'Standar';
  if (height >= 340) return 'Hemat Data';
  if (height >= 220) return 'Rendah';
  return 'Paling Rendah';
}

function labelForHeight(height: number): string {
  if (height >= 4320) return '8K (4320p)';
  if (height >= 2160) return '4K (2160p)';
  if (height >= 1440) return '2K (1440p)';
  return `${height}p`;
}

function codecShortLabel(vcodec?: string, acodec?: string, container?: MediaContainer): string {
  const cleanV = vcodec && vcodec !== 'none' ? vcodec.split('.')[0].toUpperCase() : '';
  const cleanA = acodec && acodec !== 'none' ? acodec.split('.')[0].toUpperCase() : '';
  if (cleanV && cleanA) return `${cleanV} · ${cleanA}`;
  if (container === 'mp4') return 'H.264 · AAC';
  if (container === 'webm') return 'VP9 · Opus';
  if (container === 'mkv') return 'H.264 · AAC';
  if (container === 'mp3') return 'MP3';
  if (container === 'm4a') return 'AAC';
  if (container === 'flac') return 'FLAC 16-bit';
  if (container === 'wav') return 'PCM 16-bit';
  if (container === 'ogg') return 'Vorbis';
  if (container === 'opus') return 'Opus';
  return cleanV || cleanA || 'Otomatis';
}

export function buildDownloadOptions(
  analysis: MediaAnalysis,
  kind: MediaKind,
  container: MediaContainer,
  sort: SortDirection
): DownloadOption[] {
  const duration = analysis.duration || 0;

  if (kind === 'audio') {
    const audioContainer = container as AudioContainer;
    const isLossless = audioContainer === 'flac' || audioContainer === 'wav';

    if (isLossless) {
      const approxKbps = audioContainer === 'wav' ? 1411 : 850;
      return [
        {
          id: `audio-${audioContainer}-lossless`,
          kind: 'audio',
          container: audioContainer,
          label: audioContainer === 'wav' ? 'PCM Lossless (44.1 kHz)' : 'FLAC Lossless (44.1 kHz)',
          tierName: 'Kualitas Asli Tanpa Kompresi',
          resolutionLabel: audioContainer === 'wav' ? '1411 kbps' : 'Lossless',
          bitrateKbps: approxKbps,
          codecLabel: codecShortLabel(undefined, undefined, audioContainer),
          estimatedBytes: estimateBytesFromBitrate(duration, approxKbps),
          mode: 'convert',
          isRecommended: true,
          note: 'Diekstrak langsung dari trek audio sumber terbaik.',
        },
        {
          id: `audio-${audioContainer}-hq48`,
          kind: 'audio',
          container: audioContainer,
          label: audioContainer === 'wav' ? 'PCM Studio (48 kHz)' : 'FLAC Studio (48 kHz)',
          tierName: 'Standar Editing Video',
          resolutionLabel: audioContainer === 'wav' ? '1536 kbps' : 'Lossless 48k',
          bitrateKbps: audioContainer === 'wav' ? 1536 : 920,
          codecLabel: audioContainer === 'wav' ? 'PCM 48 kHz' : 'FLAC 48 kHz',
          estimatedBytes: estimateBytesFromBitrate(duration, audioContainer === 'wav' ? 1536 : 920),
          mode: 'convert',
          note: 'Sample rate 48 kHz cocok untuk timeline video.',
        },
      ];
    }

    const bestAudioFormat = [...analysis.rawFormats]
      .filter((f) => f.hasAudio)
      .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];

    const list: DownloadOption[] = AUDIO_BITRATE_LADDER.map((tier) => {
      const matchesNative =
        bestAudioFormat &&
        bestAudioFormat.ext.toLowerCase() === audioContainer &&
        Math.abs((bestAudioFormat.abr || 0) - tier.bitrateKbps) <= 18;

      return {
        id: `audio-${audioContainer}-${tier.bitrateKbps}`,
        kind: 'audio',
        container: audioContainer,
        label: `${tier.label}`,
        tierName: tier.tierName,
        resolutionLabel: tier.label,
        bitrateKbps: tier.bitrateKbps,
        codecLabel: codecShortLabel(undefined, undefined, audioContainer),
        estimatedBytes: matchesNative
          ? bestAudioFormat.filesize || bestAudioFormat.filesizeApprox || estimateBytesFromBitrate(duration, tier.bitrateKbps)
          : estimateBytesFromBitrate(duration, tier.bitrateKbps),
        mode: matchesNative ? 'native' : 'convert',
        formatId: matchesNative ? bestAudioFormat.formatId : undefined,
        isRecommended: tier.bitrateKbps === 192,
      };
    });

    return sort === 'highest'
      ? list.sort((a, b) => (b.bitrateKbps || 0) - (a.bitrateKbps || 0))
      : list.sort((a, b) => (a.bitrateKbps || 0) - (b.bitrateKbps || 0));
  }

  // Video mode
  const videoContainer = container as VideoContainer;
  const videoFormats = analysis.rawFormats.filter((f) => f.hasVideo && (f.height || 0) > 0);
  const maxNativeHeight = Math.max(
    analysis.maxHeight || 0,
    ...videoFormats.map((f) => f.height || 0),
    0
  );

  // Pick best raw format per canonical height
  const bestByHeight = new Map<number, RawFormatInfo>();
  for (const fmt of videoFormats) {
    const h = fmt.height || 0;
    const prev = bestByHeight.get(h);
    if (!prev) {
      bestByHeight.set(h, fmt);
      continue;
    }
    const fmtScore =
      (fmt.ext.toLowerCase() === videoContainer ? 100 : 0) +
      (fmt.hasAudio ? 50 : 0) +
      (fmt.fps || 0) * 0.5 +
      (fmt.tbr || 0) * 0.01;
    const prevScore =
      (prev.ext.toLowerCase() === videoContainer ? 100 : 0) +
      (prev.hasAudio ? 50 : 0) +
      (prev.fps || 0) * 0.5 +
      (prev.tbr || 0) * 0.01;
    if (fmtScore > prevScore) bestByHeight.set(h, fmt);
  }

  const heights = new Set<number>(VIDEO_QUALITY_LADDER.map((t) => t.height));
  for (const h of bestByHeight.keys()) {
    if (h >= 144) heights.add(h);
  }

  const bestAudioSize = [...analysis.rawFormats]
    .filter((f) => f.hasAudio && !f.hasVideo)
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0]?.filesize || 0;

  const options: DownloadOption[] = [];

  for (const height of heights) {
    const ladderTier = VIDEO_QUALITY_LADDER.find((t) => t.height === height);
    const native = bestByHeight.get(height);

    let mode: DownloadOption['mode'];
    if (native) {
      mode = native.ext.toLowerCase() === videoContainer && native.hasAudio ? 'native' : 'convert';
    } else if (maxNativeHeight > 0 && height > maxNativeHeight) {
      mode = 'upscale';
    } else {
      mode = 'convert';
    }

    const nativeSize = native ? native.filesize || native.filesizeApprox || 0 : 0;
    const estimatedBytes =
      nativeSize > 0
        ? nativeSize + (native?.hasAudio ? 0 : bestAudioSize)
        : estimateBytesFromBitrate(duration, ladderTier?.approxKbps || height * 3);

    const isRecommended =
      (maxNativeHeight >= 1080 && height === 1080) ||
      (maxNativeHeight < 1080 && maxNativeHeight > 0 && height === maxNativeHeight);

    const note =
      mode === 'upscale'
        ? `Sumber asli maks. ${maxNativeHeight}p — diskalakan via FFmpeg`
        : mode === 'native'
          ? 'Trek asli langsung dari sumber'
          : native && !native.hasAudio
            ? 'Video + audio terbaik digabung otomatis'
            : `Dikonversi ke .${videoContainer.toUpperCase()} via FFmpeg`;

    options.push({
      id: `video-${videoContainer}-${height}`,
      kind: 'video',
      container: videoContainer,
      label: labelForHeight(height),
      tierName: ladderTier?.tierName || getTierNameForHeight(height),
      resolutionLabel: native?.width && native?.height ? `${native.width}×${native.height}` : labelForHeight(height),
      height,
      fps: native?.fps || undefined,
      codecLabel: codecShortLabel(native?.vcodec, native?.acodec, videoContainer),
      estimatedBytes,
      mode,
      formatId: native?.formatId,
      isRecommended,
      note,
    });
  }

  return sort === 'highest'
    ? options.sort((a, b) => (b.height || 0) - (a.height || 0))
    : options.sort((a, b) => (a.height || 0) - (b.height || 0));
}

export function isValidContainer(kind: MediaKind, container: string): container is MediaContainer {
  const c = container.toLowerCase();
  if (kind === 'video') {
    return VIDEO_CONTAINERS.some((item) => item.id === c);
  }
  return AUDIO_CONTAINERS.some((item) => item.id === c);
}
