import type { MediaEventLevel } from '@/api';

/** Packets arrive but no frame was shown for this long: something is wrong. */
export const NO_PICTURE_MS = 5000;

/** What this browser did with the stream since the preview opened. */
export interface PreviewStats {
  connected: boolean;
  codec: string | null;
  width: number;
  height: number;
  packets: number;
  /** Frames that arrived, whole or not. */
  frames: number;
  /** Frames with missing packets, which are not decoded. */
  damaged: number;
  /** Whole frames passed over while waiting for a keyframe. */
  skipped: number;
  shown: number;
  /** Frames shown in the last second. */
  fps: number;
  decoderErrors: number;
  /** Time since the last packet and the last shown frame; null before the first. */
  dataAgeMs: number | null;
  pictureAgeMs: number | null;
  /** How long there has been no picture, counted from the opening before the first. */
  blankMs: number;
}

export const emptyPreviewStats = (): PreviewStats => ({
  connected: false,
  codec: null,
  width: 0,
  height: 0,
  packets: 0,
  frames: 0,
  damaged: 0,
  skipped: 0,
  shown: 0,
  fps: 0,
  decoderErrors: 0,
  dataAgeMs: null,
  pictureAgeMs: null,
  blankMs: 0,
});

export type PreviewLog = (level: MediaEventLevel, message: string) => void;
