/*
 * Stream decoding for the media preview, done in the browser: the hub forwards the stream's
 * UDP datagrams unchanged. MPEG-TS is demuxed here and its H.264/H.265 handed to WebCodecs;
 * RTP/JPEG (RFC 2435) frames are rebuilt into JPEG files.
 */

const TS_PACKET = 188;
/** A unit or frame larger than this is not a stream this page decodes; it is dropped. */
const MAX_UNIT = 4 * 1024 * 1024;
const STREAM_H264 = 0x1b;
const STREAM_H265 = 0x24;

/** One video access unit from the TS stream. `broken` units lost packets and must not be decoded. */
export interface VideoUnit {
  codec: 'h264' | 'h265';
  data: Uint8Array;
  /** Presentation time in 90 kHz ticks, if the PES carried one. */
  pts: number | null;
  broken: boolean;
}

/** Finds the first video stream in an MPEG-TS stream and returns its access units. */
export class TsDemuxer {
  private pmtPid: number | null = null;
  private videoPid: number | null = null;
  private codec: 'h264' | 'h265' | null = null;
  private chunks: Uint8Array[] = [];
  private size = 0;
  private broken = false;
  private lastCc = -1;

  constructor(private readonly onUnit: (unit: VideoUnit) => void) {}

  push(data: Uint8Array): void {
    for (let offset = 0; offset + TS_PACKET <= data.length; offset += TS_PACKET) {
      this.packet(data.subarray(offset, offset + TS_PACKET));
    }
  }

  private packet(packet: Uint8Array): void {
    if (packet[0] !== 0x47) return;
    const start = (packet[1]! & 0x40) !== 0;
    const pid = ((packet[1]! & 0x1f) << 8) | packet[2]!;
    const control = (packet[3]! >> 4) & 3;
    const cc = packet[3]! & 0x0f;
    if ((control & 1) === 0) return;
    const offset = control & 2 ? 5 + packet[4]! : 4;
    if (offset >= TS_PACKET) return;
    const payload = packet.subarray(offset);
    if (pid === 0) return this.pat(payload, start);
    if (pid === this.pmtPid) return this.pmt(payload, start);
    if (pid !== this.videoPid) return;
    if (this.lastCc >= 0 && cc !== ((this.lastCc + 1) & 0x0f)) this.broken = true;
    this.lastCc = cc;
    if (start) {
      this.flush();
      this.broken = false;
    } else if (this.chunks.length === 0) {
      // The middle of a unit whose start was lost.
      return;
    }
    if (this.size + payload.length > MAX_UNIT) {
      this.chunks = [];
      this.size = 0;
      return;
    }
    this.chunks.push(payload.slice());
    this.size += payload.length;
  }

  private section(payload: Uint8Array, start: boolean): Uint8Array | null {
    if (!start) return null;
    const table = payload.subarray(1 + payload[0]!);
    return table.length >= 3 ? table : null;
  }

  private pat(payload: Uint8Array, start: boolean): void {
    const table = this.section(payload, start);
    if (!table) return;
    const end = Math.min(table.length, 3 + (((table[1]! & 0x0f) << 8) | table[2]!) - 4);
    for (let i = 8; i + 4 <= end; i += 4) {
      if (((table[i]! << 8) | table[i + 1]!) !== 0) {
        this.pmtPid = ((table[i + 2]! & 0x1f) << 8) | table[i + 3]!;
        return;
      }
    }
  }

  private pmt(payload: Uint8Array, start: boolean): void {
    const table = this.section(payload, start);
    if (!table || table.length < 12) return;
    const end = Math.min(table.length, 3 + (((table[1]! & 0x0f) << 8) | table[2]!) - 4);
    for (let i = 12 + (((table[10]! & 0x0f) << 8) | table[11]!); i + 5 <= end; i += 5 + (((table[i + 3]! & 0x0f) << 8) | table[i + 4]!)) {
      const type = table[i]!;
      if (type === STREAM_H264 || type === STREAM_H265) {
        this.videoPid = ((table[i + 1]! & 0x1f) << 8) | table[i + 2]!;
        this.codec = type === STREAM_H264 ? 'h264' : 'h265';
        return;
      }
    }
  }

