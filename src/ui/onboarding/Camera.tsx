import { useEffect, useRef } from 'react';
import { controller } from '../../app/controller.ts';
import type { Gesture } from '../../input/index.ts';

/** Shows the (mirrored) camera feed by borrowing the controller's video element. */
export function CameraPreview() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const video = controller().video;
    box.current?.appendChild(video);
    void video.play().catch(() => {});
    return () => {
      document.body.appendChild(video);
    };
  }, []);
  return (
    <div
      className="camera-box"
      ref={box}
      aria-label="Camera preview (stays on this device)"
      role="img"
    />
  );
}

const LABELS: Record<Gesture, string> = { brow: 'Eyebrows', blink: 'Blink', mouth: 'Mouth' };

export function GestureMeters({
  scores,
  highlight,
}: {
  scores: Record<Gesture, number>;
  highlight?: Gesture;
}) {
  return (
    <div aria-label="Gesture strength">
      {(Object.keys(LABELS) as Gesture[]).map((g) => (
        <div className="meter-row" key={g} style={{ fontWeight: g === highlight ? 700 : 400 }}>
          <span>{LABELS[g]}</span>
          <div
            className="meter"
            role="meter"
            aria-label={LABELS[g]}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(scores[g] * 100)}
          >
            <span style={{ width: `${Math.round(scores[g] * 100)}%` }} />
          </div>
          <span>{Math.round(scores[g] * 100)}</span>
        </div>
      ))}
    </div>
  );
}
