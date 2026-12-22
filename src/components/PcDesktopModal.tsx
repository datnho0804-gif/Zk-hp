import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  FolderSync,
  HardDrive,
  Laptop,
  Save,
  Terminal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { BackgroundRoiModel } from '../vision/types';
import { isDirectoryPickerSupported } from '../utils/pcFileSystem';

export function OfflineIndicator({ isOnline }: { isOnline: boolean }) {
  if (isOnline) return null;
  return (
    <div
      role="status"
      className="fixed bottom-9 left-3 z-40 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 shadow-lg flex items-center gap-2 text-xs"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.75} />
      <span>Đang chạy ngoại tuyến trên PC · Gán nhãn & Khung Nền 6 kênh hoạt động đầy đủ</span>
    </div>
  );
}

interface PcDesktopModalProps {
  open: boolean;
  isOnline: boolean;
  isInstallable: boolean;
  isInstalled: boolean;
  isElectron: boolean;
  isIOS: boolean;
  isInIframe: boolean;
  connectedFolderName: string | null;
  hasDirectSave: boolean;
  bgModel: BackgroundRoiModel | null;
  onPromptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onOpenDirectFolder: () => void;
  onOpenFallbackFolder: () => void;
  onSaveSimulationIni: () => void;
  onClose: () => void;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const PcDesktopModal: React.FC<PcDesktopModalProps> = ({
  open,
  isOnline,
  isInstallable,
  isInstalled,
  isElectron,
  isIOS,
  isInIframe,
  connectedFolderName,
  hasDirectSave,
  bgModel,
  onPromptInstall,
  onOpenDirectFolder,
  onOpenFallbackFolder,
  onSaveSimulationIni,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'pwa' | 'folder' | 'exe'>('pwa');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  if (!open) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const supportsDirectFs = isDirectoryPickerSupported();

  const handleInstallClick = async () => {
    const outcome = await onPromptInstall();
    if (outcome === 'accepted') {
      setInstallFeedback('Đang cài đặt HPLabel 3.3 làm ứng dụng PC độc lập.');
    } else if (outcome === 'dismissed') {
      setInstallFeedback('Bạn đã đóng hộp thoại cài đặt. Có thể cài lại bất kỳ lúc nào.');
    } else {
      setInstallFeedback(
        'Mở đường dẫn ứng dụng trong cửa sổ Edge hoặc Chrome độc lập để cài đặt 1 chạm.',
      );
    }
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextSafe(currentUrl);
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const handleDownloadBatLauncher = () => {
    const batContent = [
      '@echo off',
      'chcp 65001 >nul',
      'title HPLabel 3.3 - Hop Phat X600 Desktop',
      `set "APP_URL=${currentUrl}"`,
      '',
      'set "EDGE1=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
      'set "EDGE2=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
      'set "CHROME1=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
      'set "CHROME2=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
      '',
      'if exist "%EDGE1%" (',
      '  start "" "%EDGE1%" --app="%APP_URL%" --window-size=1440,900',
      '  exit /b 0',
      ')',
      'if exist "%EDGE2%" (',
      '  start "" "%EDGE2%" --app="%APP_URL%" --window-size=1440,900',
      '  exit /b 0',
      ')',
      'if exist "%CHROME1%" (',
      '  start "" "%CHROME1%" --app="%APP_URL%" --window-size=1440,900',
      '  exit /b 0',
      ')',
      'if exist "%CHROME2%" (',
      '  start "" "%CHROME2%" --app="%APP_URL%" --window-size=1440,900',
      '  exit /b 0',
      ')',
      'start "" "%APP_URL%"',
    ].join('\r\n');
    downloadTextFile('Chay-HPLabel-PC.bat', batContent);
  };

  const handleDownloadBuildExeBat = () => {
    const buildBat = [
      '@echo off',
      'chcp 65001 >nul',
      'cd /d "%~dp0"',
      'if not exist package.json (',
      '  echo [LOI] Hay dat Build-HPLabel-EXE.bat va package-pc.json vao thu muc goc ma nguon HPLabel.',
      '  goto :fail',
      ')',
      'if not exist package-pc.json (',
      '  echo [LOI] Thieu package-pc.json. Tai tep nay tu muc "Dong goi .exe Windows" roi chay lai.',
      '  goto :fail',
      ')',
      'echo ======================================================',
      'echo  DONG GOI HPLABEL 3.3 THANH UNG DUNG WINDOWS (.EXE)',
      'echo ======================================================',
      'echo.',
      'echo [1/3] Cai dat thu vien ^& build giao dien san pham...',
      'call npm install || goto :fail',
      'call npm run build || goto :fail',
      'echo.',
      'echo [2/3] Cai dat Electron ^& Electron-Builder...',
      'call npm install --save-dev electron electron-builder || goto :fail',
      'echo.',
      'echo [3/3] Xuat tep HPLabel-3.3-Portable.exe trong thu muc release\\...',
      'call npx electron-builder --config package-pc.json --win portable || goto :fail',
      'echo.',
      'echo Hoan tat! Kiem tra thu muc release\\ de chay tep .exe doc lap.',
      'pause',
      'exit /b 0',
      ':fail',
      'echo.',
      'echo [LOI] Dong goi that bai. Xem thong bao loi ben tren.',
      'pause',
      'exit /b 1',
    ].join('\r\n');
    downloadTextFile('Build-HPLabel-EXE.bat', buildBat);
  };

  const handleDownloadPackagePcJson = () => {
    const pkgConfig = {
      appId: 'vn.hopphat.hplabel33',
      productName: 'HPLabel 3.3',
      copyright: 'Copyright © 2026 Hợp Phát',
      directories: {
        output: 'release',
      },
      extraMetadata: {
        main: 'electron/main.cjs',
        version: '3.3.0',
        description: 'HPLabel 3.3 - Phần mềm gán nhãn ảnh X-ray Hợp Phát X600',
        author: { name: 'Hợp Phát' },
      },
      // Giao diện đã được Vite đóng gói sẵn trong dist/, main.cjs chỉ dùng module có sẵn
      // của Node/Electron, nên không cần đưa node_modules vào app.asar (giảm ~80 MB).
      files: ['dist/**/*', 'electron/**/*', 'package.json', '!node_modules/**/*'],
      win: {
        target: [
          {
            target: 'portable',
            arch: ['x64'],
          },
        ],
        artifactName: 'HPLabel-3.3-Portable.exe',
        icon: 'electron/icon.ico',
      },
    };
    downloadTextFile('package-pc.json', JSON.stringify(pkgConfig, null, 2), 'application/json');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cài đặt và chạy HPLabel 3.3 trên PC"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-t-[24px] sm:rounded-2xl border border-[#e5e9f0] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-[#e5e9f0] dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0056b3] text-white flex items-center justify-center shrink-0">
              <Laptop className="w-4.5 h-4.5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0f172a] dark:text-white">
                Phần mềm HPLabel 3.3 trên PC
              </h2>
              <p className="text-xs text-[#556378] dark:text-slate-400">
                Cài ứng dụng Windows/macOS độc lập, mở thư mục ổ đĩa trực tiếp hoặc đóng gói tệp .exe
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng cửa sổ phần mềm PC"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Runtime Status Summary Strip */}
        <div className="px-5 py-2.5 bg-[#f5f7fa] dark:bg-slate-950/60 border-b border-[#e5e9f0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 text-[#0f172a] dark:text-slate-200 font-medium">
              {isInstalled ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
              ) : (
                <Laptop className="w-3.5 h-3.5 text-[#0056b3] dark:text-sky-400" strokeWidth={1.75} />
              )}
              {isElectron
                ? 'Đang chạy App PC (Electron)'
                : isInstalled
                  ? 'Đang chạy App PC Độc lập (PWA)'
                  : 'Đang mở trong trình duyệt'}
            </span>
            <span className="flex items-center gap-1.5 text-[#556378] dark:text-slate-400">
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-[#d97706]" strokeWidth={1.75} />
              )}
              {isOnline ? 'Trực tuyến · Hỗ trợ đệm ngoại tuyến' : 'Chế độ ngoại tuyến'}
            </span>
          </div>
          {connectedFolderName && (
            <span className="font-mono text-[11px] text-[#059669] dark:text-emerald-400 font-medium">
              Thư mục PC: {connectedFolderName}
            </span>
          )}
        </div>

        {/* 3 Clean Tabs */}
        <div className="px-5 pt-3 border-b border-[#e5e9f0] dark:border-slate-800 flex gap-1">
          {(
            [
              { id: 'pwa', label: '1. Cài App PC (1 chạm)', icon: Download },
              { id: 'folder', label: '2. Ổ đĩa & Lưu Ctrl+S', icon: HardDrive },
              { id: 'exe', label: '3. Đóng gói .exe Windows', icon: Terminal },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#0056b3] text-[#0056b3] dark:text-sky-400 dark:border-sky-400'
                    : 'border-transparent text-[#556378] dark:text-slate-400 hover:text-[#0f172a] dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs text-[#0f172a] dark:text-slate-200">
          {activeTab === 'pwa' && (
            <div className="space-y-4">
              {isInstalled ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-start gap-3">
                  <CheckCircle2
                    className="w-5 h-5 text-[#059669] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                  />
                  <div className="space-y-1">
                    <p className="font-semibold text-[#059669] dark:text-emerald-400">
                      HPLabel 3.3 đã được cài đặt ở chế độ ứng dụng PC độc lập
                    </p>
                    <p className="text-[#556378] dark:text-slate-300 leading-relaxed">
                      Phần mềm chạy trong cửa sổ riêng, lưu sẵn bộ nhớ đệm ngoại tuyến và hỗ trợ
                      mở trực tiếp thư mục ổ đĩa PC ở thẻ thứ 2.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[#556378] dark:text-slate-300 leading-relaxed">
                    Cài đặt HPLabel 3.3 thành ứng dụng Windows / macOS độc lập: có biểu tượng
                    trên Desktop & Start Menu, mở cửa sổ riêng không thanh địa chỉ, chạy nhanh ngay
                    cả khi xưởng không có mạng Internet.
                  </p>

                  {isInstallable ? (
                    <button
                      type="button"
                      onClick={handleInstallClick}
                      className="w-full min-h-[48px] px-4 rounded-xl bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                    >
                      <Download className="w-4 h-4" strokeWidth={1.75} />
                      Cài đặt HPLabel 3.3 lên máy tính ngay
                    </button>
                  ) : (
                    <div className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-950/60 divide-y divide-[#e5e9f0] dark:divide-slate-800">
                      <div className="p-3.5 space-y-2">
                        <div className="font-semibold text-[#0f172a] dark:text-white">
                          {isIOS
                            ? 'Hướng dẫn cài trên iPad / iPhone (Safari)'
                            : isInIframe
                              ? 'Cách cài 1 chạm trên Windows / macOS (Edge hoặc Chrome)'
                              : 'Cài từ thanh địa chỉ trình duyệt Edge / Chrome'}
                        </div>
                        {isIOS ? (
                          <ol className="list-decimal pl-4 space-y-1 text-[#556378] dark:text-slate-300 leading-relaxed">
                            <li>Nhấn nút Chia sẻ (Share) trên thanh công cụ Safari.</li>
                            <li>Chọn Thêm vào Màn hình chính (Add to Home Screen).</li>
                            <li>Nhấn Thêm để mở HPLabel 3.3 toàn màn hình độc lập.</li>
                          </ol>
                        ) : (
                          <ol className="list-decimal pl-4 space-y-1 text-[#556378] dark:text-slate-300 leading-relaxed">
                            <li>
                              Sao chép địa chỉ ứng dụng bên dưới và mở trong tab mới của Microsoft
                              Edge hoặc Google Chrome trên PC.
                            </li>
                            <li>
                              Nhấn biểu tượng Cài đặt ứng dụng (màn hình có mũi tên tải xuống) ở góc
                              phải thanh địa chỉ — hoặc chọn Menu → Ứng dụng → Cài đặt HPLabel
                              3.3.
                            </li>
                            <li>
                              Tích chọn Tạo lối tắt trên Desktop & Ghim vào Taskbar để mở như phần
                              mềm Windows gốc.
                            </li>
                          </ol>
                        )}
                      </div>
                      <div className="p-3 flex items-center justify-between gap-2">
                        <code className="font-mono text-[11px] text-[#0f172a] dark:text-slate-200 truncate">
                          {currentUrl}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyUrl}
                          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-1.5 shrink-0"
                        >
                          {copiedUrl ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#059669]" strokeWidth={1.75} />
                              Đã chép
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                              Chép địa chỉ
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {installFeedback && (
                    <p className="text-xs text-[#0056b3] dark:text-sky-400 font-medium">
                      {installFeedback}
                    </p>
                  )}
                </div>
              )}

              {/* Grouped Inset Capability List */}
              <div className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#556378] dark:text-slate-400">Thuật toán X600 (6 kênh, OBB, SVM)</span>
                  <span className="font-medium text-[#059669] dark:text-emerald-400">Chạy 100% cục bộ trên CPU</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#556378] dark:text-slate-400">Phím tắt thao tác công nghiệp</span>
                  <span className="font-mono text-[11px]">Ctrl+S, Ctrl+K, W/E/Q/V, A/D</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#556378] dark:text-slate-400">Dữ liệu ảnh nội bộ xưởng</span>
                  <span className="font-medium text-[#0f172a] dark:text-slate-200">Không tải lên máy chủ</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'folder' && (
            <div className="space-y-4">
              <p className="text-[#556378] dark:text-slate-300 leading-relaxed">
                Mở trực tiếp thư mục chứa ảnh X-ray trên ổ đĩa PC. Phần mềm tự động đọc kèm tệp nhãn
                có sẵn (<code className="font-mono">.xml</code>,{' '}
                <code className="font-mono">.txt</code> YOLO 5 cột & YOLO-OBB 9 cột,{' '}
                <code className="font-mono">.json</code> CreateML,{' '}
                <code className="font-mono">classes.txt</code>) và cấu hình{' '}
                <code className="font-mono">simulation.ini</code> (Khung Nền 6 kênh).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onOpenDirectFolder}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <FolderSync className="w-4 h-4" strokeWidth={1.75} />
                  Mở thư mục PC (Đọc & Lưu)
                </button>
                <button
                  type="button"
                  onClick={onOpenFallbackFolder}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
                  Chọn thư mục (Tương thích mọi trình duyệt)
                </button>
              </div>

              <div className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[#556378] dark:text-slate-400">Trạng thái ổ đĩa</span>
                  <span className="font-mono font-medium text-[#0f172a] dark:text-white">
                    {connectedFolderName
                      ? `${connectedFolderName} (${hasDirectSave ? 'Ghi trực tiếp Ctrl+S' : 'Chỉ đọc'})`
                      : 'Chưa kết nối thư mục'}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[#556378] dark:text-slate-400">File System Access API</span>
                  <span className="font-medium">
                    {supportsDirectFs && !isInIframe
                      ? 'Sẵn sàng đọc & ghi trực tiếp'
                      : 'Cần mở cửa sổ App PC độc lập để ghi thẳng ổ đĩa'}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[#556378] dark:text-slate-400">Lưu simulation.ini (Khung Nền)</span>
                  <button
                    type="button"
                    disabled={!hasDirectSave || !bgModel}
                    onClick={onSaveSimulationIni}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 font-medium flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Ghi simulation.ini
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'exe' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-950/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#0f172a] dark:text-white">
                      Cách nhanh nhất trên Windows: Trình khởi chạy App PC (.bat)
                    </div>
                    <p className="text-[#556378] dark:text-slate-400 mt-0.5">
                      Không cần cài Node.js hay biên dịch — nhấp đúp tệp .bat để mở HPLabel 3.3
                      trong cửa sổ phần mềm Windows 1440×900 riêng biệt.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadBatLauncher}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#0056b3] hover:bg-[#004494] text-white font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                >
                  <Download className="w-4 h-4" strokeWidth={1.75} />
                  Tải Chay-HPLabel-PC.bat (Windows 10/11)
                </button>
              </div>

              <div className="rounded-xl border border-[#e5e9f0] dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="p-3.5 space-y-1.5">
                  <div className="font-semibold text-[#0f172a] dark:text-white">
                    Đóng gói tệp HPLabel-3.3-Portable.exe chạy hoàn toàn ngoại tuyến (Electron)
                  </div>
                  <p className="text-[#556378] dark:text-slate-400 leading-relaxed">
                    Mã nguồn dự án đã tích hợp sẵn bộ khung Desktop tại{' '}
                    <code className="font-mono">electron/main.cjs</code> và{' '}
                    <code className="font-mono">electron/preload.cjs</code>. Tải bộ tập lệnh biên
                    dịch bên dưới đặt vào thư mục dự án rồi chạy{' '}
                    <code className="font-mono">Build-HPLabel-EXE.bat</code> trên máy Windows.
                  </p>
                </div>
                <div className="p-3.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadBuildExeBat}
                    className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-1.5"
                  >
                    <Terminal className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Tải Build-HPLabel-EXE.bat
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPackagePcJson}
                    className="h-10 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-1.5"
                  >
                    <FileCode2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Tải package-pc.json
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#e5e9f0] dark:border-slate-800 bg-[#f5f7fa] dark:bg-slate-950/60 flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#556378] dark:text-slate-400">
            Công ty TNHH Thiết bị Công nghệ Hợp Phát · Hotline 24/7: 0832 093 093
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
