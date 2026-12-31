import { useEffect, useMemo, useState } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Download, Film, Music } from 'lucide-react';
import type {
  DownloadOption,
  MediaAnalysis,
  MediaContainer,
  MediaKind,
  SortDirection,
} from '../types';
import {
  AUDIO_CONTAINERS,
  buildDownloadOptions,
  VIDEO_CONTAINERS,
} from '../utils/mediaFormats';
import { formatBytes, formatDuration } from '../utils/formatters';
import { isSafeHttpUrl } from '../utils/urlSecurity';
import { apiUrl } from '../utils/http';

interface AnalysisPanelProps {
  analysis: MediaAnalysis;
  onStartDownload: (option: DownloadOption) => void;
  activeOptionIds: Set<string>;
  defaultSort: SortDirection;
}

export function AnalysisPanel({
  analysis,
  onStartDownload,
  activeOptionIds,
  defaultSort,
}: AnalysisPanelProps) {
  const [kind, setKind] = useState<MediaKind>('video');
  const [videoContainer, setVideoContainer] = useState<MediaContainer>('mp4');
  const [audioContainer, setAudioContainer] = useState<MediaContainer>('mp3');
  const [sortDir, setSortDir] = useState<SortDirection>(defaultSort);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [thumbLoaded, setThumbLoaded] = useState(false);

  useEffect(() => {
    setSortDir(defaultSort);
  }, [defaultSort]);

  const activeContainer = kind === 'video' ? videoContainer : audioContainer;
  const containers = kind === 'video' ? VIDEO_CONTAINERS : AUDIO_CONTAINERS;

  const options = useMemo(
    () => buildDownloadOptions(analysis, kind, activeContainer, sortDir),
    [analysis, kind, activeContainer, sortDir]
  );

  const hasValidThumb = Boolean(analysis.thumbnail && isSafeHttpUrl(analysis.thumbnail) && !thumbFailed);

  const handleContainerChange = (next: MediaContainer) => {
    if (kind === 'video') setVideoContainer(next);
    else setAudioContainer(next);
  };

  return (
    <section
      aria-label="Hasil analisis media"
      className="mt-8 overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
    >
      {/* Media Summary Header */}
      <div className="flex flex-col gap-6 p-6 md:flex-row md:items-stretch border-b border-[#E4E7EC]">
        <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-[#EEF1F5] md:w-[300px]">
          {hasValidThumb ? (
            <>
              {!thumbLoaded && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 animate-pulse bg-[#EEF1F5]"
                />
              )}
              <img
                src={
                  analysis.thumbnail
                    ? analysis.thumbnail.startsWith('/api/')
                      ? apiUrl(analysis.thumbnail)
                      : analysis.thumbnail
                    : undefined
                }
                alt={`Pratinjau ${analysis.title}`}
                referrerPolicy="no-referrer"
                onLoad={() => setThumbLoaded(true)}
                onError={() => setThumbFailed(true)}
                className={`h-full w-full object-cover transition-opacity duration-200 ${
                  thumbLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F1F5F9] to-[#E2E8F0] px-4 text-center text-[#5B6472]">
              <Film className="h-7 w-7 opacity-70" aria-hidden="true" />
              <span className="text-xs font-medium">{analysis.platform.name}</span>
            </div>
          )}
          {analysis.duration > 0 && (
            <span className="absolute right-2.5 bottom-2.5 rounded bg-[#111827]/85 px-2 py-0.5 font-mono text-xs font-medium text-white tabular-nums">
              {formatDuration(analysis.duration)}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#5B6472]">
              <span className="text-[#1D4ED8]">{analysis.platform.name}</span>
              <span aria-hidden="true">·</span>
              <span>{analysis.uploader}</span>
              {analysis.maxHeight > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Asli maks. {analysis.maxHeight >= 2160 ? '4K' : `${analysis.maxHeight}p`}
                  </span>
                </>
              )}
            </div>

            <h2 className="mt-2 text-xl font-semibold leading-snug text-[#111827] text-balance">
              {analysis.title}
            </h2>

            {analysis.isLocalSample && (
              <p className="mt-2 text-sm text-[#5B6472]">
                Video uji lokal dihasilkan langsung dengan FFmpeg sehingga Anda dapat menguji seluruh format dan kualitas (144p hingga 4K/8K) secara instan.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#5B6472]">
            <span className="font-mono tabular-nums">
              {analysis.rawFormats.length} trek sumber terdeteksi
            </span>
            <span aria-hidden="true">·</span>
            <span>Mesin ekstraksi siap</span>
          </div>
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="flex flex-col gap-4 border-b border-[#E4E7EC] bg-[#FAFBFD] px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Video / Audio Switch */}
          <div
            role="tablist"
            aria-label="Jenis media"
            className="inline-flex items-center rounded-lg bg-[#E9EDF2] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'video'}
              onClick={() => setKind('video')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                kind === 'video'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#5B6472] hover:text-[#111827]'
              }`}
            >
              <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Video</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'audio'}
              onClick={() => setKind('audio')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                kind === 'audio'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#5B6472] hover:text-[#111827]'
              }`}
            >
              <Music className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Audio</span>
            </button>
          </div>

          {/* Container Selector */}
          <div
            role="group"
            aria-label="Format file"
            className="flex flex-wrap items-center gap-1"
          >
            {containers.map((c) => {
              const selected = c.id === activeContainer;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleContainerChange(c.id)}
                  className={`rounded-md border px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : 'border-[#D5DBE3] bg-white text-[#344054] hover:border-[#98A2B3] hover:text-[#111827]'
                  }`}
                >
                  .{c.id}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sort Direction Toggle */}
        <button
          type="button"
          onClick={() => setSortDir((prev) => (prev === 'highest' ? 'lowest' : 'highest'))}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:border-[#98A2B3] hover:text-[#111827] lg:self-auto"
        >
          {sortDir === 'highest' ? (
            <>
              <ArrowDownWideNarrow className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Tertinggi ke terendah</span>
            </>
          ) : (
            <>
              <ArrowUpNarrowWide className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Terendah ke tertinggi</span>
            </>
          )}
        </button>
      </div>

      {/* Format Matrix Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#5B6472]">
              <th className="py-3 pr-4 pl-6">Kualitas</th>
              <th className="px-4 py-3">Resolusi / Bitrate</th>
              <th className="px-4 py-3">Codec &amp; Proses</th>
              <th className="px-4 py-3 text-right">Perkiraan Ukuran</th>
              <th className="py-3 pr-6 pl-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EEF1F5]">
            {options.map((opt) => {
              const isQueued = activeOptionIds.has(opt.id);
              const modeLabel =
                opt.mode === 'native'
                  ? 'Asli'
                  : opt.mode === 'upscale'
                    ? 'Upscale FFmpeg'
                    : 'Konversi FFmpeg';
              const modeClass =
                opt.mode === 'native'
                  ? 'text-[#15803D]'
                  : opt.mode === 'upscale'
                    ? 'text-[#B45309]'
                    : 'text-[#5B6472]';

              return (
                <tr
                  key={opt.id}
                  className="transition-colors hover:bg-[#FAFBFD]"
                >
                  <td className="py-3.5 pr-4 pl-6">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold text-[#111827] tabular-nums">
                        {opt.label}
                      </span>
                      <span className="text-xs text-[#5B6472]">{opt.tierName}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-[#344054] tabular-nums">
                    {opt.resolutionLabel}
                    {opt.fps ? ` · ${opt.fps} fps` : ''}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-[#344054]">{opt.codecLabel}</span>
                        <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                        <span className={`font-medium ${modeClass}`}>{modeLabel}</span>
                      </div>
                      {opt.note && opt.mode === 'upscale' && (
                        <span className="text-[11px] text-[#5B6472]">{opt.note}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs text-[#344054] tabular-nums">
                    {formatBytes(opt.estimatedBytes)}
                  </td>
                  <td className="py-3.5 pr-6 pl-4 text-right">
                    <button
                      type="button"
                      disabled={isQueued}
                      onClick={() => onStartDownload(opt)}
                      aria-label={`Unduh ${opt.label} dalam format ${opt.container.toUpperCase()}`}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                        isQueued
                          ? 'cursor-not-allowed border border-[#E4E7EC] bg-[#F2F4F7] text-[#667085]'
                          : opt.isRecommended
                            ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                            : 'border border-[#D5DBE3] bg-white text-[#111827] hover:border-[#1D4ED8] hover:text-[#1D4ED8]'
                      }`}
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{isQueued ? 'Diproses...' : `Unduh .${opt.container}`}</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
