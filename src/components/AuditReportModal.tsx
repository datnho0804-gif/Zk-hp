import React, { useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Copy,
  FileWarning,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import {
  ALGORITHM_CRITIQUE,
  AUDIT_FINDINGS,
  MODERN_CSHARP_THEME_SNIPPET,
} from '../data/auditReportData';

export interface AuditReportModalProps {
  open: boolean;
  onClose: () => void;
}

export const AuditReportModal: React.FC<AuditReportModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<'bugs' | 'algo' | 'theme'>('bugs');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'P0' | 'P1'>('ALL');
  const [copiedTheme, setCopiedTheme] = useState(false);

  if (!open) return null;

  const filteredBugs = AUDIT_FINDINGS.filter(
    (f) => severityFilter === 'ALL' || f.severity === severityFilter,
  );
  const p0Count = AUDIT_FINDINGS.filter((f) => f.severity === 'P0').length;
  const p1Count = AUDIT_FINDINGS.filter((f) => f.severity === 'P1').length;

  const handleCopyTheme = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(MODERN_CSHARP_THEME_SNIPPET);
      } else {
        throw new Error('clipboard unavailable');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = MODERN_CSHARP_THEME_SNIPPET;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedTheme(true);
    setTimeout(() => setCopiedTheme(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Báo cáo rà soát mã nguồn VietLabel 3.3"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e9f0] dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#0056b3]" strokeWidth={1.75} />
            <div>
              <h3 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
                Báo cáo rà soát VietLabel 3.3 (C# 5 / WinForms · 26 tệp)
              </h3>
              <p className="text-[11px] text-[#556378] dark:text-slate-400">
                Nguyên nhân các tính năng không hoạt động trên bản desktop & bản sửa lỗi đã áp dụng
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng báo cáo rà soát"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 py-2.5 border-b border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('bugs')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                tab === 'bugs'
                  ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                  : 'text-[#556378] dark:text-slate-400'
              }`}
            >
              <FileWarning className="w-3.5 h-3.5" strokeWidth={1.75} />
              Lỗi chức năng ({p0Count} P0 · {p1Count} P1)
            </button>
            <button
              type="button"
              onClick={() => setTab('algo')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                tab === 'algo'
                  ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                  : 'text-[#556378] dark:text-slate-400'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" strokeWidth={1.75} />
              Phản biện thuật toán X600
            </button>
            <button
              type="button"
              onClick={() => setTab('theme')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                tab === 'theme'
                  ? 'bg-white dark:bg-slate-700 text-[#0f172a] dark:text-white shadow-xs'
                  : 'text-[#556378] dark:text-slate-400'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              Mã Theme.cs hiện đại (C# 5)
            </button>
          </div>

          {tab === 'bugs' && (
            <div className="flex items-center gap-1 text-xs">
              {(['ALL', 'P0', 'P1'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`px-2.5 py-1 rounded-md font-mono font-medium transition-colors ${
                    severityFilter === sev
                      ? 'bg-[#0056b3] text-white'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {sev === 'ALL' ? 'Tất cả' : sev}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'bugs' &&
            filteredBugs.map((f) => (
              <article
                key={f.id}
                className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa]/60 dark:bg-slate-950/60 overflow-hidden"
              >
                <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                        f.severity === 'P0'
                          ? 'bg-red-100 dark:bg-red-950/60 text-[#dc2626] dark:text-red-400'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-[#d97706] dark:text-amber-400'
                      }`}
                    >
                      {f.id}
                    </span>
                    <h4 className="text-xs font-semibold text-[#0f172a] dark:text-slate-100">
                      {f.title}
                    </h4>
                  </div>
                  {f.fixedInWebDemo && (
                    <span className="flex items-center gap-1 text-[11px] font-medium text-[#059669] dark:text-emerald-400 whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} />
                      Đã sửa trong bản thiết kế lại này
                    </span>
                  )}
                </div>

                <div className="p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#556378] dark:text-slate-400">
                    <span>
                      Vị trí: <code className="font-mono text-[#0f172a] dark:text-slate-200">{f.location}</code>
                    </span>
                    <span>
                      Tính năng ảnh hưởng: <strong className="text-[#0f172a] dark:text-slate-200">{f.brokenFeature}</strong>
                    </span>
                  </div>

                  <p className="text-[#0f172a] dark:text-slate-200 leading-relaxed">
                    <strong className="text-[#556378] dark:text-slate-400">Nguyên nhân: </strong>
                    {f.rootCause}
                  </p>

                  <pre className="p-3 rounded-lg bg-[#11161f] text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed">
                    {f.codeExcerpt}
                  </pre>

                  <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60">
                    <div className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 mb-1">
                      Hướng vá trực tiếp trên C# 5 (.NET 4.8):
                    </div>
                    <pre className="font-mono text-[11px] text-[#0f172a] dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {f.csharpFix}
                    </pre>
                  </div>
                </div>
              </article>
            ))}

          {tab === 'algo' && (
            <div className="border border-[#e5e9f0] dark:border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f5f7fa] dark:bg-slate-800/80 text-[#556378] dark:text-slate-300">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Tham số thuật toán</th>
                    <th className="px-3.5 py-2.5 font-medium">Rủi ro trên dây chuyền X600 thật</th>
                    <th className="px-3.5 py-2.5 font-medium">Đề xuất hiệu chuẩn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e9f0] dark:divide-slate-800">
                  {ALGORITHM_CRITIQUE.map((row) => (
                    <tr key={row.param} className="align-top">
                      <td className="px-3.5 py-3">
                        <div className="font-semibold text-[#0f172a] dark:text-slate-100">
                          {row.param}
                        </div>
                        <div className="font-mono text-[11px] text-[#0056b3] dark:text-sky-400 mt-0.5">
                          {row.value}
                        </div>
                        <div className="font-mono text-[10px] text-[#556378] dark:text-slate-400 mt-0.5">
                          {row.location}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-[#556378] dark:text-slate-300 leading-relaxed">
                        {row.riskOnRealX600}
                      </td>
                      <td className="px-3.5 py-3 text-[#0f172a] dark:text-slate-200 leading-relaxed">
                        {row.calibrationRecommendation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'theme' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#556378] dark:text-slate-400">
                  Bảng màu & typography chuẩn Hợp Phát (90-8-2, tương phản WCAG AA, 8 màu lớp an toàn cho người mù màu) tương thích trình biên dịch C# 5 (.NET 4.8 WinForms).
                </p>
                <button
                  type="button"
                  onClick={handleCopyTheme}
                  className="h-9 px-3.5 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  {copiedTheme ? 'Đã sao chép Theme.cs' : 'Sao chép Theme.cs'}
                </button>
              </div>
              <pre className="p-4 rounded-xl bg-[#11161f] text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
                {MODERN_CSHARP_THEME_SNIPPET}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
