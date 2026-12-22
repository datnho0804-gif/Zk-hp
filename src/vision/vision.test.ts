import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSyntheticX600Frame } from './x600Generator';
import { learnBackgroundModel } from './backgroundModel';
import { computeIoU, segmentImage } from './segmentation';
import { calibrateGoodSampleModel, runAnomalyDetection } from './anomalyDetector';
import { formatAnnotationOutput } from './exportFormats';
import {
  addFeaturePoint,
  computeDatasetStatistics,
  getBoxCorners,
  moveBoxClamped,
  pointInBox,
  resizeBoxCorner,
  rotateBox,
} from './boxOperations';
import { pixelToSvmFeature, SvmColorClassifier } from './svmClassifier';
import {
  applyMorphology,
  previewBackgroundAndMorphology,
  runColorShapeSimulation,
  runSvmSimulation,
} from './simulationEngine';
import { DEFAULT_SIMULATION_PARAMS } from './types';
import type { AnnotationBox, GoodSample, ImageFrame } from './types';

test('Khung Nền 6-channel suppresses conveyor holes across Frame 1 and unseen Frame 2', () => {
  const f1 = generateSyntheticX600Frame('frame1');
  const f2 = generateSyntheticX600Frame('frame2');

  // Empty belt zone on left (includes regular 22px perforation holes, avoids seeds & right rail)
  const bgModel = learnBackgroundModel(f1.rgba, f1.width, f1.height, {
    x: 24,
    y: 40,
    w: 160,
    h: 280,
  }, 14, f1.id);

  assert.throws(() => {
    learnBackgroundModel(f1.rgba, f1.width, f1.height, { x: 10, y: 10, w: 5, h: 5 }, 14);
  });

  const segLegacy = segmentImage(f1.rgba, f1.width, f1.height, null, { ignoreEdge: true });
  const segF1 = segmentImage(f1.rgba, f1.width, f1.height, bgModel, { ignoreEdge: true });
  const segF2 = segmentImage(f2.rgba, f2.width, f2.height, bgModel, { ignoreEdge: true });

  // Khung Nền belt foreground noise should be near zero (< 0.1%) and vastly lower than legacy
  assert.ok(segF1.beltForegroundPercent < 0.1, `Expected <0.1%, got ${segF1.beltForegroundPercent}%`);
  assert.ok(segF2.beltForegroundPercent < 0.1, `Expected <0.1%, got ${segF2.beltForegroundPercent}%`);
  assert.ok(
    segLegacy.beltForegroundPercent > segF1.beltForegroundPercent,
    `Legacy (${segLegacy.beltForegroundPercent}%) should have more belt hole noise than Khung Nền (${segF1.beltForegroundPercent}%)`,
  );

  // 21 good + 2 touching (split into 2) + 6 defects = 29 non-edge candidates on both Frame 1 & Frame 2
  assert.equal(segF1.candidates.length, 29, `Frame 1 expected 29 separated objects, got ${segF1.candidates.length}`);
  assert.equal(segF2.candidates.length, 29, `Frame 2 expected 29 separated objects, got ${segF2.candidates.length}`);

  // Right rail + edge-touching kernel must be rejected
  assert.ok(segF1.rejected.some((r) => r.rejectedReason === 'edge'));
});

