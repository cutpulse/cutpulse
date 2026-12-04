import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    let message = 'An unexpected error occurred in CutPulse Studio.';
    if (error instanceof Error) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
        if (parsed?.error) {
          message = `Account sync notice (${parsed.operationType ?? 'operation'}): ${parsed.error}`;
        } else {
          message = error.message;
        }
      } catch {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    console.error('CutPulse ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0B0D12] px-6 text-[#F1F5F9]">
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#121620] p-6 shadow-2xl">
            <div className="flex items-center gap-2.5 text-amber-300">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="text-base font-semibold text-white">Something went wrong</h1>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#94A3B8]">{this.state.message}</p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="rounded-lg border border-white/15 bg-[#171C28] px-4 py-2 text-xs font-medium text-white hover:border-white/30"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#A3F01C] px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-[#B8FF2C]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reload Studio</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
