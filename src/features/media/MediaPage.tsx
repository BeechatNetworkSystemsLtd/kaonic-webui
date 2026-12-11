import { useMemo, useState } from 'react';
import type { MediaCamera, MediaCapabilities, MediaCodec, MediaEncoder, MediaOutput, MediaSession, MediaSource } from '@/api';
import { useAuthState, useMediaCapabilities, useMediaSession, useStartMedia, useStopMedia, useVpn } from '@/data/queries';
import { Page } from '@/shell/Page';
import { Badge, Button, Field, FormError, Input, LoadError, Notice, Panel, Segmented, Select, Skeleton, Switch } from '@/ui';
import { Preview } from './Preview';
import styles from './MediaPage.module.css';

type Kind = MediaSource['kind'];

const KINDS = [
  { value: 'camera' as const, label: 'Camera' },
  { value: 'file' as const, label: 'Video file' },
  { value: 'udp' as const, label: 'Incoming stream' },
];

/** A typical MJPEG webcam frame: about 0.22 bytes per pixel. */
const mjpegKbps = (width: number, height: number, fps: number) => Math.round((width * height * 0.22 * 8 * fps) / 1000);

const sizeKey = (width: number, height: number) => `${width}x${height}`;

/** The sizes and frame rates the camera offers for a codec and encoder. */
function sizesFor(camera: MediaCamera | undefined, codec: MediaCodec, encoder: MediaEncoder) {
  if (!camera) return [];
  const formats = codec === 'mjpeg' ? ['mjpeg'] : encoder === 'camera' ? ['h264'] : ['yuyv', 'mjpeg'];
  const sizes = new Map<string, { width: number; height: number; fps: Set<number> }>();
  for (const format of camera.formats.filter((format) => formats.includes(format.format))) {
    for (const size of format.sizes) {
      const key = sizeKey(size.width, size.height);
      const entry = sizes.get(key) ?? { width: size.width, height: size.height, fps: new Set<number>() };
      size.fps.filter(Number.isInteger).forEach((fps) => entry.fps.add(fps));
      sizes.set(key, entry);
    }
  }
  return [...sizes.values()].filter((size) => size.fps.size > 0).sort((a, b) => a.width * a.height - b.width * b.height);
}

/** Stream a camera or a video file to another node, or preview a stream arriving here. */
export default function MediaPage() {
  const capabilities = useMediaCapabilities();
  const session = useMediaSession();
  const auth = useAuthState();
  const isAdmin = auth.data?.role === 'admin';

  return (
    <Page title="Media">
      {capabilities.isPending || session.isPending ? (
        <Skeleton lines={6} />
      ) : capabilities.isError ? (
        <LoadError error={capabilities.error} onRetry={() => void capabilities.refetch()} />
      ) : (
        <MediaContent capabilities={capabilities.data} session={session.data ?? null} isAdmin={isAdmin} />
      )}
    </Page>
  );
}

