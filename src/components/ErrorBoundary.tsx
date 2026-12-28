import { Component, type ReactNode, type ErrorInfo } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  handleRecover = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="status-screen" role="alert">
          <h1>Algo ha salido mal</h1>
          <p>Tus recordatorios están a salvo. Si ves un aviso de guardado pendiente, no cierres esta pestaña hasta que desaparezca.</p>
          {this.state.error && (
            <details>
              <summary>Qué ha pasado</summary>
              <p className="status-screen-detail">{this.state.error.message}</p>
            </details>
          )}
          <div className="status-screen-actions">
            <button type="button" className="btn-primary" onClick={this.handleReload}>Recargar</button>
            <button type="button" className="btn-quiet" onClick={this.handleRecover}>Seguir sin recargar</button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
