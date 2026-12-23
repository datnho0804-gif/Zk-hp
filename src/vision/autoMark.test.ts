import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSyntheticX600Frame, renderSeedObject } from './x600Generator';
import { autoLearnBackgroundModel, detectSideRails, learnBackgroundModel } from './backgroundModel';
import { segmentImage } from './segmentation';
import {
  autoMarkFrame,
  findBoxesHitByRegion,
  findEmptyBoxIds,
  splitMultiSeedBoxes,
} from './autoMark';
import { parseBackgroundRoiIni, serializeBackgroundRoiIni } from './importAnnotations';
import { MANUFACTURER_LIMITS, type AnnotationBox } from './types';

const rand = () => 0.5;

function withEdgeSeeds() {
  const f = generateSyntheticX600Frame('frame1');
  // Hạt bị cắt ở mép trên và mép dưới (băng tải chạy dọc).
  renderSeedObject(f.rgba, f.width, f.height, { kind: 'good', label: 'Tot', cx: 1240, cy: 6, rx: 25, ry: 14.5, angleRad: 0.2 }, rand);
  renderSeedObject(f.rgba, f.width, f.height, { kind: 'good', label: 'Tot', cx: 800, cy: f.height - 5, rx: 25, ry: 14.5, angleRad: -0.3 }, rand);
  return f;
}

test('Học nền tự động: tìm thành băng tải phải và tách hạt như Khung Nền vẽ tay', () => {
  const frames = ['frame1', 'frame2', 'goodBatch'].map((p) =>
    generateSyntheticX600Frame(p as 'frame1' | 'frame2' | 'goodBatch'),
  );
  const rails = detectSideRails(frames);
  assert.equal(rails.length, 1, `Expected 1 rail, got ${JSON.stringify(rails)}`);
  assert.ok(rails[0][0] >= 1955 && rails[0][0] <= 1966, `Rail start ${rails[0][0]}`);
  assert.equal(rails[0][1], 2047);

  const auto = autoLearnBackgroundModel(frames);
  assert.equal(auto.autoLearnedFrames, 3);
  const f1 = frames[0];
  const seg = segmentImage(f1.rgba, f1.width, f1.height, auto, { ignoreEdge: true });
  assert.ok(seg.beltForegroundPercent < 0.1, `Belt noise ${seg.beltForegroundPercent}%`);
  // 21 tốt + 2 dính nhau (tách 2) + 6 lỗi = 29, cộng hạt nằm sát thành băng tải: phần nằm trên
  // băng vẫn được đánh dấu (như nhãn thật có truncated=1), còn thành băng tải không bao giờ thành khung.
  assert.equal(seg.candidates.length, 30, `got ${seg.candidates.length}`);
  assert.ok(seg.candidates.every((c) => c.rect.x + c.rect.w <= rails[0][0] + 1));
  assert.equal(seg.rejected.filter((r) => r.rejectedReason === 'edge').length, 0);

  const round = parseBackgroundRoiIni(serializeBackgroundRoiIni(auto));
  assert.deepEqual(round?.ignoreXRanges, auto.ignoreXRanges);
});

test('Hạt chạm mép trên/dưới được đánh dấu; chế độ cũ "all" vẫn bỏ', () => {
  const f = withEdgeSeeds();
  const manual = learnBackgroundModel(f.rgba, f.width, f.height, { x: 24, y: 40, w: 160, h: 280 }, 14);
  const sides = segmentImage(f.rgba, f.width, f.height, manual, { ignoreEdge: true });
  const all = segmentImage(f.rgba, f.width, f.height, manual, { ignoreEdge: true, edgeMode: 'all' });
  assert.equal(sides.candidates.length, 31, `sides got ${sides.candidates.length}`);
  assert.equal(all.candidates.length, 29, `all got ${all.candidates.length}`);

  const res = autoMarkFrame(f, manual, [], 'Tot', true);
  assert.equal(res.newBoxes.length, 31);
  assert.equal(res.topBottomMarked, 2);
  assert.ok(res.newBoxes.every((b) => b.obb && b.source === 'auto'));

  // Chạy lại không tạo trùng.
  const again = autoMarkFrame(f, manual, res.newBoxes, 'Tot', true);
  assert.equal(again.newBoxes.length, 0);
  assert.equal(again.skippedExisting, 31);
});