function MediaContent({ capabilities, session, isAdmin }: { capabilities: MediaCapabilities; session: MediaSession | null; isAdmin: boolean }) {
  const start = useStartMedia();
  const stop = useStopMedia();
  const vpn = useVpn();
  const peers = (vpn.data?.peers ?? []).filter((peer) => peer.tunnelIp);

  const [kind, setKind] = useState<Kind>(session?.source.kind ?? (capabilities.cameras.length ? 'camera' : 'udp'));
  const [chosenDevice, setDevice] = useState('');
  const [codec, setCodec] = useState<MediaCodec>(capabilities.cpuH264 ? 'h264' : 'mjpeg');
  const [chosenEncoder, setEncoder] = useState<MediaEncoder>('cpu');
  const [size, setSize] = useState('');
  const [fps, setFps] = useState(0);
  const [bitrate, setBitrate] = useState(600);
  const [chosenFile, setFile] = useState('');
  const [repeat, setRepeat] = useState(true);
  const [peerId, setPeerId] = useState('');
  const [port, setPort] = useState(capabilities.defaultPort);
  const [redirect, setRedirect] = useState('');

  // The first camera and file until one is chosen, so ones found after the page opened count.
  const camera = capabilities.cameras.find((camera) => camera.device === chosenDevice) ?? capabilities.cameras[0];
  const device = camera?.device ?? '';
  const file = capabilities.files.some((entry) => entry.name === chosenFile) ? chosenFile : (capabilities.files[0]?.name ?? '');
  const cameraH264 = capabilities.cameraH264 && Boolean(camera?.formats.some((format) => format.format === 'h264'));
  const encoder: MediaEncoder = chosenEncoder === 'camera' && !cameraH264 ? 'cpu' : chosenEncoder;
  const sizes = useMemo(() => sizesFor(camera, codec, encoder), [camera, codec, encoder]);
  const chosen = sizes.find((entry) => sizeKey(entry.width, entry.height) === size) ?? sizes.find((entry) => entry.width >= 320) ?? sizes[0];
  const rates = chosen ? [...chosen.fps].sort((a, b) => a - b) : [];
  const rate = rates.includes(fps) ? fps : (rates.find((value) => value >= 10) ?? rates[0] ?? 0);

  // The first node until one is chosen; "none" sends to no node.
  const target = peerId === 'none' ? '' : peerId || (peers[0]?.peerId ?? '');

  const running = session !== null;
  const busy = start.isPending || stop.isPending;

  const redirectMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(redirect.trim());
  const redirectError =
    redirect.trim() && (!redirectMatch || Number(redirectMatch[2]) < 1 || Number(redirectMatch[2]) > 65535) ? 'Give an IPv4 address and a port, e.g. 192.168.11.2:5600.' : undefined;

  function begin() {
    const outputs: MediaOutput[] = [];
    let source: MediaSource;
    if (kind === 'udp') {
      source = { kind: 'udp', port };
    } else {
      if (target) outputs.push({ kind: 'peer', peerId: target, port });
      source =
        kind === 'camera'
          ? { kind: 'camera', device, width: chosen?.width ?? 0, height: chosen?.height ?? 0, fps: rate, codec, encoder, bitrateKbps: codec === 'h264' ? bitrate : undefined }
          : { kind: 'file', name: file, repeat };
    }
    if (redirectMatch) outputs.push({ kind: 'host', host: redirectMatch[1]!, port: Number(redirectMatch[2]) });
    start.mutate({ source, outputs });
  }

  const estimate = kind === 'camera' && codec === 'mjpeg' && chosen ? mjpegKbps(chosen.width, chosen.height, rate) : null;
  const disabled = running || !isAdmin;

  return (
    <div className={styles.layout}>
      <Panel
        title="Source"
        actions={
          running ? (
            <Badge tone={session.state === 'failed' ? 'danger' : session.state === 'ended' ? 'neutral' : 'accent'}>
              {session.state === 'failed' ? 'Retrying' : session.state === 'ended' ? 'Ended' : session.role === 'producer' ? 'Streaming' : 'Receiving'}
            </Badge>
          ) : null
        }
      >
        {!capabilities.gstreamer ? <Notice tone="warn">GStreamer is not installed on this node: it can only receive streams.</Notice> : null}
        <div className={styles.form}>
          <Segmented label="Source" options={KINDS} value={kind} onChange={(value) => !disabled && setKind(value)} />

          {kind === 'camera' ? (
            capabilities.cameras.length === 0 ? (
              <Notice>No camera is connected. Plug a USB camera into the host port.</Notice>
            ) : (
              <>
                <Field label="Camera">
                  {(control) => (
                    <Select {...control} value={device} disabled={disabled} onChange={(event) => setDevice(event.target.value)}>
                      {capabilities.cameras.map((camera) => (
                        <option key={camera.device} value={camera.device}>
                          {camera.name} ({camera.device})
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Encoding" hint={codec === 'mjpeg' ? 'The camera compresses each picture: no work for this node, but many times the bits of H.264.' : encoder === 'camera' ? 'The camera encodes H.264: no work for this node.' : 'This node encodes H.264 (x264): small sizes only.'}>
                  {(control) => (
                    <Select
                      {...control}
                      value={codec === 'mjpeg' ? 'mjpeg' : `h264-${encoder}`}
                      disabled={disabled}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === 'mjpeg') setCodec('mjpeg');
                        else {
                          setCodec('h264');
                          setEncoder(value === 'h264-camera' ? 'camera' : 'cpu');
                        }
                      }}
                    >
                      <option value="h264-camera" disabled={!cameraH264}>
                        H.264, on the camera{cameraH264 ? '' : ' (not offered by this camera)'}
                      </option>
                      <option value="h264-cpu" disabled={!capabilities.cpuH264}>
                        H.264, on this node's CPU
                      </option>
                      <option value="mjpeg">MJPEG, on the camera</option>
                    </Select>
                  )}
                </Field>
                <div className={styles.row}>
                  <Field label="Resolution">
                    {(control) => (
                      <Select {...control} value={chosen ? sizeKey(chosen.width, chosen.height) : ''} disabled={disabled} onChange={(event) => setSize(event.target.value)}>
                        {sizes.map((entry) => (
                          <option key={sizeKey(entry.width, entry.height)} value={sizeKey(entry.width, entry.height)}>
                            {entry.width}×{entry.height}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Frame rate">
                    {(control) => (
                      <Select {...control} value={rate} disabled={disabled} onChange={(event) => setFps(Number(event.target.value))}>
                        {rates.map((value) => (
                          <option key={value} value={value}>
                            {value} fps
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  {codec === 'h264' ? (
                    <Field label="Bitrate (kbit/s)">
                      {(control) => <Input {...control} type="number" min={100} max={4000} step={50} value={bitrate} disabled={disabled} onChange={(event) => setBitrate(Number(event.target.value))} />}
                    </Field>
                  ) : null}
                </div>
                {estimate !== null ? (
                  <Notice tone={estimate > capabilities.paceKbps ? 'warn' : 'neutral'}>
                    About {estimate} kbit/s. The radio carries about {capabilities.paceKbps} kbit/s
                    {estimate > capabilities.paceKbps ? ': pick a smaller size or frame rate, or H.264.' : '.'}
                  </Notice>
                ) : null}
              </>
            )
          ) : null}

          {kind === 'file' ? (
            capabilities.files.length === 0 ? (
              <Notice>
                No video files on this node.{' '}
                {capabilities.mediaDir ? `Copy .ts or .mp4 files (H.264 or H.265, names of letters, digits, '.', '-' and '_') to ${capabilities.mediaDir}.` : ''}
              </Notice>
            ) : (
              <div className={styles.row}>
                <Field label="Video file" hint="Sent as it is, without re-encoding: its bitrate has to fit the radio.">
                  {(control) => (
                    <Select {...control} value={file} disabled={disabled} onChange={(event) => setFile(event.target.value)}>
                      {capabilities.files.map((entry) => (
                        <option key={entry.name} value={entry.name}>
                          {entry.name} ({(entry.bytes / 1_000_000).toFixed(1)} MB)
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Switch checked={repeat} onChange={setRepeat} label="Repeat" disabled={disabled} />
              </div>
            )
          ) : null}

          <div className={styles.row}>
            {kind !== 'udp' ? (
              <Field label="Send to">
                {(control) => (
                  <Select {...control} value={target || 'none'} disabled={disabled} onChange={(event) => setPeerId(event.target.value)}>
                    <option value="none">No other node</option>
                    {peers.map((peer) => (
                      <option key={peer.peerId} value={peer.peerId}>
                        {peer.codename || peer.peerId.slice(0, 8)} ({peer.tunnelIp})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            <Field label={kind === 'udp' ? 'Listen on UDP port' : 'UDP port'}>
              {(control) => <Input {...control} type="number" min={1024} max={65535} value={port} disabled={disabled} onChange={(event) => setPort(Number(event.target.value))} />}
            </Field>
            <Field label="Also send to (host:port)" hint="Optional: a computer on USB or Wi-Fi, e.g. for VLC." error={redirectError}>
              {(control) => <Input {...control} placeholder="192.168.11.2:5600" value={redirect} disabled={disabled} onChange={(event) => setRedirect(event.target.value)} />}
            </Field>
          </div>

          <div className={styles.actions}>
            {running ? (
              <Button variant="primary" busy={stop.isPending} disabled={!isAdmin} onClick={() => stop.mutate()}>
                {session.role === 'consumer' ? 'Stop preview' : 'Stop stream'}
              </Button>
            ) : (
              <Button variant="primary" busy={start.isPending} disabled={!isAdmin || busy || Boolean(redirectError) || (kind === 'camera' && !chosen) || (kind === 'file' && !file)} onClick={begin}>
                {kind === 'udp' ? 'Start preview' : 'Start stream'}
              </Button>
            )}
          </div>
          <FormError error={start.error ?? stop.error} />
          {session?.error ? <Notice tone="danger">{session.error}</Notice> : null}
        </div>
      </Panel>

      <Panel title="Preview" actions={session ? <SessionStats session={session} /> : null}>
        {running ? <Preview active={running} /> : (
          <div className={styles.preview}>
            <p className={styles.previewNote}>Start a stream or a preview to see it here, decoded by this browser.</p>
          </div>
        )}
      </Panel>
    </div>
  );
}

function SessionStats({ session }: { session: MediaSession }) {
  const { stats } = session;
  return (
    <span className={`${styles.stats} num`}>
      {stats.inKbps} kbit/s{session.role === 'producer' ? ` · sent ${stats.sentPackets}` : ` · received ${stats.inPackets}`}
      {stats.dropped ? ` · dropped ${stats.dropped}` : ''}
    </span>
  );
}
