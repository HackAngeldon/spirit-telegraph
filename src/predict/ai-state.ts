// Which AI response is shown, as a pure reducer over send and receive events (Req 3.5, 3.6).

export interface AiSuggestions {
  completions: string[];
  replies: string[];
}

export const NO_AI: AiSuggestions = Object.freeze({
  completions: [],
  replies: [],
}) as AiSuggestions;

export interface AiState {
  /** Highest request id sent so far (0 before the first request). */
  latestSent: number;
  /** Request id whose outcome is shown (0 when nothing has been applied). */
  appliedId: number;
  shown: AiSuggestions;
}

export type AiEvent =
  | { type: 'sent'; id: number }
  | { type: 'received'; id: number; suggestions: AiSuggestions }
  | { type: 'failed'; id: number };

export const initialAiState: AiState = Object.freeze({
  latestSent: 0,
  appliedId: 0,
  shown: NO_AI,
}) as AiState;

/**
 * - `sent` raises `latestSent`.
 * - `received` is applied only when it answers the latest request sent; anything else is dropped.
 * - `failed` for the latest request clears the AI suggestions (offline ones keep showing).
 * Dropped events return the same state object, so callers can tell nothing changed.
 */
export function reduceAi(state: AiState, event: AiEvent): AiState {
  switch (event.type) {
    case 'sent':
      return event.id > state.latestSent ? { ...state, latestSent: event.id } : state;
    case 'received':
      if (event.id !== state.latestSent || event.id <= state.appliedId) return state;
      return { ...state, appliedId: event.id, shown: event.suggestions };
    case 'failed':
      if (event.id !== state.latestSent || event.id <= state.appliedId) return state;
      return { ...state, appliedId: event.id, shown: NO_AI };
  }
}
