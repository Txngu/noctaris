// A page that crashes (a bug, or a page file that could not be downloaded) shows the friendly error page
// instead of a blank screen (owner, 29 Dec 2026). The technical details go to the browser console only.
import { Component, type ReactNode } from "react";
import { IssuePage } from "./IssuePage";
import { isNetworkError } from "../../lib/net";

type State = { failed: false } | { failed: true; offline: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(e: unknown): State {
    return { failed: true, offline: isNetworkError(e) || /dynamically imported module|importing a module|chunk/i.test(String((e as Error)?.message)) };
  }
  componentDidCatch(e: unknown) {
    console.error("[noctaris] page error", e);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <IssuePage kind={this.state.offline && !navigator.onLine ? "offline" : "error"} onRetry={() => location.reload()} />;
  }
}
