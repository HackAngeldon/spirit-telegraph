import { useEffect, useMemo, useState, type PointerEvent } from 'react';
import { controller } from '../../app/controller.ts';
import type { SwitchRole } from '../../input/index.ts';
import { useApp } from '../../store/app-store.ts';

interface Props {
  role: SwitchRole;
  label: string;
  small?: boolean;
}

/** The telegraph key. It is also a touch/mouse switch (switch-input Req 1.3). */
export function BrassKey({ role, label, small = false }: Props) {
  const mode = useApp((s) => s.settings.input.mode);
  const keyboardDown = useApp((s) => s.session.keyDown);
  const [pointerDown, setPointerDown] = useState(false);
  const handlers = useMemo(() => controller().pointerSwitch(role, mode), [role, mode]);
  useEffect(() => () => handlers.stop(), [handlers]);

  const down = pointerDown || (role === 'primary' && mode === 'timed' && keyboardDown);

  const onDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPointerDown(true);
    handlers.onPointerDown({
      timeStamp: e.timeStamp,
      pointerId: e.pointerId,
      currentTarget: e.currentTarget,
    });
  };
  const onUp = (e: PointerEvent<HTMLButtonElement>) => {
    setPointerDown(false);
    handlers.onPointerUp({ timeStamp: e.timeStamp, pointerId: e.pointerId });
  };
  const onCancel = (e: PointerEvent<HTMLButtonElement>) => {
    setPointerDown(false);
    handlers.onPointerCancel({ timeStamp: e.timeStamp, pointerId: e.pointerId });
  };

  return (
    <button
      type="button"
      className={`brass-key${small ? ' small' : ''}`}
      data-down={down}
      aria-label={label}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onLostPointerCapture={(e) => pointerDown && onCancel(e)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="0 0 260 150" aria-hidden="true">
        {/* wooden base */}
        <rect x="8" y="104" width="244" height="38" rx="10" fill="var(--wood)" />
        <rect x="8" y="104" width="244" height="10" rx="5" fill="var(--wood-light)" />
        {/* brass base plate and screws */}
        <rect x="30" y="96" width="200" height="12" rx="4" fill="var(--brass-dark)" />
        {[44, 120, 216].map((x) => (
          <circle key={x} cx={x} cy="102" r="3" fill="var(--brass-light)" />
        ))}
        {/* trunnion (pivot) */}
        <rect x="58" y="70" width="24" height="28" rx="3" fill="var(--brass)" />
        <circle cx="70" cy="86" r="5" fill="var(--brass-dark)" />
        {/* contact post */}
        <rect x="186" y="88" width="10" height="10" rx="2" fill="var(--brass-light)" />
        {/* spring */}
        <path
          d="M120 96 l6 -4 l-12 -4 l12 -4 l-12 -4 l6 -3"
          fill="none"
          stroke="var(--brass-light)"
          strokeWidth="2.5"
        />
        {/* lever + knob (moves) */}
        <g className="lever">
          <rect x="34" y="78" width="180" height="9" rx="4" fill="var(--brass)" />
          <rect x="34" y="78" width="180" height="3" rx="2" fill="var(--brass-light)" />
          <rect x="196" y="56" width="20" height="24" rx="3" fill="var(--brass-dark)" />
          <ellipse cx="206" cy="56" rx="30" ry="9" fill="#1b1411" />
          <ellipse cx="206" cy="53" rx="30" ry="9" fill="#2c221d" />
          <ellipse cx="198" cy="51" rx="12" ry="3" fill="#4a3b33" />
        </g>
      </svg>
      <span className="key-label">{label}</span>
    </button>
  );
}
