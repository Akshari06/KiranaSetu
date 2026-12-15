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

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) readable = parsed.error;
    } catch {
      // Plain error string
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('KiranaSetu ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FCFBF7] px-4 text-[#1F241F]">
          <div className="w-full max-w-md rounded-3xl border border-[#ECE7DC] bg-white p-6 text-center shadow-sm">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF0EB] text-[#B84A27]">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <h2 className="font-display mt-3 text-xl font-semibold text-[#1F241F]">
              Something interrupted KiranaSetu
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#5F645E]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#236B48] px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload KiranaSetu</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
