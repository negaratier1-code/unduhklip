import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Loader2,
  X,
} from 'lucide-react';
import { Header, type ActiveTab } from './components/Header';
import { AnalysisPanel } from './components/AnalysisPanel';
import { BatchView } from './components/BatchView';
import { DownloadQueue } from './components/DownloadQueue';
import { FormatsView } from './components/FormatsView';
import { HistoryView } from './components/HistoryView';
import { GuideView } from './components/GuideView';
import type {
  AnalyzeErrorResponse,
  DownloadJob,
  DownloadOption,
  HistoryItem,
  MediaAnalysis,
  SortDirection,
} from './types';
import {
  detectPlatform,
  LOCAL_SAMPLE_URL,
  validateMediaUrl,
} from './utils/urlSecurity';
import { apiUrl, readApiJson } from './utils/http';

const HISTORY_STORAGE_KEY = 'unduhklip_history_v1';

const QUICK_SAMPLES: ReadonlyArray<{ label: string; meta: string; url: string }> = [
  {
    label: 'Danau Alpine (Uji Lokal)',
    meta: 'FFmpeg · 144p–8K & Audio',
    url: LOCAL_SAMPLE_URL,
  },
  {
    label: 'Big Buck Bunny',
    meta: 'Internet Archive',
    url: 'https://archive.org/details/BigBuckBunny_328',
  },
];

