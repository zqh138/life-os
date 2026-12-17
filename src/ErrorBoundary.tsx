import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  error: Error | null
}

/** 捕获页面渲染错误，避免整页白屏 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('页面渲染出错:', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="err" role="alert">
          页面渲染出错了：{this.state.error.message}
          <button
            className="btn btn-sm"
            style={{ marginLeft: 12 }}
            onClick={() => this.setState({ error: null })}
          >
            重试
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
