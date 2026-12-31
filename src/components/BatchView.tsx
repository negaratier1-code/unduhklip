import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  CheckCircle2,
  Film,
  ListPlus,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  AnalyzeErrorResponse,
  DownloadJob,
  HistoryItem,
  MediaAnalysis,
  MediaContainer,
  MediaKind,
} from '../types';
import {
  AUDIO_CONTAINERS,
  VIDEO_CONTAINERS,
} from '../utils/mediaFormats';
import {
  computeBatchSummary,
  createBatchQueueItem,
  formatBatchPresetLabel,
  getDefaultPresetForBatch,
  getPresetsForBatch,
  MAX_BATCH_ITEMS,
  moveBatchItem,
  parseBatchUrls,
  pickBatchDownloadOption,
  type BatchQualityPreset,
  type BatchQueueItem,
} from '../utils/batch';
import { formatBytes, formatDuration } from '../utils/formatters';
import { LOCAL_SAMPLE_URL } from '../utils/urlSecurity';
import { apiUrl, readApiJson } from '../utils/http';

interface BatchViewProps {
  cookiesText: string;
  onRecordHistory: (entry: HistoryItem) => void;
  onOpenCookiesSettings: () => void;
}

const SAMPLE_BATCH_TEXT = [
  LOCAL_SAMPLE_URL,
  'https://archive.org/details/BigBuckBunny_328',
].join('\n');

const STATUS_LABEL: Record<BatchQueueItem['status'], string> = {
  pending: 'Menunggu',
  analyzing: 'Menganalisis',
  ready: 'Siap diunduh',
  downloading: 'Mengunduh',
  converting: 'Mengonversi',
  done: 'Selesai',
  error: 'Gagal',
  cancelled: 'Dibatalkan',
};

function makeLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function BatchView({
  cookiesText,
  onRecordHistory,
  onOpenCookiesSettings,
}: BatchViewProps) {
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<BatchQueueItem[]>([]);
  const [kind, setKind] = useState<MediaKind>('video');
  const [videoContainer, setVideoContainer] = useState<MediaContainer>('mp4');
  const [audioContainer, setAudioContainer] = useState<MediaContainer>('mp3');
  const [videoPreset, setVideoPreset] = useState<BatchQualityPreset>('highest_native');
  const [audioPreset, setAudioPreset] = useState<BatchQualityPreset>('192');
  const [isRunning, setIsRunning] = useState(false);
  const [runMode, setRunMode] = useState<'idle' | 'analyze' | 'full'>('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showInvalidDetails, setShowInvalidDetails] = useState(false);

  const itemsRef = useRef<BatchQueueItem[]>(items);
  itemsRef.current = items;

  const stopRequestedRef = useRef(false);
  const runningRef = useRef(false);
  const activeJobIdRef = useRef<string | null>(null);
  const recordedIdsRef = useRef<Set<string>>(new Set());
  const cookiesRef = useRef(cookiesText);
  cookiesRef.current = cookiesText;

  const activeContainer = kind === 'video' ? videoContainer : audioContainer;
  const activePreset = kind === 'video' ? videoPreset : audioPreset;
  const containers = kind === 'video' ? VIDEO_CONTAINERS : AUDIO_CONTAINERS;
  const presets = getPresetsForBatch(kind, activeContainer);

  const liveParse = useMemo(
    () =>
      parseBatchUrls(
        rawText,
        items.map((i) => i.url),
        Math.max(0, MAX_BATCH_ITEMS - items.length)
      ),
    [rawText, items]
  );

  const summary = useMemo(() => computeBatchSummary(items), [items]);
  const presetLabel = formatBatchPresetLabel(kind, activeContainer, activePreset);

  const updateItem = useCallback(
    (id: string, patch: Partial<BatchQueueItem> | ((prev: BatchQueueItem) => BatchQueueItem)) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          return typeof patch === 'function' ? patch(item) : { ...item, ...patch };
        })
      );
    },
    []
  );

  const handleContainerChange = (nextContainer: MediaContainer) => {
    if (kind === 'video') {
      setVideoContainer(nextContainer);
      setVideoPreset(getDefaultPresetForBatch('video', nextContainer));
    } else {
      setAudioContainer(nextContainer);
      const needsReset =
        (nextContainer === 'flac' || nextContainer === 'wav') !==
        (audioContainer === 'flac' || audioContainer === 'wav');
      if (needsReset) {
        setAudioPreset(getDefaultPresetForBatch('audio', nextContainer));
      }
    }
  };

  const handlePresetChange = (value: BatchQualityPreset) => {
    if (kind === 'video') setVideoPreset(value);
    else setAudioPreset(value);
  };

  const handleAddToQueue = useCallback(() => {
    setFeedback(null);
    const parsed = parseBatchUrls(
      rawText,
      itemsRef.current.map((i) => i.url),
      Math.max(0, MAX_BATCH_ITEMS - itemsRef.current.length)
    );

    if (parsed.validUrls.length === 0) {
      if (itemsRef.current.length >= MAX_BATCH_ITEMS) {
        setFeedback(`Antrean batch sudah mencapai batas maksimal ${MAX_BATCH_ITEMS} tautan.`);
      } else if (parsed.invalidEntries.length > 0) {
        setFeedback('Tidak ada tautan valid yang dapat ditambahkan. Periksa kembali format tautan Anda.');
        setShowInvalidDetails(true);
      } else if (parsed.duplicateCount > 0) {
        setFeedback('Seluruh tautan yang dimasukkan sudah ada di dalam antrean.');
      } else {
        setFeedback('Tempel minimal satu tautan video atau audio terlebih dahulu.');
      }
      return;
    }

    const newItems = parsed.validUrls.map((url) => createBatchQueueItem(url, makeLocalId()));
    setItems((prev) => [...prev, ...newItems]);
    setRawText('');
    setShowInvalidDetails(false);

    const parts: string[] = [`${newItems.length} tautan ditambahkan ke antrean`];
    if (parsed.duplicateCount > 0) parts.push(`${parsed.duplicateCount} duplikat dilewati`);
    if (parsed.invalidEntries.length > 0) parts.push(`${parsed.invalidEntries.length} tidak valid dilewati`);
    if (parsed.truncatedCount > 0) parts.push(`${parsed.truncatedCount} melewati batas ${MAX_BATCH_ITEMS}`);
    setFeedback(parts.join(' · ') + '.');
  }, [rawText]);

  const pollJobUntilFinished = useCallback(
    async (itemId: string, jobId: string): Promise<DownloadJob | null> => {
      activeJobIdRef.current = jobId;
      while (true) {
        if (stopRequestedRef.current) {
          try {
            await fetch(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}`), { method: 'DELETE' });
          } catch {
            // ignore cancel errors
          }
          activeJobIdRef.current = null;
          updateItem(itemId, {
            status: 'cancelled',
            error: 'Dihentikan oleh pengguna.',
            speed: undefined,
            eta: undefined,
          });
          return null;
        }

        await sleep(650);

        try {
          const res = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}`));
          if (!res.ok) {
            activeJobIdRef.current = null;
            updateItem(itemId, {
              status: 'error',
              error: 'Tugas unduhan tidak ditemukan atau kedaluwarsa.',
              speed: undefined,
              eta: undefined,
            });
            return null;
          }
          const { data, error } = await readApiJson<{ job: DownloadJob }>(res);
          if (error || !data?.job) {
            activeJobIdRef.current = null;
            updateItem(itemId, {
              status: 'error',
              error: error || 'Respons status unduhan tidak valid.',
              speed: undefined,
              eta: undefined,
            });
            return null;
          }
          const job = data.job;

          if (job.status === 'done') {
            activeJobIdRef.current = null;
            updateItem(itemId, {
              status: 'done',
              progress: 100,
              filename: job.filename,
              sizeBytes: job.totalBytes ?? null,
              speed: undefined,
              eta: undefined,
              error: undefined,
            });

            if (!recordedIdsRef.current.has(job.id)) {
              recordedIdsRef.current.add(job.id);
              onRecordHistory({
                id: job.id,
                url: job.url,
                title: job.title,
                platformName: job.platformName,
                kind: job.kind,
                container: job.container,
                qualityLabel: job.qualityLabel,
                filename: job.filename || `unduhklip.${job.container}`,
                sizeBytes: job.totalBytes ?? null,
                completedAt: new Date().toISOString(),
                isLocalSample: job.isLocalSample,
              });
            }
            return job;
          }

          if (job.status === 'error' || job.status === 'cancelled') {
            activeJobIdRef.current = null;
            updateItem(itemId, {
              status: job.status,
              error: job.error || 'Gagal memproses unduhan.',
              speed: undefined,
              eta: undefined,
            });
            return job;
          }

          updateItem(itemId, {
            status: job.status === 'converting' ? 'converting' : 'downloading',
            progress: job.progress,
            speed: job.speed,
            eta: job.eta,
          });
        } catch {
          activeJobIdRef.current = null;
          updateItem(itemId, {
            status: 'error',
            error: 'Koneksi ke server terputus saat memantau progres.',
            speed: undefined,
            eta: undefined,
          });
          return null;
        }
      }
    },
    [onRecordHistory, updateItem]
  );

  const analyzeSingleItem = useCallback(
    async (
      item: BatchQueueItem,
      targetKind: MediaKind,
      targetContainer: MediaContainer,
      targetPreset: BatchQualityPreset
    ): Promise<MediaAnalysis | null> => {
      updateItem(item.id, {
        status: 'analyzing',
        progress: 5,
        error: undefined,
        needsCookies: false,
      });

      try {
        const res = await fetch(apiUrl('/api/analyze'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: item.url,
            cookies: cookiesRef.current.trim() || undefined,
          }),
        });
        const { data, error } = await readApiJson<MediaAnalysis | AnalyzeErrorResponse>(res);
        if (error || !data) {
          updateItem(item.id, {
            status: 'error',
            progress: 0,
            error: error || 'Gagal membaca hasil analisis.',
          });
          return null;
        }
        if (!res.ok) {
          const err = data as AnalyzeErrorResponse;
          updateItem(item.id, {
            status: 'error',
            progress: 0,
            error: err.error || 'Gagal menganalisis tautan.',
            needsCookies: Boolean(err.needsCookies),
          });
          return null;
        }

        const analysis = data as MediaAnalysis;
        const selectedOption = pickBatchDownloadOption(
          analysis,
          targetKind,
          targetContainer,
          targetPreset
        );
        updateItem(item.id, {
          status: 'ready',
          progress: 20,
          title: analysis.title,
          uploader: analysis.uploader,
          duration: analysis.duration,
          platformName: analysis.platform.name,
          analysis,
          selectedOption,
          error: undefined,
          needsCookies: false,
        });
        return analysis;
      } catch {
        updateItem(item.id, {
          status: 'error',
          progress: 0,
          error: 'Gagal menghubungi server saat menganalisis tautan.',
        });
        return null;
      }
    },
    [updateItem]
  );

  const startDownloadForItem = useCallback(
    async (
      item: BatchQueueItem,
      analysis: MediaAnalysis,
      targetKind: MediaKind,
      targetContainer: MediaContainer,
      targetPreset: BatchQualityPreset
    ): Promise<void> => {
      const option = pickBatchDownloadOption(
        analysis,
        targetKind,
        targetContainer,
        targetPreset
      );

      updateItem(item.id, {
        status: 'downloading',
        progress: 1,
        selectedOption: option,
        error: undefined,
      });

      try {
        const res = await fetch(apiUrl('/api/download'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: analysis.url,
            title: analysis.title,
            platformName: analysis.platform.name,
            kind: option.kind,
            container: option.container,
            height: option.height,
            bitrateKbps: option.bitrateKbps,
            formatId: option.formatId,
            qualityLabel: option.label,
            mode: option.mode,
            durationSeconds: analysis.duration || undefined,
            cookies: cookiesRef.current.trim() || undefined,
          }),
        });
        const { data, error } = await readApiJson<{ job?: DownloadJob; error?: string }>(res);
        if (error || !data) {
          updateItem(item.id, {
            status: 'error',
            error: error || 'Gagal memulai unduhan.',
          });
          return;
        }
        if (!res.ok || !data.job) {
          updateItem(item.id, {
            status: 'error',
            error: data.error || 'Gagal memulai unduhan.',
          });
          return;
        }
        const job = data.job;
        updateItem(item.id, { jobId: job.id });
        await pollJobUntilFinished(item.id, job.id);
      } catch {
        updateItem(item.id, {
          status: 'error',
          error: 'Tidak dapat menghubungi server untuk memulai unduhan.',
        });
      }
    },
    [pollJobUntilFinished, updateItem]
  );

  const runSequential = useCallback(
    async (mode: 'analyze' | 'full', targetIds?: string[]) => {
      if (runningRef.current) return;

      // Also absorb any URLs currently sitting inside textarea if user clicks Start directly
      if (rawText.trim()) {
        const parsed = parseBatchUrls(
          rawText,
          itemsRef.current.map((i) => i.url),
          Math.max(0, MAX_BATCH_ITEMS - itemsRef.current.length)
        );
        if (parsed.validUrls.length > 0) {
          const added = parsed.validUrls.map((u) => createBatchQueueItem(u, makeLocalId()));
          itemsRef.current = [...itemsRef.current, ...added];
          setItems(itemsRef.current);
          setRawText('');
        }
      }

      const snapshot = itemsRef.current;
      const eligible = snapshot.filter((item) => {
        if (targetIds && !targetIds.includes(item.id)) return false;
        if (mode === 'analyze') {
          return item.status === 'pending' || item.status === 'error' || item.status === 'cancelled';
        }
        return (
          item.status === 'pending' ||
          item.status === 'ready' ||
          item.status === 'error' ||
          item.status === 'cancelled'
        );
      });

      if (eligible.length === 0) {
        setFeedback(
          mode === 'analyze'
            ? 'Tidak ada tautan yang menunggu analisis.'
            : 'Tidak ada tautan yang siap diproses. Tambahkan tautan terlebih dahulu.'
        );
        return;
      }

      runningRef.current = true;
      stopRequestedRef.current = false;
      setIsRunning(true);
      setRunMode(mode);
      setFeedback(null);

      const chosenKind = kind;
      const chosenContainer = activeContainer;
      const chosenPreset = activePreset;

      try {
        for (const entry of eligible) {
          if (stopRequestedRef.current) break;

          const latest = itemsRef.current.find((i) => i.id === entry.id);
          if (!latest) continue;

          let analysis = latest.analysis ?? null;
          if (!analysis || latest.status === 'error' || latest.status === 'cancelled') {
            analysis = await analyzeSingleItem(latest, chosenKind, chosenContainer, chosenPreset);
          }

          if (stopRequestedRef.current) break;
          if (mode === 'full' && analysis) {
            await startDownloadForItem(latest, analysis, chosenKind, chosenContainer, chosenPreset);
          }
        }
      } finally {
        runningRef.current = false;
        activeJobIdRef.current = null;
        setIsRunning(false);
        setRunMode('idle');
      }
    },
    [activeContainer, activePreset, analyzeSingleItem, kind, rawText, startDownloadForItem]
  );

  const handleStop = useCallback(async () => {
    stopRequestedRef.current = true;
    const jobId = activeJobIdRef.current;
    if (jobId) {
      try {
        await fetch(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}`), { method: 'DELETE' });
      } catch {
        // ignore
      }
    }
    setFeedback('Menghentikan antrean batch...');
  }, []);

  const handleRetryFailed = useCallback(() => {
    const failedIds = itemsRef.current
      .filter((i) => i.status === 'error' || i.status === 'cancelled')
      .map((i) => i.id);
    if (failedIds.length > 0) {
      void runSequential('full', failedIds);
    }
  }, [runSequential]);

  const handleRetrySingle = useCallback(
    (id: string) => {
      if (isRunning) return;
      void runSequential('full', [id]);
    },
    [isRunning, runSequential]
  );

  const handleRemoveItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleMove = useCallback((id: string, dir: 'up' | 'down') => {
    setItems((prev) => moveBatchItem(prev, id, dir));
  }, []);

  const handleDownloadAllCompleted = useCallback(async () => {
    const completed = itemsRef.current.filter((i) => i.status === 'done' && i.jobId);
    for (const item of completed) {
      const a = document.createElement('a');
      a.href = apiUrl(`/api/jobs/${encodeURIComponent(item.jobId!)}/file`);
      a.download = item.filename || `unduhklip.${activeContainer}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      await sleep(350);
    }
  }, [activeContainer]);

  useEffect(() => {
    return () => {
      stopRequestedRef.current = true;
    };
  }, []);

  const hasProcessable =
    rawText.trim().length > 0 ||
    items.some(
      (i) =>
        i.status === 'pending' ||
        i.status === 'ready' ||
        i.status === 'error' ||
        i.status === 'cancelled'
    );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#111827] text-balance">
          Antrean Batch Download
        </h1>
        <p className="mt-2 max-w-2xl text-base text-[#5B6472]">
          Masukkan banyak tautan sekaligus (maks. {MAX_BATCH_ITEMS} tautan) untuk dianalisis dan diunduh secara berurutan dengan satu pengaturan format &amp; kualitas.
        </p>
      </div>

      {/* Input & Global Preset Card */}
      <section
        aria-label="Formulir antrean batch"
        className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
      >
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="batch-urls-input" className="text-sm font-semibold text-[#111827]">
              Daftar tautan (satu tautan per baris atau dipisah koma)
            </label>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => {
                  setRawText(SAMPLE_BATCH_TEXT);
                  setFeedback(null);
                }}
                className="font-medium text-[#1D4ED8] underline decoration-[#BFDBFE] underline-offset-4 hover:decoration-[#1D4ED8]"
              >
                Muat 2 contoh uji
              </button>
              {rawText && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRawText('');
                      setShowInvalidDetails(false);
                    }}
                    className="font-medium text-[#5B6472] hover:text-[#111827]"
                  >
                    Kosongkan
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            id="batch-urls-input"
            rows={4}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (feedback) setFeedback(null);
            }}
            placeholder={'https://archive.org/details/BigBuckBunny_328\nhttps://www.tiktok.com/@akun/video/...\nhttps://www.instagram.com/reel/...'}
            spellCheck={false}
            className="w-full rounded-lg border border-[#D5DBE3] bg-[#FAFBFD] px-3.5 py-3 font-mono text-xs leading-relaxed text-[#111827] placeholder:text-[#667085] focus:border-[#1D4ED8] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#1D4ED8]/10"
          />

          {rawText.trim() && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-[#15803D] tabular-nums">
                  {liveParse.validUrls.length} valid
                </span>
                {liveParse.duplicateCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{liveParse.duplicateCount} duplikat dilewati</span>
                  </>
                )}
                {liveParse.invalidEntries.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setShowInvalidDetails((v) => !v)}
                      className="font-medium text-[#DC2626] underline underline-offset-2 tabular-nums"
                    >
                      {liveParse.invalidEntries.length} tidak valid
                    </button>
                  </>
                )}
                {liveParse.truncatedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#B45309] tabular-nums">
                      {liveParse.truncatedCount} melebihi batas
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={handleAddToQueue}
                className="inline-flex items-center gap-1.5 font-semibold text-[#1D4ED8] hover:text-[#1E40AF]"
              >
                <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Tambah ke Antrean</span>
              </button>
            </div>
          )}

          {showInvalidDetails && liveParse.invalidEntries.length > 0 && (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
              <p className="font-semibold">Tautan tidak valid yang akan dilewati:</p>
              <ul className="mt-1.5 space-y-1">
                {liveParse.invalidEntries.slice(0, 5).map((entry, idx) => (
                  <li key={`${entry.raw}-${idx}`} className="truncate font-mono">
                    {entry.raw} — <span className="font-sans">{entry.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Preset Toolbar & Action Bar */}
        <div className="flex flex-col gap-4 border-t border-[#E4E7EC] bg-[#FAFBFD] px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Video / Audio */}
            <div
              role="tablist"
              aria-label="Jenis media batch"
              className="inline-flex items-center rounded-lg bg-[#E9EDF2] p-1"
            >
              <button
                type="button"
                role="tab"
                disabled={isRunning}
                aria-selected={kind === 'video'}
                onClick={() => setKind('video')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                  kind === 'video'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#5B6472] hover:text-[#111827]'
                }`}
              >
                <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Video</span>
              </button>
              <button
                type="button"
                role="tab"
                disabled={isRunning}
                aria-selected={kind === 'audio'}
                onClick={() => setKind('audio')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-60 ${
                  kind === 'audio'
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#5B6472] hover:text-[#111827]'
                }`}
              >
                <Music className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Audio</span>
              </button>
            </div>

            {/* Container Select */}
            <label className="sr-only" htmlFor="batch-container-select">
              Format file batch
            </label>
            <select
              id="batch-container-select"
              disabled={isRunning}
              value={activeContainer}
              onChange={(e) => handleContainerChange(e.target.value as MediaContainer)}
              className="rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 font-mono text-xs font-medium text-[#111827] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
            >
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  .{c.id} ({c.label})
                </option>
              ))}
            </select>

            {/* Quality Preset Select */}
            <label className="sr-only" htmlFor="batch-quality-select">
              Kualitas target batch
            </label>
            <select
              id="batch-quality-select"
              disabled={isRunning}
              value={activePreset}
              onChange={(e) => handlePresetChange(e.target.value as BatchQualityPreset)}
              className="rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
            >
              {presets.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DC2626] bg-white px-4 py-2 text-xs font-semibold text-[#DC2626] whitespace-nowrap shrink-0 transition-colors hover:bg-[#FEF2F2]"
              >
                <Square className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                <span>Hentikan Antrean</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!hasProcessable}
                  onClick={() => void runSequential('analyze')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D5DBE3] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] whitespace-nowrap shrink-0 transition-colors hover:border-[#98A2B3] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>Analisis Saja</span>
                </button>
                <button
                  type="button"
                  disabled={!hasProcessable}
                  onClick={() => void runSequential('full')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                  <span>Mulai Analisis &amp; Unduh</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {feedback && (
        <p role="status" className="text-sm text-[#344054]">
          {feedback}
        </p>
      )}

      {/* Batch Queue Table */}
      <section
        aria-label="Daftar antrean batch"
        className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
      >
        <div className="flex flex-col gap-3 border-b border-[#E4E7EC] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <h2 className="font-semibold text-[#111827]">
                Antrean Berurutan
              </h2>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span className="font-mono text-xs text-[#5B6472] tabular-nums">
                {summary.done}/{summary.total} selesai
              </span>
              {summary.error > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="font-mono text-xs font-medium text-[#DC2626] tabular-nums">
                    {summary.error} gagal
                  </span>
                </>
              )}
              {isRunning && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>{runMode === 'analyze' ? 'Menganalisis berurutan' : 'Memproses berurutan'}</span>
                  </span>
                </>
              )}
            </div>
            {summary.total > 0 && (
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={summary.overallProgress}
                aria-label="Progres total batch"
                className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-[#EEF1F5]"
              >
                <div
                  className="h-full origin-left bg-[#1D4ED8] transition-transform duration-200 ease-out"
                  style={{ transform: `scaleX(${Math.max(summary.overallProgress / 100, isRunning ? 0.04 : 0)})` }}
                />
              </div>
            )}
          </div>

          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {summary.done > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAllCompleted()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF]"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Simpan Semua ({summary.done})</span>
                </button>
              )}
              {!isRunning && summary.error + summary.cancelled > 0 && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Ulang yang Gagal</span>
                </button>
              )}
              {!isRunning && summary.done > 0 && (
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((i) => i.status !== 'done'))}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 hover:text-[#111827]"
                >
                  Hapus Selesai
                </button>
              )}
              {!isRunning && (
                <button
                  type="button"
                  onClick={() => setItems([])}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 hover:border-[#DC2626] hover:text-[#DC2626]"
                >
                  Kosongkan
                </button>
              )}
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#111827]">
              Belum ada tautan di antrean batch
            </p>
            <p className="mt-1.5 text-xs text-[#5B6472]">
              Tempel daftar tautan di atas lalu klik <strong className="font-medium text-[#111827]">Tambah ke Antrean</strong> atau langsung <strong className="font-medium text-[#111827]">Mulai Analisis &amp; Unduh</strong>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#5B6472]">
                  <th className="w-12 py-3 pr-2 pl-6">#</th>
                  <th className="px-4 py-3">Tautan &amp; Media</th>
                  <th className="px-4 py-3">Format Target</th>
                  <th className="px-4 py-3">Status &amp; Progres</th>
                  <th className="px-4 py-3 text-right">Ukuran</th>
                  <th className="py-3 pr-6 pl-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {items.map((item, idx) => {
                  const isBusy =
                    item.status === 'analyzing' ||
                    item.status === 'downloading' ||
                    item.status === 'converting';
                  const isDone = item.status === 'done';
                  const isErr = item.status === 'error' || item.status === 'cancelled';

                  const statusColor = isDone
                    ? 'text-[#15803D]'
                    : isErr
                      ? 'text-[#DC2626]'
                      : isBusy
                        ? 'text-[#1D4ED8]'
                        : item.status === 'ready'
                          ? 'text-[#111827]'
                          : 'text-[#5B6472]';

                  return (
                    <tr key={item.id} className="align-top hover:bg-[#FAFBFD]">
                      <td className="py-3.5 pr-2 pl-6 font-mono text-xs text-[#5B6472] tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="max-w-[300px] px-4 py-3.5">
                        <p className="truncate text-sm font-medium text-[#111827]">
                          {item.title || item.url}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#5B6472]">
                          <span>{item.platformName}</span>
                          {item.duration ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">{formatDuration(item.duration)}</span>
                            </>
                          ) : null}
                          {item.title ? (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono">{item.url}</span>
                            </>
                          ) : null}
                        </p>
                        {item.error && (
                          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#DC2626]">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {item.error}
                              {item.needsCookies && (
                                <button
                                  type="button"
                                  onClick={onOpenCookiesSettings}
                                  className="ml-1.5 font-semibold underline underline-offset-2 hover:text-[#111827]"
                                >
                                  Buka Cookies
                                </button>
                              )}
                            </span>
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#344054] whitespace-nowrap">
                        {item.selectedOption
                          ? `.${item.selectedOption.container.toUpperCase()} · ${item.selectedOption.label}`
                          : presetLabel}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 text-xs">
                          {isDone && (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" aria-hidden="true" />
                          )}
                          {isBusy && (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1D4ED8]" aria-hidden="true" />
                          )}
                          <span className={`font-medium ${statusColor}`}>
                            {STATUS_LABEL[item.status]}
                          </span>
                          {(item.status === 'downloading' || item.status === 'converting') && (
                            <span className="font-mono text-[#5B6472] tabular-nums">
                              {item.progress}%
                            </span>
                          )}
                          {item.speed && item.status === 'downloading' && (
                            <span className="font-mono text-[#5B6472] tabular-nums">
                              · {item.speed}
                            </span>
                          )}
                        </div>
                        {(item.status === 'downloading' || item.status === 'converting') && (
                          <div className="mt-1.5 h-1 w-32 overflow-hidden rounded-full bg-[#EEF1F5]">
                            <div
                              className="h-full origin-left bg-[#1D4ED8] transition-transform duration-200"
                              style={{ transform: `scaleX(${Math.max(0.05, item.progress / 100)})` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-[#344054] tabular-nums whitespace-nowrap">
                        {item.sizeBytes
                          ? formatBytes(item.sizeBytes)
                          : item.selectedOption?.estimatedBytes
                            ? formatBytes(item.selectedOption.estimatedBytes)
                            : '—'}
                      </td>
                      <td className="py-3.5 pr-6 pl-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {isDone && item.jobId && (
                            <a
                              href={apiUrl(`/api/jobs/${encodeURIComponent(item.jobId)}/file`)}
                              download={item.filename || `unduhklip.${activeContainer}`}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#1D4ED8] px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF]"
                            >
                              <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Simpan</span>
                            </a>
                          )}

                          {!isRunning && isErr && (
                            <button
                              type="button"
                              onClick={() => handleRetrySingle(item.id)}
                              aria-label={`Ulang item ${idx + 1}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}

                          {!isRunning && !isBusy && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMove(item.id, 'up')}
                                aria-label={`Naikkan urutan item ${idx + 1}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#F2F4F7] hover:text-[#111827] disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === items.length - 1}
                                onClick={() => handleMove(item.id, 'down')}
                                aria-label={`Turunkan urutan item ${idx + 1}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#F2F4F7] hover:text-[#111827] disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                aria-label={`Hapus item ${idx + 1}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
