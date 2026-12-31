export type MediaKind = 'video' | 'audio';

export type VideoContainer = 'mp4' | 'webm' | 'mkv';
export type AudioContainer = 'mp3' | 'm4a' | 'flac' | 'wav' | 'ogg' | 'opus';
export type MediaContainer = VideoContainer | AudioContainer;

export type SortDirection = 'highest' | 'lowest';

export type PlatformId =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'twitter'
  | 'facebook'
  | 'vimeo'
  | 'reddit'
  | 'soundcloud'
  | 'archive'
  | 'twitch'
  | 'dailymotion'
  | 'local_sample'
  | 'other';

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  supported: boolean;
  hint: string;
}

export interface RawFormatInfo {
  formatId: string;
  ext: string;
  resolution?: string;
  width?: number;
  height?: number;
  fps?: number;
  vcodec?: string;
  acodec?: string;
  abr?: number;
  tbr?: number;
  filesize?: number;
  filesizeApprox?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  formatNote?: string;
}

export interface MediaAnalysis {
  id: string;
  url: string;
  title: string;
  uploader: string;
  duration: number;
  thumbnail: string | null;
  platform: PlatformInfo;
  maxHeight: number;
  extractor: string;
  isLocalSample?: boolean;
  rawFormats: RawFormatInfo[];
  analyzedAt: string;
}

export interface DownloadOption {
  id: string;
  kind: MediaKind;
  container: MediaContainer;
  label: string;
  tierName: string;
  resolutionLabel: string;
  height?: number;
  bitrateKbps?: number;
  fps?: number;
  codecLabel: string;
  estimatedBytes: number | null;
  mode: 'native' | 'convert' | 'upscale';
  formatId?: string;
  isRecommended?: boolean;
  note?: string;
}

export type JobStatus = 'queued' | 'downloading' | 'converting' | 'done' | 'error' | 'cancelled';

export interface DownloadJob {
  id: string;
  url: string;
  title: string;
  platformName: string;
  kind: MediaKind;
  container: MediaContainer;
  qualityLabel: string;
  status: JobStatus;
  progress: number;
  speed?: string;
  eta?: string;
  totalBytes?: number | null;
  filename?: string;
  error?: string;
  createdAt: string;
  isLocalSample?: boolean;
}

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  platformName: string;
  kind: MediaKind;
  container: MediaContainer;
  qualityLabel: string;
  filename: string;
  sizeBytes: number | null;
  completedAt: string;
  isLocalSample?: boolean;
}

export interface AnalyzeErrorResponse {
  error: string;
  code?: 'INVALID_URL' | 'BLOCKED_URL' | 'AUTH_REQUIRED' | 'UNSUPPORTED' | 'ENGINE_ERROR' | 'TIMEOUT';
  details?: string;
  needsCookies?: boolean;
  platform?: PlatformInfo;
}
