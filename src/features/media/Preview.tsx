import { useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { describeUnit, RtpJpegAssembler, TsDemuxer, type VideoUnit } from './decode';
import styles from './MediaPage.module.css';

type Status = { text: string; tone: 'neutral' | 'warn' };

/**
 * The stream decoded in this browser: the hub sends its datagrams unchanged over a WebSocket.
 * H.264/H.265 go to WebCodecs; MJPEG frames are drawn as images.
 */
export function Preview({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<Status>({ text: 'Waiting for the stream…', tone: 'neutral' });
  const [fps, setFps] = useState(0);

  useEffect(() => {
    const url = api.media.previewUrl();
    if (!active || !url) return;
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (!target || !context) return;
    let frames = 0;
    const counter = window.setInterval(() => {
      setFps(frames);
      frames = 0;
    }, 1000);
    const draw = (image: CanvasImageSource & { displayWidth?: number; displayHeight?: number; width?: number; height?: number }) => {
      const width = image.displayWidth ?? image.width ?? 0;
      const height = image.displayHeight ?? image.height ?? 0;
      if (target.width !== width || target.height !== height) {
        target.width = width;
        target.height = height;
      }
      context.drawImage(image, 0, 0);
      frames += 1;
    };

    let decoder: VideoDecoder | null = null;
    let configured: string | null = null;
    /** A codec being checked, or found unsupported, is not configured again at each keyframe. */
    let checking: string | null = null;
    const unsupported = new Set<string>();
    let waitingKey = true;
    let fallbackTime = 0;
    const resetDecoder = () => {
      if (decoder && decoder.state !== 'closed') decoder.close();
      decoder = null;
      configured = null;
      waitingKey = true;
    };
    const onUnit = (unit: VideoUnit) => {
      if (unit.broken) {
        waitingKey = true;
        return;
      }
      if (typeof VideoDecoder === 'undefined') {
        setStatus({ text: 'This browser cannot decode video (WebCodecs). Use a recent Chrome, Edge, Safari or Firefox.', tone: 'warn' });
        return;
      }
      const { codec, key } = describeUnit(unit);
      if (codec && codec !== configured && codec !== checking && !unsupported.has(codec)) {
        checking = codec;
        resetDecoder();
        void VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true }).then(({ supported }) => {
          checking = null;
          if (disposed) return;
          if (!supported) {
            unsupported.add(codec);
            setStatus({ text: `This browser cannot decode ${codec}.`, tone: 'warn' });
            return;
          }
          decoder = new VideoDecoder({
            output: (frame) => {
              draw(frame);
              frame.close();
            },
            error: (error) => {
              setStatus({ text: `Decoder: ${error.message}`, tone: 'warn' });
              resetDecoder();
            },
          });
          decoder.configure({ codec, optimizeForLatency: true });
          configured = codec;
          setStatus({ text: '', tone: 'neutral' });
        });
      }
      if (!decoder || decoder.state !== 'configured') return;
      if (waitingKey && !key) return;
      // Behind: skip to the next keyframe rather than fall further behind live.
      if (decoder.decodeQueueSize > 30) {
        waitingKey = true;
        return;
      }
      waitingKey = false;
      fallbackTime += 33_333;
      const timestamp = unit.pts !== null ? Math.round((unit.pts * 1000) / 90) : fallbackTime;
      try {
        decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data: unit.data }));
      } catch {
        resetDecoder();
      }
    };
    const demuxer = new TsDemuxer(onUnit);
    const jpeg = new RtpJpegAssembler((data) => {
      void createImageBitmap(new Blob([data as BlobPart], { type: 'image/jpeg' }))
        .then((bitmap) => {
          draw(bitmap);
          bitmap.close();
          setStatus((now) => (now.text ? { text: '', tone: 'neutral' } : now));
        })
        .catch(() => undefined);
    });
    let format: string | null = null;
    let disposed = false;
    let socket: WebSocket | null = null;
    let retry = 0;

    // The socket is opened again after it closes (the hub restarted, or a slow link cut it).
    const connect = () => {
      const next = new WebSocket(url);
      next.binaryType = 'arraybuffer';
      next.onmessage = (event) => {
        if (typeof event.data === 'string') {
          const message = JSON.parse(event.data) as { format?: string; stopped?: boolean };
          if (message.format) format = message.format;
          if (message.stopped) setStatus({ text: 'The stream stopped.', tone: 'neutral' });
          return;
        }
        const data = new Uint8Array(event.data as ArrayBuffer);
        if (format === 'mpegts') demuxer.push(data);
        else if (format === 'rtp-jpeg') jpeg.push(data);
      };
      next.onclose = () => {
        if (disposed) return;
        setStatus((now) => (now.text ? now : { text: 'Reconnecting…', tone: 'warn' }));
        waitingKey = true;
        retry = window.setTimeout(connect, 2000);
      };
      socket = next;
    };
    connect();

    return () => {
      disposed = true;
      window.clearTimeout(retry);
      window.clearInterval(counter);
      socket?.close();
      resetDecoder();
      setFps(0);
      setStatus({ text: 'Waiting for the stream…', tone: 'neutral' });
    };
  }, [active]);

  const shown = api.media.previewUrl() ? status : { text: 'The preview needs a Kaonic device.', tone: 'warn' as const };

  return (
    <div className={styles.preview}>
      <canvas ref={canvas} className={styles.canvas} aria-label="Stream preview" />
      {shown.text ? <p className={shown.tone === 'warn' ? styles.previewWarn : styles.previewNote}>{shown.text}</p> : null}
      {active && !shown.text ? <span className={`${styles.fps} num`}>{fps} fps</span> : null}
    </div>
  );
}