  private flush(): void {
    if (this.chunks.length === 0 || !this.codec) return;
    const pes = concat(this.chunks);
    this.chunks = [];
    this.size = 0;
    if (pes.length < 9 || pes[0] !== 0 || pes[1] !== 0 || pes[2] !== 1) return;
    const headerLength = pes[8]!;
    const pts =
      pes[7]! & 0x80 && pes.length >= 14
        ? (pes[9]! & 0x0e) * 536870912 + pes[10]! * 4194304 + (pes[11]! & 0xfe) * 16384 + pes[12]! * 128 + (pes[13]! >> 1)
        : null;
    this.onUnit({ codec: this.codec, data: pes.subarray(9 + headerLength), pts, broken: this.broken });
  }
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** The NAL units of an Annex B access unit (start codes removed). */
export function nalUnits(data: Uint8Array): Uint8Array[] {
  const starts: number[] = [];
  for (let i = 0; i + 2 < data.length; i++) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      starts.push(i + 3);
      i += 2;
    }
  }
  return starts.map((start, index) => {
    let end = index + 1 < starts.length ? starts[index + 1]! - 3 : data.length;
    while (end > start && data[end - 1] === 0) end--;
    return data.subarray(start, end);
  });
}

const hex = (value: number) => value.toString(16).padStart(2, '0');

/**
 * What an access unit holds: the codec string from its SPS, if any, and whether decoding can
 * start at it (an IDR picture, or an H.264 recovery point as intra-refresh streams send).
 */
export function describeUnit(unit: VideoUnit): { codec: string | null; key: boolean } {
  let codec: string | null = null;
  let key = false;
  for (const nal of nalUnits(unit.data)) {
    if (unit.codec === 'h264') {
      const type = nal[0]! & 0x1f;
      if (type === 7 && nal.length >= 4) codec = `avc1.${hex(nal[1]!)}${hex(nal[2]!)}${hex(nal[3]!)}`;
      if (type === 5 || (type === 6 && nal[1] === 6)) key = true;
    } else {
      const type = (nal[0]! >> 1) & 0x3f;
      // Main profile at the highest level: the decoder reads the real values from the stream.
      if (type === 33) codec = 'hev1.1.6.L153.B0';
      if (type >= 16 && type <= 21) key = true;
    }
  }
  return { codec, key };
}

/* ── RTP/JPEG (RFC 2435) ── */

/* The Huffman and quantisation tables are the standard ones of ITU-T T.81 Annex K, as RFC 2435 uses. */

const LUM_DC_LENGTHS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const CHM_DC_LENGTHS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_SYMBOLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const LUM_AC_LENGTHS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const LUM_AC_SYMBOLS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1,
  0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37,
  0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a,
  0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3,
  0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3,
  0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];
const CHM_AC_LENGTHS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const CHM_AC_SYMBOLS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1,
  0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36,
  0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a,
  0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca,
  0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];
