import { ArrowDownToLine, CheckCircle2, X, AlertCircle } from 'lucide-react';
import type { DownloadJob } from '../types';
import { formatBytes } from '../utils/formatters';
import { apiUrl } from '../utils/http';

interface DownloadQueueProps {
  jobs: DownloadJob[];
  onCancel: (id: string) => void;
  onDismiss: (id: string) => void;
}

const STATUS_LABEL: Record<DownloadJob['status'], string> = {
  queued: 'Menunggu',
  downloading: 'Mengunduh',
  converting: 'Mengonversi',
  done: 'Selesai',
  error: 'Gagal',
  cancelled: 'Dibatalkan',
};

export function DownloadQueue({ jobs, onCancel, onDismiss }: DownloadQueueProps) {
  if (jobs.length === 0) return null;

  return (
    <section
      aria-label="Antrean unduhan"
      className="mt-8 overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#E4E7EC] px-6 py-3.5">
        <h2 className="text-sm font-semibold text-[#111827]">
          Antrean Unduhan
        </h2>
        <span className="font-mono text-xs text-[#5B6472] tabular-nums">
          {jobs.length} tugas
        </span>
      </div>

      <ul className="divide-y divide-[#EEF1F5]">
        {jobs.map((job) => {
          const isActive =
            job.status === 'queued' ||
            job.status === 'downloading' ||
            job.status === 'converting';
          const isDone = job.status === 'done';
          const isError = job.status === 'error' || job.status === 'cancelled';

          return (
            <li key={job.id} className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {isDone && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                  )}
                  {isError && (
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
                  )}
                  <p className="truncate text-sm font-medium text-[#111827]">
                    {job.title}
                  </p>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B6472]">
                  <span className="font-mono uppercase">{job.container}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{job.qualityLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      isDone
                        ? 'font-medium text-[#15803D]'
                        : isError
                          ? 'font-medium text-[#DC2626]'
                          : 'font-medium text-[#1D4ED8]'
                    }
                  >
                    {STATUS_LABEL[job.status]}
                  </span>
                  {isActive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{job.progress}%</span>
                    </>
                  )}
                  {job.speed && isActive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{job.speed}</span>
                    </>
                  )}
                  {job.eta && isActive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">ETA {job.eta}</span>
                    </>
                  )}
                  {isDone && job.totalBytes ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(job.totalBytes)}</span>
                    </>
                  ) : null}
                </div>

                {isActive && (
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={job.progress}
                    aria-label={`Progres unduhan ${job.title}`}
                    className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F5]"
                  >
                    <div
                      className="h-full origin-left bg-[#1D4ED8] transition-transform duration-200 ease-out"
                      style={{ transform: `scaleX(${Math.max(0.03, job.progress / 100)})` }}
                    />
                  </div>
                )}

                {job.error && (
                  <p className="mt-1.5 text-xs text-[#DC2626]">{job.error}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isDone && (
                  <a
                    href={apiUrl(`/api/jobs/${encodeURIComponent(job.id)}/file`)}
                    download={job.filename || `unduhklip.${job.container}`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF]"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Simpan File</span>
                  </a>
                )}

                {isActive ? (
                  <button
                    type="button"
                    onClick={() => onCancel(job.id)}
                    aria-label={`Batalkan unduhan ${job.title}`}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-[#D5DBE3] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:border-[#DC2626] hover:text-[#DC2626]"
                  >
                    Batalkan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onDismiss(job.id)}
                    aria-label={`Tutup tugas ${job.title}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#F2F4F7] hover:text-[#111827]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
