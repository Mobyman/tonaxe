import React from 'react';

type ErrorBoundaryProps = {
  children: React.ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  error?: Error;
  info?: React.ErrorInfo;
};

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('UI error boundary', error, info);
    this.setState({ info });
  }

  handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      const message = this.state.error?.message || 'Unexpected error.';
      const stack = this.state.error?.stack || this.state.info?.componentStack;
      return (
        <div className="error-boundary">
          <div className="error-boundary__card">
            <h1>Something went wrong</h1>
            <p>Tonaxe hit a render error. Reload the page or check the console.</p>
            <div className="error-boundary__message">{message}</div>
            {stack ? (
              <details className="error-boundary__details">
                <summary>Details</summary>
                <pre>{stack}</pre>
              </details>
            ) : null}
            <div className="error-boundary__actions">
              <button type="button" onClick={this.handleReload}>
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
