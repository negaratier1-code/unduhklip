import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBatchSummary,
  createBatchQueueItem,
  getDefaultPresetForBatch,
  moveBatchItem,
  parseBatchUrls,
  pickBatchDownloadOption,
} from './batch';
import { detectPlatform, LOCAL_SAMPLE_URL } from './urlSecurity';
import type { MediaAnalysis } from '../types';

test('parseBatchUrls splits mixed separators, deduplicates, blocks SSRF, and enforces max limit', () => {
  const raw = [
    LOCAL_SAMPLE_URL,
    'https://archive.org/details/BigBuckBunny_328',
    'https://archive.org/details/BigBuckBunny_328',
    'http://127.0.0.1/internal',
    'not-a-valid-url',
    'https://youtube.com/watch?v=abc, https://tiktok.com/@u/video/1',
  ].join('\n');

  const result = parseBatchUrls(raw, [], 3);
  assert.equal(result.validUrls.length, 3);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.invalidEntries.length, 2);
  assert.equal(result.truncatedCount, 1);
  assert.equal(result.validUrls[0], LOCAL_SAMPLE_URL);

  // Deduplicates against existing queue items
  const second = parseBatchUrls(LOCAL_SAMPLE_URL, result.validUrls);
  assert.equal(second.validUrls.length, 0);
  assert.equal(second.duplicateCount, 1);
});

test('pickBatchDownloadOption selects matching native, target height, upscale, and audio presets', () => {
  const analysis: MediaAnalysis = {
    id: 'b-1',
    url: 'https://archive.org/details/test',
    title: 'Batch Test',
    uploader: 'Creator',
    duration: 60,
    thumbnail: null,
    platform: detectPlatform('https://archive.org/details/test'),
    maxHeight: 720,
    extractor: 'archive',
    rawFormats: [
      { formatId: 'h720', ext: 'mp4', height: 720, width: 1280, vcodec: 'h264', acodec: 'aac', hasVideo: true, hasAudio: true },
      { formatId: 'h360', ext: 'mp4', height: 360, width: 640, vcodec: 'h264', acodec: 'aac', hasVideo: true, hasAudio: true },
    ],
    analyzedAt: new Date().toISOString(),
  };

  assert.equal(pickBatchDownloadOption(analysis, 'video', 'mp4', 'highest_native').height, 720);
  assert.equal(pickBatchDownloadOption(analysis, 'video', 'mp4', '2160').height, 2160);
  assert.equal(pickBatchDownloadOption(analysis, 'video', 'mp4', '2160').mode, 'upscale');
  assert.equal(pickBatchDownloadOption(analysis, 'video', 'mp4', '144').height, 144);
  assert.equal(pickBatchDownloadOption(analysis, 'audio', 'mp3', '320').bitrateKbps, 320);
  assert.equal(pickBatchDownloadOption(analysis, 'audio', 'mp3', '64').bitrateKbps, 64);
  assert.equal(pickBatchDownloadOption(analysis, 'audio', 'flac', 'lossless_48').bitrateKbps, 920);
  assert.equal(getDefaultPresetForBatch('video', 'mp4'), 'highest_native');
  assert.equal(getDefaultPresetForBatch('audio', 'flac'), 'lossless_44');
});

test('computeBatchSummary and moveBatchItem update counts and ordering cleanly', () => {
  const items = [
    { ...createBatchQueueItem(LOCAL_SAMPLE_URL, '1'), status: 'done' as const, progress: 100 },
    { ...createBatchQueueItem('https://archive.org/details/a', '2'), status: 'downloading' as const, progress: 50 },
    { ...createBatchQueueItem('https://archive.org/details/b', '3'), status: 'pending' as const, progress: 0 },
  ];

  const summary = computeBatchSummary(items);
  assert.equal(summary.total, 3);
  assert.equal(summary.done, 1);
  assert.equal(summary.activeDownload, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.overallProgress, 53);

  const reordered = moveBatchItem(items, '3', 'up');
  assert.deepEqual(reordered.map((x) => x.id), ['1', '3', '2']);
  assert.deepEqual(moveBatchItem(items, '1', 'up').map((x) => x.id), ['1', '2', '3']);
});