test('Anomaly detection with 20 good samples catches 6/6 defects and 0 good seeds on Frame 1 & Frame 2', () => {
  const f1 = generateSyntheticX600Frame('frame1');
  const f2 = generateSyntheticX600Frame('frame2');
  const goodBatch = generateSyntheticX600Frame('goodBatch');

  const bgModel = learnBackgroundModel(f1.rgba, f1.width, f1.height, {
    x: 24,
    y: 40,
    w: 160,
    h: 280,
  }, 14, f1.id);

  const segGood = segmentImage(goodBatch.rgba, goodBatch.width, goodBatch.height, bgModel, {
    ignoreEdge: true,
  });
  assert.ok(segGood.candidates.length >= 20, `Expected >=20 good candidates, got ${segGood.candidates.length}`);

  const goodSamples: GoodSample[] = segGood.candidates.slice(0, 20).map((c, idx) => ({
    id: `good-${idx + 1}`,
    index: idx + 1,
    imageId: goodBatch.id,
    rect: c.rect,
    centroid: c.centroid,
    features: c.features,
  }));

  const stats = calibrateGoodSampleModel(goodSamples);
  assert.ok(stats !== null);
  assert.ok(stats.autoThreshold >= 3.0, `LOO auto threshold must be >= 3.0, got ${stats.autoThreshold}`);

  for (const frame of [f1, f2]) {
    const res = runAnomalyDetection({
      imageId: frame.id,
      rgba: frame.rgba,
      width: frame.width,
      height: frame.height,
      bgModel,
      goodSamples,
      existingBoxes: [],
      defectLabel: '1_tap_chat',
      useObb: true,
      ignoreEdge: true,
      thresholdMode: 'auto',
      manualSigma: 4.5,
    });

    const trueDefects = frame.groundTruth.filter((g) =>
      ['black_spot', 'broken', 'stone', 'discolored'].includes(g.kind),
    );
    const trueGoods = frame.groundTruth.filter((g) => g.kind === 'good' || g.kind === 'touching');

    // Every single one of the 6 defects must be matched by a detected box
    for (const def of trueDefects) {
      const matched = res.newBoxes.some((b) => {
        const bx = b.rect.x + b.rect.w / 2;
        const by = b.rect.y + b.rect.h / 2;
        return Math.hypot(bx - def.cx, by - def.cy) < 30;
      });
      assert.ok(matched, `${frame.name}: missed defect ${def.kind} at (${def.cx}, ${def.cy})`);
    }

    // Zero good seeds falsely boxed
    for (const good of trueGoods) {
      const falselyBoxed = res.newBoxes.some((b) => {
        const bx = b.rect.x + b.rect.w / 2;
        const by = b.rect.y + b.rect.h / 2;
        return Math.hypot(bx - good.cx, by - good.cy) < 22;
      });
      assert.equal(falselyBoxed, false, `${frame.name}: good seed falsely boxed at (${good.cx}, ${good.cy})`);
    }

    assert.equal(res.newBoxes.length, 6, `${frame.name}: expected exactly 6 defect boxes, got ${res.newBoxes.length}`);
    assert.ok(res.newBoxes.every((b) => b.label === '1_tap_chat' && b.obb && (b.reasons?.length ?? 0) >= 1));
  }
});

test('Export formats produce valid PascalVOC XML (with difficult & XY points), YOLO, YOLO-OBB, and CreateML JSON', () => {
  const frame: ImageFrame = {
    id: 'test-1',
    name: 'X600_test.png',
    width: 2048,
    height: 416,
    isSynthetic: true,
    verified: true,
    dirty: false,
    boxes: [
      {
        id: 'b1',
        label: '1_tap_chat',
        rect: { x: 400, y: 100, w: 60, h: 40 },
        obb: [
          [400, 100],
          [460, 100],
          [460, 140],
          [400, 140],
        ],
        difficult: true,
        featurePoints: [[425, 118]],
        source: 'anomaly',
      },
    ],
  };
  const classes = ['Tot', 'Loi', 'TapChat', '1_tap_chat'];

  const voc = formatAnnotationOutput(frame, 'PascalVOC', classes);
  assert.ok(voc.content.includes('<name>1_tap_chat</name>'));
  assert.ok(voc.content.includes('<xmin>400</xmin>'));
  assert.ok(voc.content.includes('<difficult>1</difficult>'));
  assert.ok(voc.content.includes('<xypoint>') && voc.content.includes('<x>425</x>'));

  const yolo = formatAnnotationOutput(frame, 'YOLO', classes);
  assert.ok(yolo.content.startsWith('3 '));
  assert.equal(yolo.content.split(' ').length, 5);

  const obb = formatAnnotationOutput(frame, 'YOLO-OBB', classes);
  assert.ok(obb.content.startsWith('3 '));
  assert.equal(obb.content.split(' ').length, 9);

  const createMl = formatAnnotationOutput(frame, 'CreateML', classes);
  const parsed = JSON.parse(createMl.content);
  assert.equal(parsed[0].image, 'X600_test.png');
  assert.equal(parsed[0].annotations[0].label, '1_tap_chat');

  // Verify IoU helper
  assert.equal(computeIoU({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }), 1);
  assert.equal(computeIoU({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 10, h: 10 }), 0);
});

