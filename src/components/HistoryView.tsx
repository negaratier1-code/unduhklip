import { useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import type { HistoryItem, MediaKind } from '../types';
import { formatBytes, formatRelativeTime } from '../utils/formatters';

interface HistoryViewProps {
  items: HistoryItem[];
  onReanalyze: (url: string) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onGoToDownload: () => void;
}

export function HistoryView({
  items,
  onReanalyze,
  onDeleteItem,
  onClearAll,
  onGoToDownload,
}: HistoryViewProps) {
  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | MediaKind>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filterKind !== 'all' && item.kind !== filterKind) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.platformName.toLowerCase().includes(q) ||
        item.container.toLowerCase().includes(q) ||
        item.qualityLabel.toLowerCase().includes(q)
      );
    });
  }, [items, query, filterKind]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#111827]">
            Riwayat Unduhan
          </h1>
          <p className="mt-1.5 text-sm text-[#5B6472]">
            Tersimpan secara lokal di browser ini ({items.length} catatan).
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex min-h-[38px] items-center gap-1.5 self-start rounded-lg border border-[#D5DBE3] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:border-[#DC2626] hover:text-[#DC2626] sm:self-auto"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Hapus Semua</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#E4E7EC] bg-white px-6 py-16 text-center">
          <h2 className="text-lg font-semibold text-[#111827]">
            Belum ada riwayat unduhan
          </h2>
          <p className="mt-2 max-w-md text-sm text-[#5B6472]">
            Setiap file video atau audio yang selesai Anda proses akan tercatat di sini agar mudah dianalisis atau diunduh ulang kapan saja.
          </p>
          <button
            type="button"
            onClick={onGoToDownload}
            className="mt-6 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF]"
          >
            Mulai Unduh Media
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="flex flex-col gap-3 border-b border-[#E4E7EC] bg-[#FAFBFD] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari judul, format, atau platform..."
                aria-label="Cari riwayat unduhan"
                className="w-full rounded-lg border border-[#D5DBE3] bg-white py-2 pr-3 pl-9 text-sm text-[#111827] placeholder:text-[#667085] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </div>

            <div
              role="group"
              aria-label="Filter jenis media"
              className="inline-flex items-center rounded-lg bg-[#E9EDF2] p-1 self-start sm:self-auto"
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'video', label: 'Video' },
                  { id: 'audio', label: 'Audio' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={filterKind === tab.id}
                  onClick={() => setFilterKind(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    filterKind === tab.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#5B6472] hover:text-[#111827]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#5B6472]">
              Tidak ada catatan yang cocok dengan pencarian Anda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#5B6472]">
                    <th className="py-3 pr-4 pl-6">Judul &amp; Platform</th>
                    <th className="px-4 py-3">Format</th>
                    <th className="px-4 py-3 text-right">Ukuran</th>
                    <th className="px-4 py-3">Waktu</th>
                    <th className="py-3 pr-6 pl-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F5]">
                  {filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FAFBFD]">
                      <td className="max-w-[340px] py-3.5 pr-4 pl-6">
                        <p className="truncate text-sm font-medium text-[#111827]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#5B6472]">
                          {item.platformName}
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{item.filename}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#344054]">
                        <span className="font-mono font-semibold uppercase">
                          .{item.container}
                        </span>
                        <span aria-hidden="true" className="mx-1.5 text-[#CBD5E1]">·</span>
                        <span className="font-mono tabular-nums">{item.qualityLabel}</span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-[#344054] tabular-nums">
                        {formatBytes(item.sizeBytes)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#5B6472] whitespace-nowrap">
                        {formatRelativeTime(item.completedAt)}
                      </td>
                      <td className="py-3.5 pr-6 pl-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onReanalyze(item.url)}
                            aria-label={`Analisis ulang ${item.title}`}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#D5DBE3] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                          >
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Ulang</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            aria-label={`Hapus riwayat ${item.title}`}
                            className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg text-[#5B6472] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
