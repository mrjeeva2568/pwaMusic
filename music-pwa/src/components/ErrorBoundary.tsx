import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Raaga UI error:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="grid min-h-dvh place-items-center bg-[#090b0d] px-6 text-center text-[#f3f4ef]">
          <div className="max-w-md rounded-2xl border border-white/10 bg-[#111517] p-6">
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="mt-2 text-xs leading-5 text-[#8d9692]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#b5ef68] px-4 py-2 text-xs font-semibold text-[#17220e] hover:bg-[#caf58f]"
            >
              Reload Raaga
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