test('boxOperations: move, OBB corner resize anchors opposite corner, rotate, XY points & statistics', () => {
  const baseBox: AnnotationBox = {
    id: 'b-op',
    label: 'Loi',
    rect: { x: 100, y: 100, w: 80, h: 40 },
    source: 'manual',
  };

  // Move clamped inside bounds
  const moved = moveBoxClamped(baseBox, -150, 20, 500, 300);
  assert.equal(moved.rect.x, 0);
  assert.equal(moved.rect.y, 120);

  // Rotate + OBB opposite-corner anchoring (fixes C# CanvasControl.cs:743 bug)
  const rotated = rotateBox(baseBox, 30);
  assert.ok(rotated.obb && Math.abs((rotated.angleDeg ?? 0) - 30) < 0.2);
  const origCorners = getBoxCorners(rotated);
  const anchorCorner2 = origCorners[2]; // opposite to corner 0 (TL)

  const resized = resizeBoxCorner(rotated, 0, origCorners[0][0] - 20, origCorners[0][1] - 10, 800, 400);
  const nextCorners = getBoxCorners(resized);
  const anchorDrift = Math.hypot(
    nextCorners[2][0] - anchorCorner2[0],
    nextCorners[2][1] - anchorCorner2[1],
  );
  assert.ok(anchorDrift < 0.5, `Opposite corner must stay anchored (drift=${anchorDrift})`);

  // Point-in-box check
  assert.equal(pointInBox(140, 120, baseBox), true);
  assert.equal(pointInBox(10, 10, baseBox), false);

  // XY feature points: dedup & maxPoints limit
  const r1 = addFeaturePoint(baseBox, 120, 115, 2);
  assert.equal(r1.ok, true);
  if (r1.ok) {
    const dup = addFeaturePoint(r1.box, 121, 115, 2);
    assert.equal(dup.ok, false);
    const r2 = addFeaturePoint(r1.box, 150, 125, 2);
    assert.equal(r2.ok, true);
    if (r2.ok) {
      const r3 = addFeaturePoint(r2.box, 160, 125, 2);
      assert.equal(r3.ok, false);
    }
  }

  // Dataset statistics
  const stats = computeDatasetStatistics([
    { boxes: [baseBox, { ...baseBox, id: 'b2', label: 'Tot' }] },
    { boxes: [] },
  ]);
  assert.equal(stats.totalImages, 2);
  assert.equal(stats.labeledImages, 1);
  assert.equal(stats.totalBoxes, 2);
  assert.equal(stats.rows.length, 2);
});