function loadHistory(): HistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('download');
  const [urlInput, setUrlInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MediaAnalysis | null>(null);
  const [errorState, setErrorState] = useState<AnalyzeErrorResponse | null>(null);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [cookiesText, setCookiesText] = useState('');
  const [defaultSort, setDefaultSort] = useState<SortDirection>('highest');
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const recordedJobIdsRef = useRef<Set<string>>(new Set());
  const jobOptionMapRef = useRef<Map<string, string>>(new Map());
  const jobsRef = useRef<DownloadJob[]>(jobs);
  jobsRef.current = jobs;

  const recordHistory = useCallback((entry: HistoryItem) => {
    setHistory((hPrev) => [entry, ...hPrev.filter((x) => x.id !== entry.id)].slice(0, 100));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const detectedPlatform = useMemo(() => {
    if (!urlInput.trim()) return null;
    return detectPlatform(urlInput);
  }, [urlInput]);

  const activeOptionIds = useMemo(() => {
    const set = new Set<string>();
    if (!analysis) return set;
    const prefix = `${analysis.url}::`;
    for (const job of jobs) {
      if (job.status === 'queued' || job.status === 'downloading' || job.status === 'converting') {
        const key = jobOptionMapRef.current.get(job.id);
        if (key && key.startsWith(prefix)) {
          set.add(key.slice(prefix.length));
        }
      }
    }
    return set;
  }, [jobs, analysis]);

  const hasActiveJobs = useMemo(
    () =>
      jobs.some(
        (j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'converting'
      ),
    [jobs]
  );

  const analyzeUrl = useCallback(
    async (rawUrl: string) => {
      const check = validateMediaUrl(rawUrl);
      if (!check.valid || !check.normalizedUrl) {
        setAnalysis(null);
        setErrorState({
          error: check.reason || 'Masukkan tautan video atau audio yang valid.',
          code: check.reason?.includes('lokal') ? 'BLOCKED_URL' : 'INVALID_URL',
        });
        return;
      }

      setErrorState(null);
      setIsAnalyzing(true);
      setActiveTab('download');

      try {
        const response = await fetch(apiUrl('/api/analyze'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: check.normalizedUrl,
            cookies: cookiesText.trim() || undefined,
          }),
        });
        const { data, error } = await readApiJson<MediaAnalysis | AnalyzeErrorResponse>(response);
        if (error || !data) {
          setAnalysis(null);
          setErrorState({ error: error || 'Respons analisis tidak valid.', code: 'ENGINE_ERROR' });
          return;
        }
        if (!response.ok) {
          setAnalysis(null);
          setErrorState(data as AnalyzeErrorResponse);
          return;
        }
        setAnalysis(data as MediaAnalysis);
      } catch {
        setAnalysis(null);
        setErrorState({
          error: 'Gagal terhubung ke server UnduhKlip. Pastikan server sedang aktif dan coba lagi.',
          code: 'ENGINE_ERROR',
        });
      } finally {
        setIsAnalyzing(false);
      }
    },
    [cookiesText]
  );

  // Poll active jobs without tearing down interval or overlapping requests
  useEffect(() => {
    if (!hasActiveJobs) return;
    let cancelled = false;
    let inFlight = false;

    const timer = window.setInterval(async () => {
      if (cancelled || inFlight) return;
      const activeIds = jobsRef.current
        .filter((j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'converting')
        .map((j) => j.id);
      if (activeIds.length === 0) return;

      inFlight = true;
      try {
        const updates = await Promise.all(
          activeIds.map(async (id) => {
            try {
              const res = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(id)}`));
              if (!res.ok) return null;
              const { data } = await readApiJson<{ job: DownloadJob }>(res);
              return data?.job ?? null;
            } catch {
              return null;
            }
          })
        );
        if (cancelled) return;

        setJobs((prev) =>
          prev.map((job) => {
            const updated = updates.find((u) => u && u.id === job.id);
            if (!updated) return job;
            if (updated.status === 'done' && !recordedJobIdsRef.current.has(updated.id)) {
              recordedJobIdsRef.current.add(updated.id);
              recordHistory({
                id: updated.id,
                url: updated.url,
                title: updated.title,
                platformName: updated.platformName,
                kind: updated.kind,
                container: updated.container,
                qualityLabel: updated.qualityLabel,
                filename: updated.filename || `unduhklip.${updated.container}`,
                sizeBytes: updated.totalBytes ?? null,
                completedAt: new Date().toISOString(),
                isLocalSample: updated.isLocalSample,
              });
            }
            return updated;
          })
        );
      } finally {
        inFlight = false;
      }
    }, 650);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasActiveJobs, recordHistory]);

  const handlePasteFromClipboard = useCallback(async () => {
    setActiveTab('download');
    setClipboardNotice(null);
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          setUrlInput(text);
          setErrorState(null);
          inputRef.current?.focus();
          return;
        }
      } catch {
        // Fallback below focuses input smoothly
      }
    }
    inputRef.current?.focus();
    setClipboardNotice('Gunakan Ctrl+V atau Cmd+V untuk menempel tautan ke kolom input.');
    window.setTimeout(() => setClipboardNotice(null), 3500);
  }, []);

  const handleStartDownload = useCallback(
    async (option: DownloadOption) => {
      if (!analysis) return;
      setErrorState(null);

      try {
        const response = await fetch(apiUrl('/api/download'), {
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
            cookies: cookiesText.trim() || undefined,
          }),
        });
        const { data, error } = await readApiJson<{ job?: DownloadJob; error?: string }>(response);
        if (error || !data) {
          setErrorState({ error: error || 'Gagal memulai unduhan.' });
          return;
        }
        if (!response.ok || !data.job) {
          setErrorState({ error: data.error || 'Gagal memulai unduhan.' });
          return;
        }
        const job = data.job;
        jobOptionMapRef.current.set(job.id, `${analysis.url}::${option.id}`);
        setJobs((prev) => [job, ...prev]);
      } catch {
        setErrorState({ error: 'Tidak dapat menghubungi server untuk memulai unduhan.' });
      }
    },
    [analysis, cookiesText]
  );

  const handleCancelJob = useCallback(async (id: string) => {
    try {
      await fetch(apiUrl(`/api/jobs/${encodeURIComponent(id)}`), { method: 'DELETE' });
    } catch {
      // ignore network error during cancel
    }
    setJobs((prev) =>
      prev.map((j) =>
        j.id === id ? { ...j, status: 'cancelled', error: 'Unduhan dibatalkan.' } : j
      )
    );
  }, []);

  const handleDismissJob = useCallback((id: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== id));
    jobOptionMapRef.current.delete(id);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void analyzeUrl(urlInput);
  };

  const handleUseSample = (sampleUrl: string) => {
    setUrlInput(sampleUrl);
    void analyzeUrl(sampleUrl);
  };

  const handleReanalyze = (url: string) => {
    setUrlInput(url);
    void analyzeUrl(url);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA] text-[#111827]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPasteAction={handlePasteFromClipboard}
      />

      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        {activeTab === 'download' && (
          <div>
            {/* Hero Title */}
            <div className="mx-auto max-w-3xl text-center">
              <h1 className="text-[clamp(2rem,4vw,3.15rem)] font-bold leading-[1.12] tracking-tight text-[#111827] text-balance">
                Unduh video dan audio dari berbagai platform.
              </h1>
              <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#5B6472]">
                Simpan tautan YouTube, TikTok, Instagram, X, Vimeo, dan 1.700+ situs lainnya sebagai{' '}
                <span className="font-mono text-sm text-[#344054]">.mp4</span>,{' '}
                <span className="font-mono text-sm text-[#344054]">.webm</span>,{' '}
                <span className="font-mono text-sm text-[#344054]">.mkv</span>, atau audio{' '}
                <span className="font-mono text-sm text-[#344054]">.mp3</span>,{' '}
                <span className="font-mono text-sm text-[#344054]">.flac</span>,{' '}
                <span className="font-mono text-sm text-[#344054]">.wav</span> — dari kualitas 144p hingga 4K/8K.
              </p>
            </div>

            {/* Primary URL Form */}
            <div className="mx-auto mt-9 max-w-3xl">
              <form
                onSubmit={handleSubmit}
                noValidate
                className="flex flex-col gap-2.5 rounded-xl border border-[#D5DBE3] bg-white p-2 sm:flex-row sm:items-center focus-within:border-[#1D4ED8] focus-within:ring-4 focus-within:ring-[#1D4ED8]/10 transition-shadow"
              >
                <div className="relative flex flex-1 items-center">
                  <label htmlFor="media-url-input" className="sr-only">
                    Tautan video atau audio
                  </label>
                  <input
                    ref={inputRef}
                    id="media-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (errorState) setErrorState(null);
                    }}
                    placeholder="Tempel tautan YouTube, TikTok, Instagram, atau situs lain..."
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full bg-transparent px-3.5 py-2.5 text-[15px] text-[#111827] placeholder:text-[#667085] focus:outline-none"
                  />
                  {urlInput ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUrlInput('');
                        setErrorState(null);
                        inputRef.current?.focus();
                      }}
                      aria-label="Hapus tautan"
                      className="mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#667085] transition-colors hover:bg-[#F2F4F7] hover:text-[#111827]"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      aria-label="Tempel dari papan klip"
                      className="mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#667085] transition-colors hover:bg-[#F2F4F7] hover:text-[#111827]"
                    >
                      <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-6 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#1D4ED8]/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>Menganalisis...</span>
                    </>
                  ) : (
                    <span>Analisis</span>
                  )}
                </button>
              </form>

              {/* Inline helper / platform detection line */}
              <div className="mt-3 flex flex-col gap-2 px-1 text-xs text-[#5B6472] sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0 flex-1 truncate">
                  {clipboardNotice ? (
                    <span className="text-[#1D4ED8]">{clipboardNotice}</span>
                  ) : detectedPlatform ? (
                    <span>
                      Terdeteksi: <strong className="font-medium text-[#111827]">{detectedPlatform.name}</strong>
                      <span aria-hidden="true"> · </span>
                      <span>{detectedPlatform.hint}</span>
                    </span>
                  ) : (
                    <span>
                      Coba cepat:{' '}
                      {QUICK_SAMPLES.map((sample, idx) => (
                        <span key={sample.url}>
                          <button
                            type="button"
                            onClick={() => handleUseSample(sample.url)}
                            className="font-medium text-[#344054] underline decoration-[#CBD5E1] underline-offset-4 transition-colors hover:text-[#1D4ED8] hover:decoration-[#1D4ED8]"
                          >
                            {sample.label}
                          </button>
                          {idx < QUICK_SAMPLES.length - 1 && (
                            <span aria-hidden="true" className="mx-2 text-[#CBD5E1]">·</span>
                          )}
                        </span>
                      ))}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  aria-expanded={showAdvanced}
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1 font-medium text-[#5B6472] whitespace-nowrap shrink-0 transition-colors hover:text-[#111827]"
                >
                  <span>Pengaturan Lanjutan</span>
                  {showAdvanced ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Collapsible Advanced Settings */}
              {showAdvanced && (
                <div className="mt-4 rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-[#111827]">Urutan kualitas bawaan</p>
                      <p className="text-xs text-[#5B6472]">
                        Berlaku saat daftar hasil analisis baru dibuka.
                      </p>
                    </div>
                    <div className="inline-flex items-center rounded-lg bg-[#E9EDF2] p-1 self-start sm:self-auto">
                      <button
                        type="button"
                        aria-pressed={defaultSort === 'highest'}
                        onClick={() => setDefaultSort('highest')}
                        className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                          defaultSort === 'highest'
                            ? 'bg-white text-[#111827] shadow-xs'
                            : 'text-[#5B6472] hover:text-[#111827]'
                        }`}
                      >
                        Tertinggi dulu
                      </button>
                      <button
                        type="button"
                        aria-pressed={defaultSort === 'lowest'}
                        onClick={() => setDefaultSort('lowest')}
                        className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                          defaultSort === 'lowest'
                            ? 'bg-white text-[#111827] shadow-xs'
                            : 'text-[#5B6472] hover:text-[#111827]'
                        }`}
                      >
                        Terendah dulu
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-[#EEF1F5] pt-4">
                    <label
                      htmlFor="cookies-input"
                      className="block text-sm font-medium text-[#111827]"
                    >
                      Cookies Sesi (Opsional, format Netscape)
                    </label>
                    <p className="mt-1 text-xs text-[#5B6472]">
                      Hanya dibutuhkan jika YouTube, Instagram, atau Vimeo meminta verifikasi login di server cloud. Hanya dipakai di memori saat memproses tautan dan langsung dihapus setelah selesai.
                    </p>
                    <textarea
                      id="cookies-input"
                      rows={3}
                      value={cookiesText}
                      onChange={(e) => setCookiesText(e.target.value)}
                      placeholder="# Netscape HTTP Cookie File"
                      className="mt-2 w-full rounded-lg border border-[#D5DBE3] bg-[#FAFBFD] px-3 py-2 font-mono text-xs text-[#111827] placeholder:text-[#667085] focus:border-[#1D4ED8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                    />
                  </div>
                </div>
              )}

              {/* Validation / Extraction Error State */}
              {errorState && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3.5 text-sm text-[#991B1B]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  <div className="flex-1 space-y-1.5">
                    <p className="font-medium">{errorState.error}</p>
                    {errorState.needsCookies && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7F1D1D]">
                        <button
                          type="button"
                          onClick={() => setShowAdvanced(true)}
                          className="font-semibold underline underline-offset-4 hover:text-[#111827]"
                        >
                          Buka input Cookies (Opsional)
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => handleUseSample(LOCAL_SAMPLE_URL)}
                          className="font-semibold underline underline-offset-4 hover:text-[#111827]"
                        >
                          Coba Video Uji Lokal (FFmpeg)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Loading Skeleton */}
            {isAnalyzing && (
              <div
                aria-busy="true"
                aria-label="Memuat informasi media"
                className="mt-8 overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
              >
                <div className="flex flex-col gap-6 p-6 md:flex-row">
                  <div className="aspect-video w-full animate-pulse rounded-lg bg-[#EEF1F5] md:w-[300px] shrink-0" />
                  <div className="flex-1 space-y-3 py-1">
                    <div className="h-3.5 w-40 animate-pulse rounded bg-[#EEF1F5]" />
                    <div className="h-6 w-3/4 animate-pulse rounded bg-[#EEF1F5]" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-[#EEF1F5]" />
                  </div>
                </div>
                <div className="space-y-3 border-t border-[#E4E7EC] px-6 py-5">
                  <div className="h-9 w-full animate-pulse rounded bg-[#F2F4F7]" />
                  <div className="h-9 w-full animate-pulse rounded bg-[#F2F4F7]" />
                  <div className="h-9 w-full animate-pulse rounded bg-[#F2F4F7]" />
                </div>
              </div>
            )}

            {/* Active & Completed Download Queue positioned right below the URL bar */}
            <DownloadQueue
              jobs={jobs}
              onCancel={handleCancelJob}
              onDismiss={handleDismissJob}
            />

            {/* Analyzed Result */}
            {!isAnalyzing && analysis && (
              <AnalysisPanel
                key={analysis.id}
                analysis={analysis}
                onStartDownload={handleStartDownload}
                activeOptionIds={activeOptionIds}
                defaultSort={defaultSort}
              />
            )}

            {/* Calm Overview Footer Strip when no analysis is active */}
            {!isAnalyzing && !analysis && jobs.length === 0 && (
              <section
                aria-label="Ringkasan kemampuan"
                className="mt-16 grid gap-8 border-t border-[#E4E7EC] pt-10 md:grid-cols-3"
              >
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Dari 144p hingga 4K &amp; 8K
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6472]">
                    Pilih ukuran paling hemat untuk koneksi seluler atau kualitas tertinggi hingga 2160p dan 4320p melalui penggabungan dan konversi FFmpeg.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Video &amp; Audio Lengkap
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6472]">
                    Ekspor langsung ke MP4, WebM, atau MKV, maupun ekstrak trek audio jernih dalam MP3 (64–320 kbps), M4A, OGG, Opus, FLAC, dan WAV.
                  </p>
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">
                    1.700+ Situs Media
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6472]">
                    Mendukung YouTube, TikTok, Instagram, X, Facebook, Vimeo, Reddit, SoundCloud, Twitch, Internet Archive, serta tautan media langsung.
                  </p>
                </div>
              </section>
            )}
          </div>
        )}

        {/* Preserve BatchView state & active sequential runs across tab switches */}
        <div className={activeTab === 'batch' ? 'block' : 'hidden'}>
          <BatchView
            cookiesText={cookiesText}
            onRecordHistory={recordHistory}
            onOpenCookiesSettings={() => {
              setActiveTab('download');
              setShowAdvanced(true);
            }}
          />
        </div>

        {activeTab === 'formats' && <FormatsView />}

        {activeTab === 'history' && (
          <HistoryView
            items={history}
            onReanalyze={handleReanalyze}
            onDeleteItem={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
            onClearAll={() => setHistory([])}
            onGoToDownload={() => setActiveTab('download')}
          />
        )}

        {activeTab === 'guide' && <GuideView />}
      </main>

      <footer className="border-t border-[#E4E7EC] bg-white">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-3 px-4 py-6 text-xs text-[#5B6472] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>UnduhKlip — Unduh hanya konten publik atau media yang Anda miliki izinnya.</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('formats')}
              className="hover:text-[#111827] transition-colors"
            >
              Daftar Format
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className="hover:text-[#111827] transition-colors"
            >
              Panduan &amp; Cookies
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
