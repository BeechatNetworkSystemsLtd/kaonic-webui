import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeUnit, RtpJpegAssembler, TsDemuxer, type VideoUnit } from './decode';

describe('media decoding', () => {
  it('demuxes H.264 from MPEG-TS and finds its codec and keyframe', () => {
    const units: VideoUnit[] = [];
    const demuxer = new TsDemuxer((unit) => units.push(unit));
    const ts = new Uint8Array(readFileSync(new URL('./fixtures/h264-720p.m2ts', import.meta.url)));
    for (let offset = 0; offset < ts.length; offset += 1316) demuxer.push(ts.subarray(offset, offset + 1316));
    expect(units.length).toBeGreaterThan(0);
    expect(units.every((unit) => unit.codec === 'h264' && !unit.broken)).toBe(true);
    const first = describeUnit(units[0]!);
    expect(first.codec).toMatch(/^avc1\.[0-9a-f]{6}$/);
  });

  it('drops a unit that lost a packet', () => {
    const units: VideoUnit[] = [];
    const demuxer = new TsDemuxer((unit) => units.push(unit));
    const ts = new Uint8Array(readFileSync(new URL('./fixtures/h264-720p.m2ts', import.meta.url)));
    // Every tenth TS packet is lost.
    for (let offset = 0; offset < ts.length; offset += 188) if ((offset / 188) % 10 !== 9) demuxer.push(ts.subarray(offset, offset + 188));
    expect(units.some((unit) => unit.broken)).toBe(true);
  });

  it('rebuilds a JPEG from RTP/JPEG packets with in-band tables', () => {
    const frames: Uint8Array[] = [];
    const assembler = new RtpJpegAssembler((jpeg) => frames.push(jpeg));
    const rtp = (marker: boolean, seq: number) => [0x80, (marker ? 0x80 : 0) | 26, 0, seq, 0, 0, 0, 7, 0, 0, 0, 1];
    const tables = new Array<number>(128).fill(1);
    const first = [...rtp(false, 1), 0, 0, 0, 0, 1, 255, 40, 30, 0, 0, 0, 128, ...tables, 0xaa, 0xbb];
    const second = [...rtp(true, 2), 0, 0, 0, 2, 1, 255, 40, 30, 0xcc];
    assembler.push(Uint8Array.from(first));
    assembler.push(Uint8Array.from(second));
    expect(frames).toHaveLength(1);
    const jpeg = frames[0]!;
    expect([jpeg[0], jpeg[1], jpeg.at(-2), jpeg.at(-1)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(Array.from(jpeg.subarray(-5, -2))).toEqual([0xaa, 0xbb, 0xcc]);
  });
});