test('SVM classifier & SimulationEngine honor Khung Nền, Morphology, and separate defects', () => {
  // Pure SVM separation test: warm amber good kernel vs dark stone/black spot
  const svm = new SvmColorClassifier();
  const goodFeats = [
    pixelToSvmFeature(198, 152, 74),
    pixelToSvmFeature(205, 158, 79),
    pixelToSvmFeature(190, 146, 70),
    pixelToSvmFeature(210, 162, 82),
  ];
  const badFeats = [
    pixelToSvmFeature(48, 42, 38),
    pixelToSvmFeature(55, 48, 42),
    pixelToSvmFeature(36, 32, 30),
    pixelToSvmFeature(62, 54, 48),
  ];
  svm.train(goodFeats, badFeats, 2.5);
  assert.equal(svm.isTrained, true);
  assert.ok(svm.score(pixelToSvmFeature(42, 38, 34)) > 0, 'Dark defect must score > 0');
  assert.ok(svm.score(pixelToSvmFeature(200, 154, 76)) < 0, 'Amber good kernel must score < 0');

  // Simulation engine with real synthetic X600 frame + Khung Nền
  const f1 = generateSyntheticX600Frame('frame1');
  const bgModel = learnBackgroundModel(f1.rgba, f1.width, f1.height, {
    x: 24,
    y: 40,
    w: 160,
    h: 280,
  }, 14, f1.id);

  const simOut = runColorShapeSimulation(
    f1.rgba,
    f1.width,
    f1.height,
    bgModel,
    {
      ...DEFAULT_SIMULATION_PARAMS,
      useBgRoi: true,
      grayEnabled: true,
      graySelectDark: true,
      grayThreshold: 95,
      grayMinSpot: 20,
    },
    'Loi',
  );
  assert.equal(simOut.totalObjects, 29);
  assert.ok(simOut.badBoxes.length >= 3, `Expected >= 3 dark-spot/stone defects, got ${simOut.badBoxes.length}`);

  // Background + Morphology preview
  const morphPreview = previewBackgroundAndMorphology(f1.rgba, f1.width, f1.height, bgModel, {
    ...DEFAULT_SIMULATION_PARAMS,
    useBgRoi: true,
    morphMode: 'open',
    morphRadius: 1,
  });
  assert.ok(morphPreview.foregroundPercent > 2 && morphPreview.foregroundPercent < 25);

  // Morphology helper smoke test
  const smallMask = new Uint8Array(25);
  smallMask[12] = 1; // single isolated pixel
  const opened = applyMorphology(smallMask, 5, 5, 'open', 1);
  assert.equal(opened[12], 0, 'Open morphology removes single-pixel noise');

  // Full SVM simulation on X600 frame using ground-truth good vs stone/black_spot points
  const goodGt = f1.groundTruth.filter((g) => g.kind === 'good').slice(0, 4);
  const badGt = f1.groundTruth.filter((g) => g.kind === 'stone' || g.kind === 'black_spot');
  const svmOut = runSvmSimulation(
    f1.rgba,
    f1.width,
    f1.height,
    bgModel,
    goodGt.map((g) => ({ x: g.cx, y: g.cy })),
    badGt.map((g) => ({ x: g.cx, y: g.cy })),
    0,
    25,
    '1_tap_chat',
  );
  assert.ok(svmOut.badBoxes.length >= 2, `SVM simulation should catch dark defects, got ${svmOut.badBoxes.length}`);
});

