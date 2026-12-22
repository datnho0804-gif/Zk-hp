import test from 'node:test';
import assert from 'node:assert/strict';
import { resampleRegion, sharpenForDisplay } from './displayEnhance';

function solid(w: number, h: number, v: number) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < a.length; i += 4) {
    a[i] = a[i + 1] = a[i + 2] = v;
    a[i + 3] = 255;
  }
  return a;
}

test('tăng nét không đổi ảnh phẳng và không sửa mảng gốc', () => {
  const src = solid(16, 8, 120);
  const copy = new Uint8ClampedArray(src);
  const out = sharpenForDisplay(src, 16, 8, 150);
  assert.deepEqual(out, copy);
  assert.deepEqual(src, copy);
});

test('tăng nét làm biên dốc hơn', () => {
  const w = 20;
  const h = 4;
  const src = solid(w, h, 80);
  for (let y = 0; y < h; y++) for (let x = 10; x < w; x++) src.fill(160, (y * w + x) * 4, (y * w + x) * 4 + 3);
  const out = sharpenForDisplay(src, w, h, 100);
  const at = (x: number) => out[(1 * w + x) * 4];
  assert.ok(at(9) < 80, `phía tối phải tối hơn: ${at(9)}`);
  assert.ok(at(10) > 160, `phía sáng phải sáng hơn: ${at(10)}`);
  assert.equal(at(2), 80);
});

test('lấy mẫu lại giữ nguyên màu phẳng khi phóng to và thu nhỏ', () => {
  const src = solid(32, 16, 200);
  for (const [dw, dh] of [
    [128, 64],
    [10, 5],
    [33, 17],
  ]) {
    const out = resampleRegion(src, 32, 16, 0, 0, 32, 16, dw, dh);
    for (let i = 0; i < out.length; i += 4) {
      assert.equal(out[i], 200);
      assert.equal(out[i + 3], 255);
    }
  }
});

test('lấy mẫu 1:1 trả lại đúng ảnh gốc', () => {
  const w = 12;
  const h = 6;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < src.length; i++) src[i] = (i * 37) % 256;
  const out = resampleRegion(src, w, h, 0, 0, w, h, w, h);
  assert.deepEqual(out, src);
});
