import type {
  DownloadOption,
  MediaAnalysis,
  MediaContainer,
  MediaKind,
} from '../types';
import { buildDownloadOptions } from './mediaFormats';
import { detectPlatform, validateMediaUrl } from './urlSecurity';

export const MAX_BATCH_ITEMS = 20;

export type BatchItemStatus =
  | 'pending'
  | 'analyzing'
  | 'ready'
  | 'downloading'
  | 'converting'
  | 'done'
  | 'error'
  | 'cancelled';

export interface BatchQueueItem {
  id: string;
  url: string;
  platformName: string;
  status: BatchItemStatus;
  progress: number;
  speed?: string;
  eta?: string;
  title?: string;
  uploader?: string;
  duration?: number;
  analysis?: MediaAnalysis;
  selectedOption?: DownloadOption;
  jobId?: string;
  filename?: string;
  sizeBytes?: number | null;
  error?: string;
  needsCookies?: boolean;
  addedAt: string;
}

export interface ParsedBatchResult {
  validUrls: string[];
  invalidEntries: Array<{ raw: string; reason: string }>;
  duplicateCount: number;
  truncatedCount: number;
}

export interface BatchSummary {
  total: number;
  pending: number;
  analyzing: number;
  ready: number;
  activeDownload: number;
  done: number;
  error: number;
  cancelled: number;
  overallProgress: number;
}

export type VideoBatchPreset =
  | 'highest_native'
  | '4320'
  | '2160'
  | '1440'
  | '1080'
  | '720'
  | '480'
  | '360'
  | '240'
  | '144';

export type AudioBatchPreset =
  | '320'
  | '256'
  | '192'
  | '128'
  | '96'
  | '64'
  | 'lossless_44'
  | 'lossless_48';

export type BatchQualityPreset = VideoBatchPreset | AudioBatchPreset;

export const VIDEO_BATCH_PRESETS: ReadonlyArray<{ value: VideoBatchPreset; label: string }> = [
  { value: 'highest_native', label: 'Tertinggi Asli (otomatis)' },
  { value: '4320', label: '8K (4320p)' },
  { value: '2160', label: '4K (2160p)' },
  { value: '1440', label: '2K (1440p)' },
  { value: '1080', label: '1080p Full HD' },
  { value: '720', label: '720p HD' },
  { value: '480', label: '480p Standar' },
  { value: '360', label: '360p Hemat Data' },
  { value: '240', label: '240p Rendah' },
  { value: '144', label: '144p Paling Rendah' },
];

export const AUDIO_BATCH_PRESETS: ReadonlyArray<{ value: AudioBatchPreset; label: string }> = [
  { value: '320', label: '320 kbps (Tertinggi)' },
  { value: '256', label: '256 kbps (Tinggi)' },
  { value: '192', label: '192 kbps (Seimbang)' },
  { value: '128', label: '128 kbps (Standar)' },
  { value: '96', label: '96 kbps (Hemat Ruang)' },
  { value: '64', label: '64 kbps (Paling Rendah)' },
];

export const LOSSLESS_BATCH_PRESETS: ReadonlyArray<{ value: AudioBatchPreset; label: string }> = [
  { value: 'lossless_44', label: 'Lossless 44.1 kHz' },
  { value: 'lossless_48', label: 'Studio 48 kHz' },
];

export function getPresetsForBatch(
  kind: MediaKind,
  container: MediaContainer
): ReadonlyArray<{ value: BatchQualityPreset; label: string }> {
  if (kind === 'video') return VIDEO_BATCH_PRESETS;
  if (container === 'flac' || container === 'wav') return LOSSLESS_BATCH_PRESETS;
  return AUDIO_BATCH_PRESETS;
}

export function getDefaultPresetForBatch(
  kind: MediaKind,
  container: MediaContainer
): BatchQualityPreset {
  if (kind === 'video') return 'highest_native';
  if (container === 'flac' || container === 'wav') return 'lossless_44';
  return '192';
}

