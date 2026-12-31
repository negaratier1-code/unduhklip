export function GuideView() {
  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#111827] text-balance">
          Panduan Penggunaan
        </h1>
        <p className="mt-2 text-base text-[#5B6472]">
          Cara kerja UnduhKlip, arti label kualitas, dan penjelasan akses platform dari server cloud.
        </p>
      </div>

      <div className="divide-y divide-[#E4E7EC] rounded-xl border border-[#E4E7EC] bg-white">
        <section className="p-6">
          <h2 className="text-base font-semibold text-[#111827]">
            01. Langkah mengunduh video atau audio
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#5B6472]">
            Salin tautan video dari YouTube, TikTok, Instagram, X, Facebook, Vimeo, Reddit, SoundCloud, atau Internet Archive. Tempel tautan di kolom utama lalu klik <strong className="font-medium text-[#111827]">Analisis</strong>. Setelah daftar kualitas muncul, pilih tab <strong className="font-medium text-[#111827]">Video</strong> atau <strong className="font-medium text-[#111827]">Audio</strong>, tentukan ekstensi file, lalu klik <strong className="font-medium text-[#111827]">Unduh</strong> pada resolusi atau bitrate yang diinginkan.
          </p>
        </section>

        <section className="p-6">
          <h2 className="text-base font-semibold text-[#111827]">
            02. Perbedaan Asli, Konversi, dan Upscale
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#5B6472]">
            Label <strong className="font-medium text-[#15803D]">Asli</strong> berarti file diambil langsung sesuai resolusi dan format dari sumber tanpa kompresi ulang. Label <strong className="font-medium text-[#111827]">Konversi FFmpeg</strong> menggabungkan trek video serta audio atau mengubah wadah/bitrate (misalnya ke <span className="font-mono">.mp3</span>, <span className="font-mono">.flac</span>, atau <span className="font-mono">.wav</span>). Label <strong className="font-medium text-[#B45309]">Upscale FFmpeg</strong> menaikkan dimensi piksel menuju 2K/4K/8K ketika video asli memiliki resolusi lebih rendah — ukuran file bertambah tetapi detail asli mengikuti kualitas sumber.
          </p>
        </section>

        <section className="p-6">
          <h2 className="text-base font-semibold text-[#111827]">
            03. Kenapa YouTube atau Instagram terkadang meminta cookies?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#5B6472]">
            Sebagian platform besar membatasi akses anonim dari alamat IP pusat data cloud untuk mencegah bot. Jika muncul pesan verifikasi login, Anda dapat membuka bagian <strong className="font-medium text-[#111827]">Pengaturan Lanjutan</strong> di halaman Unduh untuk menyertakan isi file <span className="font-mono">cookies.txt</span> (format Netscape) secara sementara. Cookies hanya dipakai untuk satu permintaan di memori server dan langsung dihapus setelah proses selesai.
          </p>
        </section>

        <section className="p-6">
          <h2 className="text-base font-semibold text-[#111827]">
            04. Penggunaan yang bertanggung jawab
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#5B6472]">
            UnduhKlip hanya memproses tautan publik dan menghormati hak cipta pembuat konten. Pastikan Anda memiliki izin atau hanya mengunduh konten berlisensi bebas, arsip publik, maupun karya Anda sendiri.
          </p>
        </section>
      </div>
    </div>
  );
}
