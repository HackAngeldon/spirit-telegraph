import { afterEach, describe, expect, it, vi } from 'vitest';
import { eventTime, isEditableTarget, watchHidden } from './browser.ts';
import { FakeDocument } from './test-fakes.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('eventTime', () => {
  it('uses the event timestamp when it is in page time', () => {
    expect(eventTime(1234.5)).toBe(1234.5);
  });

  it('falls back to performance.now() for missing, zero or epoch timestamps', () => {
    vi.spyOn(performance, 'now').mockReturnValue(42);
    expect(eventTime(undefined)).toBe(42);
    expect(eventTime(0)).toBe(42);
    expect(eventTime(Number.NaN)).toBe(42);
    expect(eventTime(1_763_000_000_000)).toBe(42);
  });
});

describe('isEditableTarget', () => {
  it('treats text fields as typing, and buttons and the window as not', () => {
    expect(isEditableTarget({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget)).toBe(
      true,
    );
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(isEditableTarget({ tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget)).toBe(
      false,
    );
    expect(isEditableTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget(new EventTarget())).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe('watchHidden', () => {
  it('reports only the change to hidden, and stops watching when asked', () => {
    const doc = new FakeDocument();
    const hidden: number[] = [];
    const unwatch = watchHidden(doc, (t) => hidden.push(t));
    doc.setHidden(true, 100);
    doc.setHidden(false, 200);
    unwatch();
    doc.setHidden(true, 300);
    expect(hidden).toEqual([100]);
    expect(doc.listeners).toBe(0);
  });

  it('does nothing without a document', () => {
    expect(() => watchHidden(undefined, () => {})()).not.toThrow();
  });
});
