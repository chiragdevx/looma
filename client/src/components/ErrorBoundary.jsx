import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('UI Render Error caught by boundary:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 max-w-lg mx-auto my-12 bg-[var(--surface)] rounded-2xl border border-[var(--border)] shadow-sm text-center space-y-4">
          <div className="h-12 w-12 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-500/20">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-[var(--text-primary)]">
              This section could not be loaded
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              An unexpected error occurred while rendering this workspace.
            </p>
            {this.state.error && (
              <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-left font-mono text-[11px] text-rose-700 dark:text-rose-300 max-h-40 overflow-auto whitespace-pre-wrap break-all">
                {this.state.error.toString()}
                {this.state.error.stack && (
                  <div className="mt-1 opacity-70 text-[10px]">
                    {this.state.error.stack}
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[var(--brand-primary)] hover:opacity-90 text-white font-bold rounded-xl text-xs shadow-xs transition-all active:scale-95 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
