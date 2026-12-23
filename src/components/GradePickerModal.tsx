import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import libraryJson from '../data/cashewLibrary.json';
import type { AnnotationBox, BackgroundRoiModel, GoodSample, ImageFrame, SegmentedObject } from '../vision/types';
import { pickGoodSampleCandidates } from '../vision/autoMark';
import {
  fitSurfaceModel, machineAnchor, matchesSelection, recognizeSize, recognizeSurface, surfaceVector,
  SIZE_GRADES, SURFACE_GRADES,
  type CashewLibrary, type SizeCode, type SurfaceCode, type SurfaceVector, type TaughtCode, type TaughtSample,
} from '../vision/cashewGrades';

const library = libraryJson as unknown as CashewLibrary;
const surfaceModel = fitSurfaceModel(library.surface);

const PHOTOS = import.meta.glob('../assets/cashew/*.jpg', { eager: true, import: 'default' }) as Record<string, string>;
const photoOf = (code: string) => PHOTOS[`../assets/cashew/${code}.jpg`];

const STORE_KEY = 'hplabel_mau_hat_dieu';
/** Dừng quét khi đã có từng này hạt khớp, đủ cho bộ mẫu Tốt và lưới vẫn mượt. */
const MAX_MATCHES = 200;
const MAX_OTHERS = 200;

interface Store { surfaces: string[]; sizes: string[]; mmPerPx: number | null; taught: TaughtSample[] }

function loadStore(): Store {
  const empty: Store = { surfaces: ['HAT_TRANG'], sizes: [], mmPerPx: null, taught: [] };
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') };
  } catch {
    return empty;
  }
}

type LoadedFrame = ImageFrame & { rgba: Uint8ClampedArray };

interface Found {
  key: string;
  frame: LoadedFrame;
  cand: SegmentedObject;
  v: SurfaceVector;
  thumb: string;
  size: SizeCode | null;
  widthMm: number | null;
}

export interface GradePickerModalProps {
  open: boolean;
  activeFrame: ImageFrame | null;
  getFrames: () => ImageFrame[];
  ensureBgModel: () => BackgroundRoiModel | null;
  goodLabel: string;
  ignoreEdge: boolean;
  goodSamples: GoodSample[];
  selectedBox: AnnotationBox | null;
  makeThumb: (frame: LoadedFrame, cand: SegmentedObject) => string;
  onAdd: (picks: { frame: LoadedFrame; cand: SegmentedObject }[]) => void;
  onClose: () => void;
}

const nameOf = (code: TaughtCode | null) =>
  code === null || code === 'KHAC' ? 'Vật khác' : SURFACE_GRADES.find((g) => g.code === code)!.name;

const GradeCard: React.FC<{
  code: string; name: string; note: string; selected: boolean; disabled?: boolean; onToggle: () => void;
}> = ({ code, name, note, selected, disabled, onToggle }) => (
  <button
    type="button"
    aria-pressed={selected}
    disabled={disabled}
    onClick={onToggle}
    className={`relative flex flex-col justify-start text-left rounded-lg border-2 overflow-hidden bg-white dark:bg-slate-950 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0056b3] disabled:opacity-50 disabled:cursor-not-allowed ${
      selected ? 'border-[#059669]' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
    }`}
  >
    <img src={photoOf(code)} alt={`Ảnh mẫu ${name}`} className="w-full h-24 object-cover" />
    {selected && (
      <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#059669] text-white flex items-center justify-center">
        <Check className="w-3.5 h-3.5" strokeWidth={3} />
      </span>
    )}
    <span className="block px-2 py-1.5">
      <span className="block text-xs font-semibold text-[#0f172a] dark:text-slate-100">{name}</span>
      <span className="block text-[11px] leading-snug text-[#556378] dark:text-slate-400">{note}</span>
    </span>
  </button>
);

/**
 * Chọn mẫu Tốt theo ảnh mẫu trong tài liệu Hợp Phát: chọn loại hạt cần lấy, phần mềm tìm hạt giống
 * loại đó, người dùng soát lại (bỏ hoặc sửa loại) rồi thêm vào bộ mẫu Tốt. Mỗi lần sửa là một lần dạy.
 */
