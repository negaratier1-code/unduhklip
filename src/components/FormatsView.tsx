import {
  AUDIO_BITRATE_LADDER,
  AUDIO_CONTAINERS,
  VIDEO_CONTAINERS,
  VIDEO_QUALITY_LADDER,
} from '../utils/mediaFormats';

const PLATFORMS = [
  'YouTube & Shorts',
  'TikTok',
  'Instagram Reels',
  'X (Twitter)',
  'Facebook',
  'Vimeo',
  'Reddit',
  'SoundCloud',
  'Twitch Clips',
  'Dailymotion',
  'Internet Archive',
  '1.700+ situs lainnya',
];

export function FormatsView() {
  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#111827] text-balance">
          Format &amp; Rentang Kualitas
        </h1>
        <p className="mt-2 max-w-2xl text-base text-[#5B6472]">
          Seluruh unduhan diproses melalui mesin ekstraksi media dan FFmpeg agar Anda dapat memilih mulai dari ukuran paling hemat hingga resolusi 4K/8K atau audio lossless.
        </p>
      </div>

      {/* Video & Audio Container Tables */}
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#E4E7EC] px-6 py-4">
            <h2 className="text-base font-semibold text-[#111827]">Wadah Video</h2>
          </div>
          <ul className="divide-y divide-[#EEF1F5]">
            {VIDEO_CONTAINERS.map((item) => (
              <li key={item.id} className="flex items-start gap-4 px-6 py-4">
                <span className="w-14 shrink-0 font-mono text-sm font-semibold text-[#1D4ED8]">
                  .{item.id}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#111827]">{item.label}</p>
                  <p className="mt-0.5 text-sm text-[#5B6472]">{item.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#E4E7EC] px-6 py-4">
            <h2 className="text-base font-semibold text-[#111827]">Wadah Audio</h2>
          </div>
          <ul className="divide-y divide-[#EEF1F5]">
            {AUDIO_CONTAINERS.map((item) => (
              <li key={item.id} className="flex items-start gap-4 px-6 py-4">
                <span className="w-14 shrink-0 font-mono text-sm font-semibold text-[#1D4ED8]">
                  .{item.id}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#111827]">{item.label}</p>
                  <p className="mt-0.5 text-sm text-[#5B6472]">{item.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Resolution & Bitrate Matrix */}
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#E4E7EC] px-6 py-4">
            <h2 className="text-base font-semibold text-[#111827]">Tingkat Resolusi Video</h2>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#5B6472]">
                <th className="py-2.5 pr-4 pl-6">Resolusi</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="py-2.5 pr-6 pl-4 text-right">Perkiraan Bitrate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F5] text-sm">
              {VIDEO_QUALITY_LADDER.map((tier) => (
                <tr key={tier.height}>
                  <td className="py-2.5 pr-4 pl-6 font-mono font-medium text-[#111827] tabular-nums">
                    {tier.label}
                  </td>
                  <td className="px-4 py-2.5 text-[#5B6472]">{tier.tierName}</td>
                  <td className="py-2.5 pr-6 pl-4 text-right font-mono text-xs text-[#344054] tabular-nums">
                    {tier.approxKbps >= 1000
                      ? `${(tier.approxKbps / 1000).toFixed(1)} Mbps`
                      : `${tier.approxKbps} kbps`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#E4E7EC] px-6 py-4">
            <h2 className="text-base font-semibold text-[#111827]">Tingkat Bitrate Audio</h2>
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E4E7EC] text-xs font-medium text-[#5B6472]">
                <th className="py-2.5 pr-4 pl-6">Bitrate</th>
                <th className="py-2.5 pr-6 pl-4">Kegunaan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1F5] text-sm">
              {AUDIO_BITRATE_LADDER.map((tier) => (
                <tr key={tier.bitrateKbps}>
                  <td className="py-2.5 pr-4 pl-6 font-mono font-medium text-[#111827] tabular-nums">
                    {tier.label}
                  </td>
                  <td className="py-2.5 pr-6 pl-4 text-[#5B6472]">{tier.tierName}</td>
                </tr>
              ))}
              <tr>
                <td className="py-2.5 pr-4 pl-6 font-mono font-medium text-[#111827] tabular-nums">
                  Lossless
                </td>
                <td className="py-2.5 pr-6 pl-4 text-[#5B6472]">FLAC / WAV (44.1 – 48 kHz)</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      {/* Supported Platforms */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white px-6 py-5">
        <h2 className="text-base font-semibold text-[#111827]">Platform yang Didukung</h2>
        <p className="mt-3 flex flex-wrap gap-x-3 gap-y-2 text-sm text-[#344054]">
          {PLATFORMS.map((name, idx) => (
            <span key={name} className="inline-flex items-center gap-3">
              <span>{name}</span>
              {idx < PLATFORMS.length - 1 && (
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              )}
            </span>
          ))}
        </p>
      </section>
    </div>
  );
}