test('Tách khung ôm nhiều hạt, xóa khung trống và xóa nhanh theo vùng', () => {
  const f = generateSyntheticX600Frame('frame1');
  const bg = learnBackgroundModel(f.rgba, f.width, f.height, { x: 24, y: 40, w: 160, h: 280 }, 14);
  const big: AnnotationBox = {
    id: 'big',
    label: 'phế',
    rect: { x: 260, y: 60, w: 340, h: 60 }, // ôm 3 hạt hàng trên (x ≈ 280, 430, 575)
    source: 'manual',
  };
  const single: AnnotationBox = { id: 'one', label: 'Tot', rect: { x: 700, y: 60, w: 55, h: 55 }, source: 'manual' };
  const empty: AnnotationBox = { id: 'empty', label: 'Tot', rect: { x: 40, y: 60, w: 60, h: 60 }, source: 'manual' };

  const split = splitMultiSeedBoxes(f, bg, [big, single, empty]);
  assert.equal(split.splitBoxes, 1);
  assert.equal(split.createdBoxes, 3);
  assert.equal(split.boxes.length, 5);
  assert.ok(split.boxes.filter((b) => b.source === 'split').every((b) => b.label === 'phế'));

  assert.deepEqual(findEmptyBoxIds(f, bg, [big, single, empty]), ['empty']);

  assert.deepEqual(findBoxesHitByRegion([big, single, empty], { x: 720, y: 80, w: 0, h: 0 }), ['one']);
  assert.deepEqual(findBoxesHitByRegion([big, single, empty], { x: 0, y: 0, w: 300, h: 100 }).sort(), ['big', 'empty']);
  assert.deepEqual(findBoxesHitByRegion([big, single, empty], { x: 1900, y: 300, w: 1, h: 1 }), []);
});

test('Hạt phế: chỉ đánh dấu tạp chất, hạt điều được bỏ qua mà không cần dạy trước', () => {
  const frames = (['frame1', 'frame2', 'goodBatch'] as const).map((p) => generateSyntheticX600Frame(p));
  const bg = autoLearnBackgroundModel(frames);
  const all = frames.map((f) => autoMarkFrame(f, bg, [], 'phế', false));
  const foreign = frames.map((f) => autoMarkFrame(f, bg, [], 'phế', false, { onlyForeign: true }));

  assert.deepEqual(foreign.map((r) => r.newBoxes.length), [1, 1, 0]);
  foreign.forEach((r, i) => {
    assert.equal(r.newBoxes.length + r.skippedCashew, all[i].newBoxes.length);
    assert.ok(r.newBoxes.every((b) => b.label === 'phế'));
  });
  // Chế độ hạt tốt giữ nguyên: mọi hạt đều có khung.
  assert.ok(all.every((r) => r.skippedCashew === 0 && r.newBoxes.length === r.candidates));
});

test('Vật dài cong chỉ có một khung; bỏ "Vật dài chỉ một khung" thì cắt theo Cao tối đa', () => {
  const f = generateSyntheticX600Frame('frame1');
  // Sợi dây xanh lá cong hình cung, cao khoảng 300 px, hai đầu dày 23 px, thon còn 12 px ở giữa.
  const img = { rgba: new Uint8ClampedArray(f.width * f.height * 4), width: f.width, height: f.height };
  for (let i = 0; i < img.rgba.length; i += 4) img.rgba.set([30, 60, 145, 255], i);
  for (let t = 0; t <= 1; t += 0.001) {
    const cy = 50 + 300 * t, cx = 700 - 90 * Math.sin(Math.PI * t), r = 11.5 - 5.5 * Math.sin(Math.PI * t) + 0.8 * Math.sin(40 * t);
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) img.rgba.set([20, 110, 50, 255], (y * img.width + x) * 4);
    }
  }
  const belt = autoLearnBackgroundModel([img]);
  const one = autoMarkFrame(img, belt, [], 'phế', false).newBoxes;
  assert.equal(one.length, 1);
  assert.ok(one[0].rect.h > 300);

  const cut = autoMarkFrame(img, belt, [], 'phế', false, { limits: { keepLong: false } }).newBoxes;
  assert.equal(cut.length, 2);
  assert.ok(cut.every((b) => b.rect.h <= 160));
});

test('Giới hạn mặc định theo nhà sản xuất: DT 250-100000, mép 10 px, tối đa 1024×160', () => {
  assert.deepEqual(MANUFACTURER_LIMITS, {
    minArea: 250, maxArea: 100000, minWidth: 10, minHeight: 10, maxWidth: 1024, maxHeight: 160, keepLong: true,
  });
});