/* The standard tables RFC 2435 scales for Q below 128, in zigzag order. */
const LUM_QUANT = [
  16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22, 24, 49, 35, 37, 29, 40, 58, 51, 61, 60, 57, 51, 56, 55, 64, 72, 92, 78, 64, 68, 87,
  69, 55, 56, 80, 109, 81, 87, 95, 98, 103, 104, 103, 62, 77, 113, 121, 112, 100, 120, 92, 101, 103, 99,
];
const CHM_QUANT = [
  17, 18, 18, 24, 21, 24, 47, 26, 26, 47, 99, 66, 56, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

function scaledTables(q: number): Uint8Array {
  const factor = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const scale = (value: number) => Math.min(255, Math.max(1, Math.floor((value * factor + 50) / 100)));
  return Uint8Array.from([...LUM_QUANT.map(scale), ...CHM_QUANT.map(scale)]);
}

function segment(marker: number, body: number[]): number[] {
  return [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
}

/** The JPEG headers RFC 2435 leaves out of the stream. */
export function jpegHeader(type: number, width: number, height: number, tables: Uint8Array, restart: number): Uint8Array {
  const bytes: number[] = [0xff, 0xd8];
  bytes.push(...segment(0xdb, [0, ...tables.subarray(0, 64)]));
  bytes.push(...segment(0xdb, [1, ...(tables.length >= 128 ? tables.subarray(64, 128) : tables.subarray(0, 64))]));
  if (restart) bytes.push(...segment(0xdd, [restart >> 8, restart & 0xff]));
  const sampling = (type & 0x3f) === 0 ? 0x21 : 0x22;
  bytes.push(...segment(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 0, sampling, 0, 1, 0x11, 1, 2, 0x11, 1]));
  bytes.push(...segment(0xc4, [0x00, ...LUM_DC_LENGTHS, ...DC_SYMBOLS]));
  bytes.push(...segment(0xc4, [0x10, ...LUM_AC_LENGTHS, ...LUM_AC_SYMBOLS]));
  bytes.push(...segment(0xc4, [0x01, ...CHM_DC_LENGTHS, ...DC_SYMBOLS]));
  bytes.push(...segment(0xc4, [0x11, ...CHM_AC_LENGTHS, ...CHM_AC_SYMBOLS]));
  bytes.push(...segment(0xda, [3, 0, 0x00, 1, 0x11, 2, 0x11, 0, 63, 0]));
  return Uint8Array.from(bytes);
}

/** Rebuilds JPEG frames from RTP/JPEG packets; a frame missing any packet is dropped. */
export class RtpJpegAssembler {
  private timestamp = -1;
  private parts: Uint8Array[] = [];
  private received = 0;
  private header: Uint8Array | null = null;
  private broken = false;
  private size = 0;

  /** `onBroken`: a frame with missing packets was dropped. */
  constructor(
    private readonly onFrame: (jpeg: Uint8Array) => void,
    private readonly onBroken?: () => void,
  ) {}

  push(packet: Uint8Array): void {
    if (packet.length < 20 || packet[0]! >> 6 !== 2) return;
    let offset = 12 + (packet[0]! & 0x0f) * 4;
    if (packet[0]! & 0x10) offset += 4 + ((packet[offset + 2]! << 8) | packet[offset + 3]!) * 4;
    const marker = (packet[1]! & 0x80) !== 0;
    const timestamp = ((packet[4]! << 24) | (packet[5]! << 16) | (packet[6]! << 8) | packet[7]!) >>> 0;
    const fragment = (packet[offset + 1]! << 16) | (packet[offset + 2]! << 8) | packet[offset + 3]!;
    const type = packet[offset + 4]!;
    const q = packet[offset + 5]!;
    const width = packet[offset + 6]! * 8;
    const height = packet[offset + 7]! * 8;
    offset += 8;
    let restart = 0;
    if (type >= 64 && type <= 127) {
      restart = (packet[offset]! << 8) | packet[offset + 1]!;
      offset += 4;
    }
    if (timestamp !== this.timestamp) {
      // The frame before never got its last packet.
      if (this.timestamp !== -1) this.onBroken?.();
      this.timestamp = timestamp;
      this.parts = [];
      this.received = 0;
      this.size = 0;
      this.header = null;
      this.broken = fragment !== 0;
    }
    if (fragment === 0) {
      if (q >= 128) {
        // In-band tables: only 8-bit ones are rebuilt.
        const precision = packet[offset + 1]!;
        const length = (packet[offset + 2]! << 8) | packet[offset + 3]!;
        const tables = packet.subarray(offset + 4, offset + 4 + length);
        offset += 4 + length;
        if (precision !== 0 || (tables.length !== 64 && tables.length !== 128)) this.broken = true;
        else this.header = jpegHeader(type, width, height, tables, restart);
      } else if (q >= 1 && q <= 99) {
        this.header = jpegHeader(type, width, height, scaledTables(q), restart);
      } else {
        // Q 0 and 100-127 are reserved.
        this.broken = true;
      }
    }
    if (fragment !== this.received) this.broken = true;
    const data = packet.subarray(offset);
    this.received += data.length;
    this.size += data.length;
    if (this.size > MAX_UNIT) this.broken = true;
    if (!this.broken) this.parts.push(data.slice());
    if (marker) {
      if (!this.broken && this.header) this.onFrame(concat([this.header, ...this.parts, Uint8Array.of(0xff, 0xd9)]));
      else this.onBroken?.();
      this.timestamp = -1;
    }
  }
}
