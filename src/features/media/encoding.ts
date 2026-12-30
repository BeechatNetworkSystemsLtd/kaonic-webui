import type { MediaCamera, MediaCapabilities, MediaCodec, MediaEncoder } from '@/api';

/** What a camera stream is encoded as, and by whom. */
export type Encoding = 'h265-camera' | 'h264-camera' | 'h264-cpu' | 'mjpeg-camera';

/** In the order they are chosen when the user has not. */
const ENCODINGS: Encoding[] = ['h264-cpu', 'mjpeg-camera', 'h265-camera', 'h264-camera'];

/** The camera formats an encoding can be made from. */
const INPUTS: Record<Encoding, string[]> = {
  'h265-camera': ['h265'],
  'h264-camera': ['h264'],
  'h264-cpu': ['yuyv', 'mjpeg'],
  'mjpeg-camera': ['mjpeg'],
};

export function splitEncoding(encoding: Encoding): { codec: MediaCodec; encoder: MediaEncoder } {
  const [codec, encoder] = encoding.split('-') as [MediaCodec, MediaEncoder];
  return { codec, encoder };
}

export const sizeKey = (width: number, height: number) => `${width}x${height}`;

/** The sizes and frame rates the camera offers for an encoding. */
export function sizesFor(camera: MediaCamera | undefined, encoding: Encoding) {
  if (!camera) return [];
  const sizes = new Map<string, { width: number; height: number; fps: Set<number> }>();
  for (const format of camera.formats.filter((format) => INPUTS[encoding].includes(format.format))) {
    for (const size of format.sizes) {
      const key = sizeKey(size.width, size.height);
      const entry = sizes.get(key) ?? { width: size.width, height: size.height, fps: new Set<number>() };
      size.fps.filter(Number.isInteger).forEach((fps) => entry.fps.add(fps));
      sizes.set(key, entry);
    }
  }
  return [...sizes.values()].filter((size) => size.fps.size > 0).sort((a, b) => a.width * a.height - b.width * b.height);
}

/** The encodings the camera's formats allow, whether or not this node can make them. */
export function encodingsOf(camera: MediaCamera | undefined): Encoding[] {
  return ENCODINGS.filter((encoding) => sizesFor(camera, encoding).length > 0);
}

/** The encodings this node can make from this camera. */
export function encodingsFor(camera: MediaCamera | undefined, capabilities: MediaCapabilities): Encoding[] {
  const available: Record<Encoding, boolean> = {
    'h265-camera': capabilities.cameraH265,
    'h264-camera': capabilities.cameraH264,
    'h264-cpu': capabilities.cpuH264,
    'mjpeg-camera': capabilities.gstreamer,
  };
  return encodingsOf(camera).filter((encoding) => available[encoding]);
}