export function parseBatchUrls(
  rawText: string,
  existingUrls: Iterable<string> = [],
  maxItems: number = MAX_BATCH_ITEMS
): ParsedBatchResult {
  const seen = new Set<string>();
  for (const existing of existingUrls) {
    const norm = validateMediaUrl(existing).normalizedUrl;
    if (norm) seen.add(norm);
  }

  const tokens = (rawText ?? '')
    .split(/[\r\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const validUrls: string[] = [];
  const invalidEntries: Array<{ raw: string; reason: string }> = [];
  let duplicateCount = 0;
  let truncatedCount = 0;

  for (const raw of tokens) {
    const check = validateMediaUrl(raw);
    if (!check.valid || !check.normalizedUrl) {
      invalidEntries.push({
        raw: raw.slice(0, 120),
        reason: check.reason || 'Format tautan tidak valid.',
      });
      continue;
    }

    if (seen.has(check.normalizedUrl)) {
      duplicateCount += 1;
      continue;
    }

    if (validUrls.length >= maxItems) {
      truncatedCount += 1;
      continue;
    }

    seen.add(check.normalizedUrl);
    validUrls.push(check.normalizedUrl);
  }

  return { validUrls, invalidEntries, duplicateCount, truncatedCount };
}

export function createBatchQueueItem(url: string, id: string): BatchQueueItem {
  const platform = detectPlatform(url);
  return {
    id,
    url,
    platformName: platform.name,
    status: 'pending',
    progress: 0,
    addedAt: new Date().toISOString(),
  };
}

export function pickBatchDownloadOption(
  analysis: MediaAnalysis,
  kind: MediaKind,
  container: MediaContainer,
  preset: BatchQualityPreset
): DownloadOption {
  const options = buildDownloadOptions(analysis, kind, container, 'highest');

  if (kind === 'audio') {
    if (container === 'flac' || container === 'wav') {
      if (preset === 'lossless_48' && options.length > 1) return options[1];
      return options[0];
    }
    const targetBitrate = Number(preset);
    if (Number.isFinite(targetBitrate) && targetBitrate > 0) {
      const exact = options.find((opt) => opt.bitrateKbps === targetBitrate);
      if (exact) return exact;
    }
    return options.find((opt) => opt.isRecommended) || options[0];
  }

  // Video preset resolution matching
  if (preset === 'highest_native') {
    const nativeOrBest =
      options.find((opt) => opt.mode === 'native') ||
      (analysis.maxHeight > 0
        ? options.find((opt) => opt.height === analysis.maxHeight)
        : undefined) ||
      options.find((opt) => opt.height === 1080) ||
      options[0];
    return nativeOrBest;
  }

  const targetHeight = Number(preset);
  if (Number.isFinite(targetHeight) && targetHeight > 0) {
    const exact = options.find((opt) => opt.height === targetHeight);
    if (exact) return exact;
    // Closest lower or equal height fallback
    const below = options.find((opt) => (opt.height || 0) <= targetHeight);
    if (below) return below;
  }

  return options[options.length - 1] || options[0];
}

export function formatBatchPresetLabel(
  kind: MediaKind,
  container: MediaContainer,
  preset: BatchQualityPreset
): string {
  const list = getPresetsForBatch(kind, container);
  const found = list.find((item) => item.value === preset);
  const shortLabel = found ? found.label.split(' (')[0] : preset;
  return `.${container.toUpperCase()} · ${shortLabel}`;
}

export function computeBatchSummary(items: ReadonlyArray<BatchQueueItem>): BatchSummary {
  const summary: BatchSummary = {
    total: items.length,
    pending: 0,
    analyzing: 0,
    ready: 0,
    activeDownload: 0,
    done: 0,
    error: 0,
    cancelled: 0,
    overallProgress: 0,
  };

  if (items.length === 0) return summary;

  let progressAccum = 0;
  for (const item of items) {
    if (item.status === 'pending') {
      summary.pending += 1;
    } else if (item.status === 'analyzing') {
      summary.analyzing += 1;
      progressAccum += 10;
    } else if (item.status === 'ready') {
      summary.ready += 1;
      progressAccum += 20;
    } else if (item.status === 'downloading' || item.status === 'converting') {
      summary.activeDownload += 1;
      progressAccum += 20 + Math.round(item.progress * 0.8);
    } else if (item.status === 'done') {
      summary.done += 1;
      progressAccum += 100;
    } else if (item.status === 'error') {
      summary.error += 1;
      progressAccum += 100;
    } else if (item.status === 'cancelled') {
      summary.cancelled += 1;
      progressAccum += 100;
    }
  }

  summary.overallProgress = Math.min(100, Math.round(progressAccum / items.length));
  return summary;
}

export function moveBatchItem(
  items: ReadonlyArray<BatchQueueItem>,
  id: string,
  direction: 'up' | 'down'
): BatchQueueItem[] {
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return [...items];
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}
