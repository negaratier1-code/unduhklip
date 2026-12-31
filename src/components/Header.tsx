import { ClipboardPaste } from 'lucide-react';

export type ActiveTab = 'download' | 'batch' | 'formats' | 'history' | 'guide';

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onPasteAction: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: ActiveTab; label: string }> = [
  { id: 'download', label: 'Unduh' },
  { id: 'batch', label: 'Batch' },
  { id: 'formats', label: 'Format' },
  { id: 'history', label: 'Riwayat' },
  { id: 'guide', label: 'Panduan' },
];

export function Header({ activeTab, onSelectTab, onPasteAction }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white">
      <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectTab('download')}
          className="text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1D4ED8] rounded"
        >
          UnduhKlip
        </button>

        <nav
          aria-label="Navigasi utama"
          className="hidden md:flex items-center gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1D4ED8] rounded ${
                  isActive
                    ? 'text-[#111827]'
                    : 'text-[#5B6472] hover:text-[#111827]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 -bottom-[17px] left-0 h-[2px] bg-[#1D4ED8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onPasteAction}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            <ClipboardPaste className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tempel Tautan</span>
          </button>
        </div>
      </div>

      {/* Compact single-row mobile nav strip */}
      <nav
        aria-label="Navigasi seluler"
        className="flex md:hidden items-center justify-around border-t border-[#E4E7EC] px-2"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`relative min-h-[42px] px-2 text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive ? 'text-[#1D4ED8]' : 'text-[#5B6472]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 bottom-0 left-2 h-[2px] bg-[#1D4ED8]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
