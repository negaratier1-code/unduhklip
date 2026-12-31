import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPlatform,
  isPrivateOrReservedIp,
  LOCAL_SAMPLE_URL,
  validateMediaUrl,
} from './urlSecurity';
import { buildDownloadOptions, isValidContainer } from './mediaFormats';
import { formatBytes, formatDuration, isValidFormatId, sanitizeFilename } from './formatters';
import type { MediaAnalysis } from '../types';

test('validateMediaUrl accepts valid public media URLs and local sample URI', () => {
  assert.equal(validateMediaUrl(LOCAL_SAMPLE_URL).valid, true);
  assert.equal(validateMediaUrl(LOCAL_SAMPLE_URL).isLocalSample, true);

  const yt = validateMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(yt.valid, true);
  assert.equal(yt.hostname, 'www.youtube.com');

  const noProto = validateMediaUrl('tiktok.com/@user/video/123456');
  assert.equal(noProto.valid, true);
  assert.equal(noProto.normalizedUrl?.startsWith('https://'), true);
});

test('validateMediaUrl blocks invalid schemes, credentials, and SSRF targets', () => {
  assert.equal(validateMediaUrl('').valid, false);
  assert.equal(validateMediaUrl('javascript:alert(1)').valid, false);
  assert.equal(validateMediaUrl('file:///etc/passwd').valid, false);
  assert.equal(validateMediaUrl('https://user:pass@example.com/v.mp4').valid, false);
  assert.equal(validateMediaUrl('http://localhost:3000/api/health').valid, false);
  assert.equal(validateMediaUrl('http://127.0.0.1:8080/secret').valid, false);
  assert.equal(validateMediaUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateMediaUrl('http://10.0.0.5/internal').valid, false);
  assert.equal(validateMediaUrl('http://192.168.1.1/admin').valid, false);
  assert.equal(validateMediaUrl('http://[::1]/test').valid, false);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('detectPlatform identifies major platforms accurately', () => {
  assert.equal(detectPlatform('https://youtu.be/abc').id, 'youtube');
  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1').id, 'tiktok');
  assert.equal(detectPlatform('https://www.instagram.com/reel/abc/').id, 'instagram');
  assert.equal(detectPlatform('https://x.com/user/status/123').id, 'twitter');
  assert.equal(detectPlatform('https://archive.org/details/BigBuckBunny_328').id, 'archive');
  assert.equal(detectPlatform(LOCAL_SAMPLE_URL).id, 'local_sample');
  assert.equal(detectPlatform('https://example.org/video.mp4').id, 'other');
});

test('buildDownloadOptions orders video options 144p..8K and marks native vs upscale', () => {
  const sample: MediaAnalysis = {
    id: 'test-1',
    url: 'https://archive.org/details/test',
    title: 'Sample',
    uploader: 'Creator',
    duration: 120,
    thumbnail: null,
    platform: detectPlatform('https://archive.org/details/test'),
    maxHeight: 1080,
    extractor: 'archive',
    rawFormats: [
      {
        formatId: '18',
        ext: 'mp4',
        height: 360,
        width: 640,
        vcodec: 'avc1',
        acodec: 'mp4a',
        hasVideo: true,
        hasAudio: true,
        filesize: 8_000_000,
      },
      {
        formatId: '22',
        ext: 'mp4',
        height: 1080,
        width: 1920,
        vcodec: 'avc1',
        acodec: 'mp4a',
        hasVideo: true,
        hasAudio: true,
        filesize: 45_000_000,
      },
    ],
    analyzedAt: new Date().toISOString(),
  };

  const desc = buildDownloadOptions(sample, 'video', 'mp4', 'highest');
  assert.equal(desc[0].height, 4320);
  assert.equal(desc[0].mode, 'upscale');
  assert.equal(desc[desc.length - 1].height, 144);
  const fhd = desc.find((o) => o.height === 1080);
  assert.equal(fhd?.mode, 'native');
  assert.equal(fhd?.isRecommended, true);

  const asc = buildDownloadOptions(sample, 'video', 'mp4', 'lowest');
  assert.equal(asc[0].height, 144);
  assert.equal(asc[asc.length - 1].height, 4320);

  const mp3Asc = buildDownloadOptions(sample, 'audio', 'mp3', 'lowest');
  assert.equal(mp3Asc[0].bitrateKbps, 64);
  assert.equal(mp3Asc[mp3Asc.length - 1].bitrateKbps, 320);

  const flac = buildDownloadOptions(sample, 'audio', 'flac', 'highest');
  assert.equal(flac.length, 2);
  assert.equal(flac[0].container, 'flac');
});

test('formatters and validators handle edge cases cleanly', () => {
  assert.equal(formatBytes(0), '—');
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1024 * 1024 * 12.5), '12.5 MB');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(sanitizeFilename('Hello/World: Test 4K?!', 'MP4'), 'HelloWorld-Test-4K.mp4');
  assert.equal(isValidFormatId('137+140'), true);
  assert.equal(isValidFormatId('--exec'), false);
  assert.equal(isValidFormatId('--exec=id'), false);
  assert.equal(isValidFormatId('bad;rm -rf'), false);
  assert.equal(isValidContainer('video', 'mp4'), true);
  assert.equal(isValidContainer('video', 'mp3'), false);
  assert.equal(isValidContainer('audio', 'flac'), true);
});
