// Small helpers shared by the browser adapters. These touch the DOM and the clock, so they stay
// out of the pure detectors.

/**
 * Event timestamps are DOMHighResTimeStamps in the performance.now() time base. Fall back to
 * performance.now() for synthetic events without a usable stamp, or old engines that used epoch
 * milliseconds (anything above 1e11 ms, about three years since page load, is not page time).
 */
export function eventTime(timeStamp: number | undefined): number {
  if (timeStamp !== undefined && Number.isFinite(timeStamp) && timeStamp > 0 && timeStamp < 1e11) {
    return timeStamp;
  }
  return performance.now();
}

/** The minimum a visibility watcher needs from `document`. */
export interface VisibilityDocument extends EventTarget {
  readonly visibilityState: DocumentVisibilityState;
}

/**
 * Calls `onHidden` whenever the page becomes hidden (Req 3.2). Returns a function that stops watching.
 * Does nothing when there is no document (for example in Node).
 */
export function watchHidden(
  doc: VisibilityDocument | undefined,
  onHidden: (t: number) => void,
): () => void {
  if (doc === undefined) return () => {};
  const handler = (e: Event) => {
    if (doc.visibilityState === 'hidden') onHidden(eventTime(e.timeStamp));
  };
  doc.addEventListener('visibilitychange', handler);
  return () => doc.removeEventListener('visibilitychange', handler);
}

/** The global document, if there is one. */
export function globalDocument(): Document | undefined {
  return typeof document === 'undefined' ? undefined : document;
}

/** True for text fields and other places where a key press is typing, not switching. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false;
  const el = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (el.isContentEditable === true) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    // Buttons, checkboxes and the like don't take text.
    const type = typeof el.type === 'string' ? el.type : 'text';
    return !NON_TEXT_INPUTS.has(type);
  }
  return false;
}

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);