test('Bidirectional PC folder import parses PascalVOC, YOLO 5-col, YOLO-OBB 9-col, CreateML & simulation.ini', async () => {
  const {
    parseAnnotationByFilename,
    parseBackgroundRoiIni,
    serializeBackgroundRoiIni,
  } = await import('./importAnnotations');

  const classes = ['Tot', 'Loi', 'TapChat', '1_tap_chat'];
  const frame: ImageFrame = {
    id: 'rt-1',
    name: 'X600_batch_01.png',
    width: 2048,
    height: 416,
    isSynthetic: true,
    verified: true,
    dirty: false,
    boxes: [
      {
        id: 'b-rt-1',
        label: '1_tap_chat',
        rect: { x: 410, y: 120, w: 64, h: 42 },
        obb: [
          [410, 120],
          [474, 120],
          [474, 162],
          [410, 162],
        ],
        difficult: true,
        featurePoints: [[432, 140], [450, 148]],
        source: 'anomaly',
      },
    ],
  };

  // PascalVOC round-trip
  const vocOut = formatAnnotationOutput(frame, 'PascalVOC', classes);
  const vocParsed = parseAnnotationByFilename('X600_batch_01.xml', vocOut.content, frame.width, frame.height, classes);
  assert.equal(vocParsed.detectedFormat, 'PascalVOC');
  assert.equal(vocParsed.verified, true);
  assert.equal(vocParsed.boxes.length, 1);
  assert.equal(vocParsed.boxes[0].label, '1_tap_chat');
  assert.equal(vocParsed.boxes[0].difficult, true);
  assert.equal(vocParsed.boxes[0].featurePoints?.length, 2);
  assert.equal(vocParsed.boxes[0].rect.x, 410);

  // YOLO 5-column round-trip
  const yoloOut = formatAnnotationOutput(frame, 'YOLO', classes);
  const yoloParsed = parseAnnotationByFilename('X600_batch_01.txt', yoloOut.content, frame.width, frame.height, classes);
  assert.equal(yoloParsed.detectedFormat, 'YOLO');
  assert.equal(yoloParsed.boxes.length, 1);
  assert.equal(yoloParsed.boxes[0].label, '1_tap_chat');
  assert.ok(Math.abs(yoloParsed.boxes[0].rect.x - 410) <= 1);

  // YOLO-OBB 9-column auto-detection round-trip (fixes C# P0-2 drop bug)
  const obbOut = formatAnnotationOutput(frame, 'YOLO-OBB', classes);
  const obbParsed = parseAnnotationByFilename('X600_batch_01_obb.txt', obbOut.content, frame.width, frame.height, classes);
  assert.equal(obbParsed.detectedFormat, 'YOLO-OBB');
  assert.equal(obbParsed.boxes.length, 1);
  assert.ok(obbParsed.boxes[0].obb && obbParsed.boxes[0].obb.length === 4);
  assert.equal(obbParsed.boxes[0].label, '1_tap_chat');

  // CreateML JSON round-trip
  const cmlOut = formatAnnotationOutput(frame, 'CreateML', classes);
  const cmlParsed = parseAnnotationByFilename('X600_batch_01.json', cmlOut.content, frame.width, frame.height, classes, frame.name);
  assert.equal(cmlParsed.detectedFormat, 'CreateML');
  assert.equal(cmlParsed.boxes.length, 1);
  assert.equal(cmlParsed.boxes[0].label, '1_tap_chat');

  // simulation.ini [BackgroundRoi] round-trip
  const f1 = generateSyntheticX600Frame('frame1');
  const bgModel = learnBackgroundModel(f1.rgba, f1.width, f1.height, { x: 24, y: 40, w: 160, h: 280 }, 16, f1.id);
  const iniText = serializeBackgroundRoiIni(bgModel);
  const bgParsed = parseBackgroundRoiIni(iniText);
  assert.ok(bgParsed !== null);
  assert.equal(bgParsed.margin, 16);
  assert.equal(bgParsed.roi.w, 160);
  assert.equal(bgParsed.channels.r.min, bgModel.channels.r.min);
  assert.equal(bgParsed.channels.gr.max, bgModel.channels.gr.max);
});



test('Mẫu lạ so màu: hạt cùng hình dạng nhưng khác màu bị điểm cao, hạt cùng màu thì không', async () => {
  const { fitColorModel, colorDistance, scoreFeatureVector } = await import('./anomalyDetector');
  const base = { area: 1000, aspectRatio: 1.5, solidity: 0.95, absorption: 40, darkSpotMax: 20, colorShift: 5, intensityStd: 8 };
  const samples = Array.from({ length: 20 }, (_, i) => ({
    ...base,
    meanColor: [180 + (i % 5) * 2, 150 + (i % 4) * 2, 110 + (i % 3) * 2] as [number, number, number],
  }));
  const model = fitColorModel(samples);
  assert.ok(model, 'cần mô hình màu khi có ≥5 mẫu');
  assert.ok(colorDistance([184, 153, 112], model!) < 2, 'màu giống hạt Tốt phải gần');
  assert.ok(colorDistance([120, 140, 160], model!) > 6, 'màu khác (xanh xám) phải xa');
  const means = { ...base };
  const stds = { area: 100, aspectRatio: 0.2, solidity: 0.02, absorption: 5, darkSpotMax: 5, colorShift: 2, intensityStd: 2 };
  const odd = scoreFeatureVector({ ...base, meanColor: [120, 140, 160] }, means, stds, model);
  assert.ok(odd.score > 6 && odd.reasons.some((r) => r.includes('Màu')), `điểm ${odd.score}`);
  const ok = scoreFeatureVector({ ...base, meanColor: [184, 153, 112] }, means, stds, model);
  assert.ok(ok.score < 2, `điểm ${ok.score}`);
});
