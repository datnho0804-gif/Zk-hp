import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  fitSurfaceModel, machineAnchor, matchesSelection, recognizeSize, recognizeSurface, shapeVector, surfaceVector,
  SIZE_GRADES, SURFACE_GRADES, X600_ANCHOR, type CashewLibrary, type SizeCode,
} from './cashewGrades';

const lib = JSON.parse(fs.readFileSync(new URL('../data/cashewLibrary.json', import.meta.url), 'utf8')) as CashewLibrary;
const model = fitSurfaceModel(lib.surface);

function ellipse(color: [number, number, number], rx = 24, ry = 14, spot?: [number, number, number]) {
  const width = 80, height = 60;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const pixels: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    const inside = ((x - 40) / rx) ** 2 + ((y - 30) / ry) ** 2 <= 1;
    const c = inside ? (spot && (x - 46) ** 2 + (y - 30) ** 2 < 36 ? spot : color) : [33, 65, 150];
    const shade = inside ? 1 - 0.25 * (((x - 40) / rx) ** 2 + ((y - 30) / ry) ** 2) : 1;
    rgba.set([c[0] * shade, c[1] * shade, c[2] * shade, 255], p * 4);
    if (inside) pixels.push(p);
  }
  return { rgba, width, pixels };
}

/** Vật giả có bề ngang khung xoay là `side` điểm ảnh. */
function sized(side: number) {
  const { pixels } = ellipse([200, 160, 110]);
  return {
    pixelIndices: pixels,
    features: { solidity: 0.78 },
    obb: [[0, 0], [side * 2, 0], [side * 2, side], [0, side]],
  } as unknown as Parameters<typeof recognizeSize>[0];
}

test('Thư viện có mẫu cho mọi loại và mọi loại đều có ảnh', () => {
  for (const g of SURFACE_GRADES) assert.ok(lib.surface.some((s) => s.code === g.code), g.code);
  for (const g of [...SURFACE_GRADES, ...SIZE_GRADES]) {
    assert.ok(fs.existsSync(new URL(`../assets/cashew/${g.code}.jpg`, import.meta.url)), g.code);
  }
});

test('Bỏ từng hạt mẫu ra rồi nhận lại: đúng ít nhất một nửa trong 10 loại', () => {
  let ok = 0;
  lib.surface.forEach((s, i) => {
    const rest = { ...lib, surface: lib.surface.filter((_, j) => j !== i) };
    if (recognizeSurface(s.v, rest, fitSurfaceModel(rest.surface), [], lib.anchor).code === s.code) ok++;
  });
  assert.ok(ok / lib.surface.length >= 0.5, `${ok}/${lib.surface.length}`);
});

test('Đá xám và nhựa trắng bị loại, vật màu hạt điều thì không', () => {
  const run = (c: [number, number, number]) => {
    const k = ellipse(c);
    return recognizeSurface(surfaceVector(k.rgba, k.width, k.pixels), lib, model, [], X600_ANCHOR).code;
  };
  assert.equal(run([120, 125, 130]), null);
  assert.equal(run([235, 236, 240]), null);
  assert.notEqual(run([200, 166, 110]), null);
});

test('Dạy một hạt là "Vật khác" thì hạt giống nó không còn được chọn', () => {
  const k = ellipse([200, 166, 110], 24, 14, [90, 40, 25]);
  const v = surfaceVector(k.rgba, k.width, k.pixels);
  const r = recognizeSurface(v, lib, model, [{ id: 'a', code: 'KHAC', v }], X600_ANCHOR);
  assert.equal(r.code, 'KHAC');
  assert.equal(matchesSelection({ surface: r.code, surfaceConfidence: 1, size: null, widthMm: null }, new Set(), new Set()), false);
});

test('Cỡ hạt theo lỗ sàng trong tài liệu, không đoán khi chưa có tỉ lệ', () => {
  const size = (mm: number) => recognizeSize(sized(20), 80, lib, mm / 20).size;
  assert.equal(size(1.6), null);
  assert.equal(size(1.75), 'BB');
  assert.equal(size(2.85), 'SP');
  assert.ok((['W', 'WS', 'B', 'LP'] as (SizeCode | null)[]).includes(size(4.8)));
  assert.equal(recognizeSize(sized(20), 80, lib, null).size, null);
});

test('Hạt cong có bao lồi rỗng hơn hạt bầu', () => {
  const { pixels, width } = ellipse([200, 160, 110]);
  const cut = pixels.filter((p) => ((p % width) - 40) ** 2 + (Math.floor(p / width) - 44) ** 2 > 200);
  const f = { features: { solidity: 0.78 } } as Parameters<typeof shapeVector>[0];
  assert.ok(shapeVector({ ...f, pixelIndices: pixels }, width)[0] > 0.93);
  assert.ok(shapeVector({ ...f, pixelIndices: cut }, width)[0] < 0.9);
});

test('Màu mốc của máy lấy theo mẫu Tốt khi có từ 10 mẫu', () => {
  assert.deepEqual(machineAnchor([[200, 160, 100]]), X600_ANCHOR);
  const a = machineAnchor(Array.from({ length: 10 }, () => [199, 159, 99] as [number, number, number]));
  assert.ok(Math.abs(a[0] - Math.log(2)) < 1e-9);
});
