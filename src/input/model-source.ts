// Where the face model and MediaPipe WASM files come from (switch-input task 4.1).
// Self-hosted under /models/ so the app works offline; the model falls back to Google's CDN
// until someone puts face_landmarker.task in public/models/.

export const DEFAULT_WASM_BASE_URL = '/models/wasm';
export const LOCAL_MODEL_URL = '/models/face_landmarker.task';
export const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/**
 * Pure: whether a response to the model URL is the model. A dev server or SPA host answers
 * missing files with index.html and a 200, so HTML never counts.
 */
export function isModelResponse(ok: boolean, contentType: string | null): boolean {
  return ok && !(contentType ?? '').toLowerCase().includes('text/html');
}

/** The self-hosted model if it is there, otherwise the CDN copy. Never throws. */
export async function resolveModelUrl(fetchFn: typeof fetch = fetch): Promise<string> {
  try {
    let res = await fetchFn(LOCAL_MODEL_URL, { method: 'HEAD' });
    if (res.status === 405 || res.status === 501) {
      // No HEAD support: GET, read the headers, and drop the body.
      const ctrl = new AbortController();
      res = await fetchFn(LOCAL_MODEL_URL, { signal: ctrl.signal });
      ctrl.abort();
    }
    if (isModelResponse(res.ok, res.headers.get('content-type'))) return LOCAL_MODEL_URL;
  } catch {
    // Offline or blocked: try the CDN, which fails the same way if we are really offline.
  }
  return CDN_MODEL_URL;
}
