import { describe, expect, it } from 'vitest';
import type { MediaCamera, MediaCapabilities } from '@/api';
import { encodingsFor, encodingsOf, sizesFor, splitEncoding } from './encoding';

const sizes = [{ width: 640, height: 360, fps: [15, 7.5] }];
const h265Camera: MediaCamera = { device: '/dev/video10', name: 'H.265 camera', formats: [{ format: 'h265', sizes }] };
const webcam: MediaCamera = { device: '/dev/video0', name: 'BRIO', formats: [{ format: 'mjpeg', sizes }, { format: 'yuyv', sizes: [{ width: 320, height: 180, fps: [30] }] }] };
const node: MediaCapabilities = { cameras: [h265Camera, webcam], cpuH264: true, cameraH264: true, cameraH265: true, gstreamer: true, gstreamerChecking: false, files: [], mediaDir: null, mtu: 786, defaultPort: 5600, paceKbps: 1200 };

describe('camera encodings', () => {
  it('offers an H.265 camera only as H.265', () => {
    expect(encodingsFor(h265Camera, node)).toEqual(['h265-camera']);
    expect(encodingsFor(h265Camera, { ...node, cameraH265: false })).toEqual([]);
    expect(encodingsOf(h265Camera)).toEqual(['h265-camera']);
  });

  it('prefers H.264 on the CPU for a webcam, then MJPEG', () => {
    expect(encodingsFor(webcam, node)).toEqual(['h264-cpu', 'mjpeg-camera']);
    expect(encodingsFor(webcam, { ...node, cpuH264: false })).toEqual(['mjpeg-camera']);
    expect(encodingsFor(undefined, node)).toEqual([]);
  });

  it('lists the sizes an encoding can use, with whole frame rates', () => {
    expect(sizesFor(webcam, 'h264-cpu').map((size) => size.width)).toEqual([320, 640]);
    expect([...sizesFor(h265Camera, 'h265-camera')[0]!.fps]).toEqual([15]);
  });

  it('names the codec and the encoder', () => {
    expect(splitEncoding('h265-camera')).toEqual({ codec: 'h265', encoder: 'camera' });
    expect(splitEncoding('h264-cpu')).toEqual({ codec: 'h264', encoder: 'cpu' });
  });
});