export const GradePickerModal: React.FC<GradePickerModalProps> = ({
  open, activeFrame, getFrames, ensureBgModel, goodLabel, ignoreEdge, goodSamples, selectedBox, makeThumb, onAdd, onClose,
}) => {
  const [store, setStore] = useState<Store>(loadStore);
  const [found, setFound] = useState<Found[] | null>(null);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [realLength, setRealLength] = useState('');
  const runRef = useRef(0);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch {
      setMessage('Bộ nhớ trình duyệt đã đầy, các hạt vừa dạy sẽ mất khi đóng phần mềm.');
    }
  }, [store]);

  // Đóng cửa sổ thì dừng quét và bỏ kết quả cũ (ảnh có thể đã đổi khi mở lại).
  useEffect(() => {
    if (open) return;
    runRef.current++;
    setFound(null);
    setProgress(null);
    setMessage('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Không để phím tắt gán nhãn chạy phía sau cửa sổ này.
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  // Kết quả nằm dưới các thẻ mẫu nên cuộn tới ngay khi tìm xong.
  const hasResult = found !== null;
  useEffect(() => {
    if (hasResult) resultRef.current?.scrollIntoView({ block: 'start' });
  }, [hasResult]);

  const anchor = useMemo(() => machineAnchor(goodSamples.map((s) => s.features.meanColor)), [goodSamples]);
  const surfaces = useMemo(() => new Set(store.surfaces), [store.surfaces]);
  const sizes = useMemo(() => new Set(store.mmPerPx ? store.sizes : []), [store.sizes, store.mmPerPx]);

  const rows = useMemo(
    () =>
      (found ?? []).map((f) => {
        const own = store.taught.find((t) => t.id === f.key);
        const s = own
          ? { code: own.code as TaughtCode | null, confidence: 1 }
          : recognizeSurface(f.v, library, surfaceModel, store.taught, anchor);
        const match = matchesSelection(
          { surface: s.code, surfaceConfidence: s.confidence, size: f.size, widthMm: f.widthMm }, surfaces, sizes,
        );
        return { f, code: s.code, confidence: s.confidence, taught: Boolean(own), match };
      }),
    [found, store.taught, anchor, surfaces, sizes],
  );

  if (!open) return null;

  const matches = rows.filter((r) => r.match).sort((a, b) => b.confidence - a.confidence);
  const others = rows.filter((r) => !r.match);
  const picks = matches.filter((r) => !dropped.has(r.f.key));

  const toggle = (field: 'surfaces' | 'sizes', code: string) =>
    setStore((p) => ({
      ...p,
      [field]: p[field].includes(code) ? p[field].filter((c) => c !== code) : [...p[field], code],
    }));

  const setScale = (mmPerPx: number | null) => {
    setStore((p) => ({ ...p, mmPerPx }));
    setFound((list) => list?.map((f) => ({ ...f, ...recognizeSize(f.cand, f.frame.width, library, mmPerPx) })) ?? null);
  };

  const scan = async (all: boolean) => {
    const list = (all ? getFrames() : activeFrame ? [activeFrame] : []).filter((f): f is LoadedFrame => Boolean(f.rgba));
    const bg = list.length > 0 ? ensureBgModel() : null;
    if (!bg) {
      setMessage(list.length === 0 ? 'Chưa có ảnh nào đang mở. Hãy mở thư mục ảnh trước.' : 'Chưa học được nền băng tải. Hãy vẽ Khung Nền trong mục Phát hiện mẫu khác thường.');
      return;
    }
    const run = ++runRef.current;
    setFound(null);
    setMessage('');
    setDropped(new Set());
    const out: Found[] = [];
    let nMatch = 0, nOther = 0, scanned = 0;
    for (const frame of list) {
      setProgress(`Đang tìm trên ảnh ${scanned + 1}/${list.length}`);
      await new Promise((r) => setTimeout(r, 0));
      if (runRef.current !== run) return;
      for (const cand of pickGoodSampleCandidates(frame, bg, frame.boxes, goodLabel, { ignoreEdge })) {
        const v = surfaceVector(frame.rgba, frame.width, cand.pixelIndices);
        const size = recognizeSize(cand, frame.width, library, store.mmPerPx);
        const s = recognizeSurface(v, library, surfaceModel, store.taught, anchor);
        const match = matchesSelection({ surface: s.code, surfaceConfidence: s.confidence, ...size }, surfaces, sizes);
        if (match ? nMatch >= MAX_MATCHES : nOther >= MAX_OTHERS) continue;
        if (match) nMatch++; else nOther++;
        out.push({ key: `${frame.id}:${Math.round(cand.centroid.x)}:${Math.round(cand.centroid.y)}`, frame, cand, v, thumb: makeThumb(frame, cand), ...size });
      }
      scanned++;
      if (nMatch >= MAX_MATCHES) break;
    }
    setProgress(null);
    setFound(out);
    if (scanned < list.length) setMessage(`Đã đủ ${MAX_MATCHES} hạt khớp sau ${scanned}/${list.length} ảnh nên dừng tìm.`);
  };

  const teach = (f: Found, code: TaughtCode) =>
    setStore((p) => ({ ...p, taught: [...p.taught.filter((t) => t.id !== f.key), { id: f.key, code, v: f.v.map((x) => +x.toFixed(4)) }] }));

  const add = () => {
    onAdd(picks.map((r) => ({ frame: r.f.frame, cand: r.f.cand })));
    onClose();
  };

  const boxLength = selectedBox
    ? selectedBox.obb
      ? Math.max(
          Math.hypot(selectedBox.obb[1][0] - selectedBox.obb[0][0], selectedBox.obb[1][1] - selectedBox.obb[0][1]),
          Math.hypot(selectedBox.obb[2][0] - selectedBox.obb[1][0], selectedBox.obb[2][1] - selectedBox.obb[1][1]),
        )
      : Math.max(selectedBox.rect.w, selectedBox.rect.h)
    : 0;
  const lengthMm = Number(realLength.replace(',', '.'));

  const kernel = (r: (typeof rows)[number]) => {
    const off = dropped.has(r.f.key);
    return (
      <div key={r.f.key} className={`rounded-lg border-2 p-1.5 space-y-1 bg-[#f5f7fa] dark:bg-slate-950/60 ${r.match && !off ? 'border-[#059669]' : 'border-slate-200 dark:border-slate-700'}`}>
        <button
          type="button"
          disabled={!r.match}
          aria-pressed={r.match && !off}
          aria-label={off ? 'Lấy lại hạt này' : 'Bỏ hạt này'}
          title={r.match ? (off ? 'Bấm để lấy lại hạt này' : 'Bấm để bỏ hạt này') : undefined}
          onClick={() => setDropped((p) => { const n = new Set(p); if (!n.delete(r.f.key)) n.add(r.f.key); return n; })}
          className={`block w-full rounded ${off ? 'opacity-35' : ''}`}
        >
          <img src={r.f.thumb} alt={`Hạt trên ảnh ${r.f.frame.name}`} className="w-full h-20 object-contain" />
        </button>
        <select
          aria-label="Loại hạt, chọn loại khác để dạy lại"
          value={r.code ?? 'KHAC'}
          onChange={(e) => teach(r.f, e.target.value as TaughtCode)}
          className="w-full text-[11px] rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[#0f172a] dark:text-slate-100 px-1 py-1"
        >
          {SURFACE_GRADES.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
          <option value="KHAC">{nameOf(null)}</option>
        </select>
        <p className="text-[11px] text-[#556378] dark:text-slate-400 tabular-nums">
          {r.taught ? 'Bạn đã dạy' : r.code ? 'Theo ảnh mẫu' : 'Màu khác hạt điều'}
          {r.f.widthMm !== null && ` · ${r.f.size === 'BB' ? 'B-B' : r.f.size ?? 'vụn'} ${r.f.widthMm.toFixed(1).replace('.', ',')} mm`}
        </p>
      </div>
    );
  };

  const btn = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
  const input = 'h-8 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2 text-xs text-[#0f172a] dark:text-slate-100 tabular-nums';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chọn mẫu tốt theo loại hạt"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-5xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#e5e9f0] dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">Chọn mẫu tốt theo loại hạt</h3>
            <p className="text-xs text-[#556378] dark:text-slate-400">Chọn loại cần lấy, tìm trên ảnh, soát lại rồi thêm vào bộ mẫu Tốt.</p>
          </div>
          <button type="button" aria-label="Đóng cửa sổ chọn mẫu tốt" onClick={onClose} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">Bề mặt hạt</h4>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {SURFACE_GRADES.map((g) => (
                <GradeCard key={g.code} {...g} selected={surfaces.has(g.code)} onToggle={() => toggle('surfaces', g.code as SurfaceCode)} />
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">Độ bể (không chọn thì lấy mọi cỡ)</h4>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#556378] dark:text-slate-300">
              <label className="inline-flex items-center gap-2">
                Tỉ lệ ảnh
                <input
                  type="number" min="0.01" max="5" step="0.001" placeholder="chưa đặt"
                  value={store.mmPerPx ?? ''}
                  onChange={(e) => setScale(Number(e.target.value) > 0 ? Number(e.target.value) : null)}
                  className={`${input} w-24`}
                />
                mm/điểm ảnh
              </label>
              {selectedBox ? (
                <span className="inline-flex items-center gap-2">
                  hoặc: khung đang chọn dài {Math.round(boxLength)} điểm ảnh, đo thật
                  <input aria-label="Chiều dài thật của khung đang chọn (mm)" inputMode="decimal" value={realLength} onChange={(e) => setRealLength(e.target.value)} className={`${input} w-16`} />
                  mm
                  <button type="button" disabled={!(lengthMm > 0 && boxLength > 0)} onClick={() => setScale(+(lengthMm / boxLength).toFixed(4))} className="text-[#0056b3] dark:text-sky-400 font-semibold disabled:opacity-50">
                    Tính tỉ lệ
                  </button>
                </span>
              ) : (
                !store.mmPerPx && <span>Cần tỉ lệ để so với cỡ lỗ sàng. Có thể chọn khung của một hạt đã đo bằng thước rồi mở lại cửa sổ này để tính.</span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
              {SIZE_GRADES.map((g) => (
                <GradeCard key={g.code} {...g} disabled={!store.mmPerPx} selected={sizes.has(g.code)} onToggle={() => toggle('sizes', g.code)} />
              ))}
            </div>
          </section>

          {found && (
            <section ref={resultRef} className="space-y-2" aria-live="polite">
              <h4 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                {matches.length > 0 ? `${matches.length} hạt khớp, đang lấy ${picks.length}` : 'Không có hạt nào khớp loại đã chọn'}
              </h4>
              <p className="text-xs text-[#556378] dark:text-slate-400">
                Bấm vào ảnh để bỏ hạt chọn nhầm. Hạt nhận sai loại thì đổi loại ngay dưới ảnh, phần mềm sẽ nhớ và nhận lại các hạt khác.
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-8 gap-2">{matches.map(kernel)}</div>
              {others.length > 0 && (
                <>
                  <button type="button" aria-expanded={showOthers} onClick={() => setShowOthers((v) => !v)} className="text-xs font-semibold text-[#0056b3] dark:text-sky-400">
                    {showOthers ? 'Ẩn' : 'Xem'} {others.length} hạt không khớp
                  </button>
                  {showOthers && <div className="grid grid-cols-3 sm:grid-cols-8 gap-2">{others.map(kernel)}</div>}
                </>
              )}
            </section>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-[#e5e9f0] dark:border-slate-800">
          <button type="button" disabled={progress !== null || surfaces.size + sizes.size === 0} onClick={() => scan(false)} className={`${btn} border border-slate-300 dark:border-slate-600 text-[#0f172a] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800`}>
            <Search className="w-4 h-4" /> Tìm trên ảnh này
          </button>
          <button type="button" disabled={progress !== null || surfaces.size + sizes.size === 0} onClick={() => scan(true)} className={`${btn} border border-slate-300 dark:border-slate-600 text-[#0f172a] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800`}>
            <Search className="w-4 h-4" /> Tìm trên mọi ảnh
          </button>
          <span role="status" className="flex-1 min-w-40 text-xs text-[#556378] dark:text-slate-400 tabular-nums">
            {progress ?? message}
            {!progress && !message && store.taught.length > 0 && (
              <>
                Đã dạy {store.taught.length} hạt.{' '}
                <button type="button" onClick={() => setStore((p) => ({ ...p, taught: [] }))} className="text-[#dc2626] font-semibold">Quên các hạt đã dạy</button>
              </>
            )}
          </span>
          <button type="button" disabled={picks.length === 0 || progress !== null} onClick={add} className={`${btn} bg-[#0056b3] text-white hover:bg-[#00458f]`}>
            Thêm {picks.length} hạt vào mẫu Tốt
          </button>
        </div>
      </div>
    </div>
  );
};
