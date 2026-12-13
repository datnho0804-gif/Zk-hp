import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Ignore service worker registration restrictions inside sandboxed preview iframes
      },
    });
  } catch {
    // Ignore registration errors in restricted contexts
  }
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Lỗi không xác định trong giao diện.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[#f5f7fa] dark:bg-[#0b1120] p-6">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-[#e5e9f0] dark:border-slate-800 p-6 space-y-3 shadow-lg">
            <h1 className="text-sm font-semibold text-[#0f172a] dark:text-slate-100">
              VietLabel 3.3 gặp sự cố hiển thị
            </h1>
            <p className="text-xs text-[#556378] dark:text-slate-400 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-4 rounded-lg bg-[#0056b3] hover:bg-[#004494] text-white text-xs font-semibold"
            >
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
