export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const val = max;
  const sat = max === 0 ? 0 : Math.round((d * 255) / max);
  if (d === 0) return [0, sat, val];
  let hf = 0;
  if (max === r) hf = 60 * (((g - b) / d) % 6);
  else if (max === g) hf = 60 * ((b - r) / d + 2);
  else hf = 60 * ((r - g) / d + 4);
  if (hf < 0) hf += 360;
  return [Math.round(hf) % 360, sat, val];
}

export function pixelToSvmFeature(r: number, g: number, b: number): number[] {
  const [h, s, v] = rgbToHsv(r, g, b);
  return [r / 255, g / 255, b / 255, h / 360, s / 255, v / 255];
}

/**
 * Pure TypeScript RBF-Kernel SVM Classifier (SMO solver) ported faithfully from VisionCore.cs
 * for interactive "Phân loại thông minh AI SVM (Tô mẫu tốt / mẫu lỗi)".
 */
export class SvmColorClassifier {
  private supportVecs: number[][] = [];
  private alphasY: number[] = [];
  private bias = 0;
  private gamma = 2.5;

  get isTrained(): boolean {
    return this.supportVecs.length > 0;
  }

  get supportVectorCount(): number {
    return this.supportVecs.length;
  }

  private rbf(a: number[], b: number[]): number {
    let d = 0;
    for (let i = 0; i < a.length; i++) {
      const df = a[i] - b[i];
      d += df * df;
    }
    return Math.exp(-this.gamma * d);
  }

  train(goodSamples: number[][], badSamples: number[][], gamma = 2.5): void {
    this.gamma = gamma;
    this.supportVecs = [];
    this.alphasY = [];
    this.bias = 0;

    const X: number[][] = [];
    const Y: number[] = [];
    const stepG = Math.max(1, Math.floor(goodSamples.length / 160));
    const stepB = Math.max(1, Math.floor(badSamples.length / 160));
    for (let i = 0; i < goodSamples.length; i += stepG) {
      X.push(goodSamples[i]);
      Y.push(-1);
    }
    for (let i = 0; i < badSamples.length; i += stepB) {
      X.push(badSamples[i]);
      Y.push(1);
    }

    const n = X.length;
    if (n < 2) return;

    const K = new Float32Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        const k = this.rbf(X[i], X[j]);
        K[i * n + j] = k;
        K[j * n + i] = k;
      }
    }

    const alpha = new Float32Array(n);
    let b = 0;
    const C = 4.0;

    for (let pass = 0; pass < 16; pass++) {
      for (let i = 0; i < n; i++) {
        let fi = b;
        for (let k = 0; k < n; k++) {
          if (alpha[k] > 0) fi += alpha[k] * Y[k] * K[k * n + i];
        }
        const Ei = fi - Y[i];
        if ((Y[i] * Ei < -0.02 && alpha[i] < C) || (Y[i] * Ei > 0.02 && alpha[i] > 0)) {
          let j = (i + 7 + pass * 13) % n;
          if (j === i) j = (i + 1) % n;
          let fj = b;
          for (let k = 0; k < n; k++) {
            if (alpha[k] > 0) fj += alpha[k] * Y[k] * K[k * n + j];
          }
          const Ej = fj - Y[j];

          const aiOld = alpha[i];
          const ajOld = alpha[j];
          let L: number;
          let H: number;
          if (Y[i] !== Y[j]) {
            L = Math.max(0, ajOld - aiOld);
            H = Math.min(C, C + ajOld - aiOld);
          } else {
            L = Math.max(0, aiOld + ajOld - C);
            H = Math.min(C, aiOld + ajOld);
          }
          if (L >= H) continue;

          const eta = 2 * K[i * n + j] - K[i * n + i] - K[j * n + j];
          if (eta >= -1e-5) continue;

          let ajNew = ajOld - (Y[j] * (Ei - Ej)) / eta;
          if (ajNew > H) ajNew = H;
          else if (ajNew < L) ajNew = L;
          if (Math.abs(ajNew - ajOld) < 1e-4) continue;

          const aiNew = aiOld + Y[i] * Y[j] * (ajOld - ajNew);
          const b1 =
            b -
            Ei -
            Y[i] * (aiNew - aiOld) * K[i * n + i] -
            Y[j] * (ajNew - ajOld) * K[i * n + j];
          const b2 =
            b -
            Ej -
            Y[i] * (aiNew - aiOld) * K[i * n + j] -
            Y[j] * (ajNew - ajOld) * K[j * n + j];

          alpha[i] = aiNew;
          alpha[j] = ajNew;

          if (aiNew > 0 && aiNew < C) b = b1;
          else if (ajNew > 0 && ajNew < C) b = b2;
          else b = 0.5 * (b1 + b2);
        }
      }
    }

    this.bias = b;
    for (let i = 0; i < n; i++) {
      if (alpha[i] > 1e-4) {
        this.supportVecs.push(X[i]);
        this.alphasY.push(alpha[i] * Y[i]);
      }
    }
  }

  score(feat: number[]): number {
    let s = this.bias;
    for (let i = 0; i < this.supportVecs.length; i++) {
      s += this.alphasY[i] * this.rbf(this.supportVecs[i], feat);
    }
    return s;
  }
}
