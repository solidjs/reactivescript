export interface Page {
  readonly node: HTMLElement;
  /** Brings the page up to date with the store and its own state. */
  render(): void;
  /** The page was left for good: answers still on their way no longer matter. */
  dispose(): void;
}
