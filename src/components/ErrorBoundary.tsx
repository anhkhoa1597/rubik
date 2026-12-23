import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  compact?: boolean;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Route & modal fault isolation boundary.
 * Ensures a runtime error inside any secondary view or modal NEVER unmounts the
 * top-level App shell or disconnects an active GAN i4 Web Bluetooth session.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : 'Lỗi hiển thị không xác định',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep lightweight console diagnostic without crashing the host shell
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { title = 'Khu vực này gặp sự cố tạm thời', compact = false } = this.props;

    if (compact) {
      return (
        <div
          role="alert"
          data-testid="error-boundary-fallback"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] rounded-2xl border border-[var(--color-destructive)]/40 bg-[#1B1416] p-4 shadow-2xl flex items-center justify-between gap-3"
        >
          <div className="min-w-0 flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-[var(--color-destructive)] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--color-foreground)] truncate">
                {title}
              </p>
              <p className="text-[11px] text-[var(--color-muted-foreground)] truncate">
                {this.state.errorMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-9 px-3 rounded-xl bg-[var(--color-surface-elevated)] hover:bg-[var(--color-muted)] text-xs font-semibold text-[var(--color-foreground)] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Thử lại</span>
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        data-testid="error-boundary-fallback"
        className="flex-1 flex items-center justify-center p-6"
      >
        <div className="w-full max-w-md rounded-2xl border border-[var(--color-destructive)]/35 bg-[var(--color-surface)] p-6 text-center space-y-4 shadow-xl">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[var(--color-destructive)]/15 text-[var(--color-destructive)] inline-flex items-center justify-center">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">{title}</h2>
            <p className="text-xs leading-relaxed text-[var(--color-muted-foreground)]">
              Kết nối GAN i4 và dữ liệu của bạn vẫn được giữ nguyên. Bấm thử lại để khôi phục khu
              vực này.
            </p>
            {this.state.errorMessage && (
              <p className="mt-2 rounded-lg bg-[var(--color-background)] px-3 py-2 font-mono-tabular text-[11px] text-[var(--color-destructive-text)] break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-11 px-5 rounded-full bg-[var(--color-accent)] hover:opacity-95 text-xs font-semibold text-[var(--color-on-accent)] inline-flex items-center gap-2 cursor-pointer transition-opacity"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Tải lại màn hình</span>
          </button>
        </div>
      </div>
    );
  }
}
