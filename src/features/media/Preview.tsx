import { useEffect, useRef, useState } from 'react';
import { api } from '@/api';
import { describeUnit, RtpJpegAssembler, TsDemuxer, type VideoUnit } from './decode';
import { emptyPreviewStats, NO_PICTURE_MS, type PreviewLog, type PreviewStats } from './previewStats';
import styles from './MediaPage.module.css';

type Status = { text: string; tone: 'neutral' | 'warn' };

/**
 * The stream decoded in this browser: the hub sends its datagrams unchanged over a WebSocket.
 * H.264/H.265 go to WebCodecs; MJPEG frames are drawn as images. `onStats` is told every second
 * how it goes, `onLog` when something happens; both must keep their identity.
 */
export function Preview({ active, onStats, onLog }: { active: boolean; onStats: (stats: PreviewStats) => void; onLog: PreviewLog }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<Status>({ text: 'Waiting for the stream…', tone: 'neutral' });
  const [fps, setFps] = useState(0);

  useEffect(() => {
    const url = api.media.previewUrl();
    if (!active || !url) return;
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (!target || !context) return;
    const stats = emptyPreviewStats();
    const opened = performance.now();
    let frames = 0;
    let dataAt: number | null = null;
    let pictureAt: number | null = null;
    /** Since when there is no picture, once that was logged. */
    let blankSince: number | null = null;
    const counter = window.setInterval(() => {
      const now = performance.now();
      setFps(frames);
      stats.fps = frames;
      frames = 0;
      stats.dataAgeMs = dataAt === null ? null : now - dataAt;
      stats.pictureAgeMs = pictureAt === null ? null : now - pictureAt;
      stats.blankMs = now - (pictureAt ?? opened);
      onStats({ ...stats });
      const receiving = dataAt !== null && now - dataAt < 2000;
      // A hidden tab may rightly draw nothing.
      if (blankSince === null && receiving && !document.hidden && stats.blankMs > NO_PICTURE_MS) {
        blankSince = pictureAt ?? opened;
        explainBlank();
      }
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
      stats.shown += 1;
      if (stats.width !== width || stats.height !== height) {
        stats.width = width;
        stats.height = height;
        onLog('info', `Showing ${width}×${height}.`);
      }
      pictureAt = performance.now();
      setStatus((now) => (now.text ? { text: '', tone: 'neutral' } : now));
      if (blankSince !== null) {
        onLog('info', `The picture is back after ${Math.round((pictureAt - blankSince) / 1000)} s.`);
        blankSince = null;
      }
    };

    let decoder: VideoDecoder | null = null;
    let configured: string | null = null;
    /** A codec being checked, or found unsupported, is not configured again at each keyframe. */
    let checking: string | null = null;
    const unsupported = new Set<string>();
    let waitingKey = true;
    /** This browser has no WebCodecs, or hides them on a page not opened over https. */
    let noDecoder = false;
    let fallbackTime = 0;
    const resetDecoder = () => {
      if (decoder && decoder.state !== 'closed') decoder.close();
      decoder = null;
      configured = null;
      waitingKey = true;
    };
    const explainBlank = () => {
      // Both were logged when they were found.
      if (unsupported.size || noDecoder) return;
      if (format === 'rtp-jpeg') {
        onLog('error', `Packets arrive, but no whole picture: of ${stats.frames} so far, ${stats.damaged} missed packets and ${stats.decoderErrors} could not be decoded.`);
        return;
      }
      const queued = decoder?.decodeQueueSize ?? 0;
      if (queued > 0) {
        onLog('error', `Packets arrive, but the decoder holds ${queued} frames and gives no picture. Starting it again.`);
        resetDecoder();
      } else if (stats.frames === 0) {
        onLog('error', 'Packets arrive, but there is no video in them that this page can read.');
      } else if (waitingKey && stats.damaged === 0) {
        onLog('warn', 'Packets arrive; waiting for the next keyframe to start from.');
      } else if (waitingKey) {
        onLog('error', `Packets arrive, but no whole keyframe to start from: ${stats.damaged} of ${stats.frames} frames so far were damaged.`);
      } else {
        onLog('error', 'Packets arrive, but no picture comes out of the decoder.');
      }
    };
    const onUnit = (unit: VideoUnit) => {
      stats.frames += 1;
      if (unit.broken) {
        stats.damaged += 1;
        waitingKey = true;
        return;
      }
      if (typeof VideoDecoder === 'undefined') {
        if (!noDecoder) onLog('error', 'This browser cannot decode video here: WebCodecs is missing. Open the page over https, in a recent browser.');
        noDecoder = true;
        setStatus({ text: 'This browser cannot decode video (WebCodecs). Use a recent Chrome, Edge, Safari or Firefox.', tone: 'warn' });
        return;
      }
      const { codec, key } = describeUnit(unit);
      if (codec && codec !== configured && codec !== checking && !unsupported.has(codec)) {
        checking = codec;
        resetDecoder();
        stats.codec = codec;
        const check = VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true }).catch(() => ({ supported: false }));
        void check.then(({ supported }) => {
          checking = null;
          if (disposed) return;
          if (!supported) {
            unsupported.add(codec);
            onLog('error', `This browser cannot decode ${codec}${codec.startsWith('hev1') ? ' (H.265 needs support from the computer\'s graphics hardware)' : ''}.`);
            setStatus({ text: `This browser cannot decode ${codec}.`, tone: 'warn' });
            return;
          }
          decoder = new VideoDecoder({
            output: (frame) => {
              draw(frame);
              frame.close();
            },
            error: (error) => {
              stats.decoderErrors += 1;
              onLog('error', `The decoder failed: ${error.message} Starting it again at the next keyframe.`);
              setStatus({ text: `Decoder: ${error.message}`, tone: 'warn' });
              resetDecoder();
            },
          });
          decoder.configure({ codec, optimizeForLatency: true });
          configured = codec;
          onLog('info', `Decoding ${codec}.`);
          setStatus({ text: '', tone: 'neutral' });
        });
      }
      if (!decoder || decoder.state !== 'configured') return;
      if (waitingKey && !key) {
        stats.skipped += 1;
        return;
      }
      // Behind: skip to the next keyframe rather than fall further behind live.
      if (decoder.decodeQueueSize > 30) {
        stats.skipped += 1;
        waitingKey = true;
        return;
      }
      waitingKey = false;
      fallbackTime += 33_333;
      const timestamp = unit.pts !== null ? Math.round((unit.pts * 1000) / 90) : fallbackTime;
      try {
        decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data: unit.data }));
      } catch (error) {
        stats.decoderErrors += 1;
        onLog('error', `The decoder refused a frame: ${error instanceof Error ? error.message : String(error)}`);
        resetDecoder();
      }
    };
    const demuxer = new TsDemuxer(onUnit);
    const onJpeg = (data: Uint8Array) => {
      stats.frames += 1;
      void createImageBitmap(new Blob([data as BlobPart], { type: 'image/jpeg' }))
        .then((bitmap) => {
          draw(bitmap);
          bitmap.close();
        })
        .catch(() => {
          stats.decoderErrors += 1;
        });
    };
    const jpeg = new RtpJpegAssembler(onJpeg, () => {
      stats.frames += 1;
      stats.damaged += 1;
    });
    let format: string | null = null;
    let disposed = false;
    let socket: WebSocket | null = null;
    let retry = 0;

    // The socket is opened again after it closes (the hub restarted, or a slow link cut it).
    const connect = () => {
      const next = new WebSocket(url);
      next.binaryType = 'arraybuffer';
      next.onopen = () => {
        stats.connected = true;
        onLog('info', 'Connected to the node for the preview.');
      };
      next.onmessage = (event) => {
        if (typeof event.data === 'string') {
          const message = JSON.parse(event.data) as { format?: string; stopped?: boolean };
          if (message.format) {
            format = message.format;
            if (format === 'rtp-jpeg') stats.codec = 'MJPEG';
          }
          if (message.stopped) setStatus({ text: 'The stream stopped.', tone: 'neutral' });
          return;
        }
        const data = new Uint8Array(event.data as ArrayBuffer);
        stats.packets += 1;
        dataAt = performance.now();
        if (format === 'mpegts') demuxer.push(data);
        else if (format === 'rtp-jpeg') jpeg.push(data);
      };
      next.onclose = (event) => {
        if (disposed) return;
        stats.connected = false;
        onLog('warn', `The connection to the node closed (code ${event.code}${event.reason ? `, ${event.reason}` : ''}). Connecting again.`);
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
  }, [active, onStats, onLog]);

  const shown = api.media.previewUrl() ? status : { text: 'The preview needs a Kaonic device.', tone: 'warn' as const };

  return (
    <div className={styles.preview}>
      <canvas ref={canvas} className={styles.canvas} aria-label="Stream preview" />
      {shown.text ? <p className={shown.tone === 'warn' ? styles.previewWarn : styles.previewNote}>{shown.text}</p> : null}
      {active && !shown.text ? <span className={`${styles.fps} num`}>{fps} fps</span> : null}
    </div>
  );
}
