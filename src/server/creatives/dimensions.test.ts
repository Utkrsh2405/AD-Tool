import { test } from "node:test";
import assert from "node:assert/strict";
import { aspectInfo, detectMedia } from "./dimensions";

function png(w: number, h: number): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a", "hex").copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}

function jpeg(w: number, h: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.alloc(19);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]), app0.subarray(6), sof, Buffer.alloc(8)]);
}

function box(type: string, payload: Buffer): Buffer {
  const b = Buffer.alloc(8 + payload.length);
  b.writeUInt32BE(b.length, 0);
  b.write(type, 4, "ascii");
  payload.copy(b, 8);
  return b;
}

function mp4(w: number, h: number, durSec: number): Buffer {
  const ftyp = box("ftyp", Buffer.from("isom0000isom", "ascii"));
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(durSec * 1000, 16);
  const tkhd = Buffer.alloc(84);
  tkhd.writeUInt32BE(w * 65536, 76);
  tkhd.writeUInt32BE(h * 65536, 80);
  const moov = box("moov", Buffer.concat([box("mvhd", mvhd), box("trak", box("tkhd", tkhd))]));
  return Buffer.concat([ftyp, moov]);
}

test("png dimensions", () => {
  const d = detectMedia(png(1080, 1350));
  assert.deepEqual([d?.kind, d?.mime, d?.width, d?.height], ["IMAGE", "image/png", 1080, 1350]);
});

test("jpeg dimensions", () => {
  const d = detectMedia(jpeg(1200, 628));
  assert.deepEqual([d?.mime, d?.width, d?.height], ["image/jpeg", 1200, 628]);
});

test("mp4 dimensions and duration", () => {
  const d = detectMedia(mp4(1080, 1920, 15));
  assert.deepEqual([d?.kind, d?.width, d?.height, d?.durationSec], ["VIDEO", 1080, 1920, 15]);
});

test("rejects unknown / spoofed content", () => {
  assert.equal(detectMedia(Buffer.from("<html><script>alert(1)</script></html>")), null);
  assert.equal(detectMedia(Buffer.alloc(4)), null);
});

test("aspect ratio hints", () => {
  assert.deepEqual(aspectInfo(1080, 1080), { label: "1:1", exact: true });
  assert.deepEqual(aspectInfo(1080, 1350), { label: "4:5", exact: true });
  assert.deepEqual(aspectInfo(1080, 1920), { label: "9:16", exact: true });
  assert.equal(aspectInfo(1200, 628)?.label, "1.91:1");
  assert.equal(aspectInfo(1000, 700)?.exact, false);
  assert.equal(aspectInfo(null, 10), null);
});
