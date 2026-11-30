import { useState } from 'react';
import { PixelSprite } from '@/ui/PixelSprite';
import { FIRE_PALETTE } from '@/ui/sprites';
import '@/theme/anim-fire.css';
import { SPARK_PATHS, isEmbers, sparkCount } from './fireMotion';
import { EMBER_FRAMES, FIRE_FRAMES } from './fireSprites';
import { ProgressLine } from './parts';

/** The fire grows with the log: scale 3 under a third, 4 under four fifths, then 5. */
export function fireScale(logged: number, total: number): 3 | 4 | 5 {
  const ratio = total > 0 ? logged / total : 0;
  return ratio < 1 / 3 ? 3 : ratio < 0.8 ? 4 : 5;
}

export function progressLine(logged: number, total: number): string {
  if (logged <= 0) return `0 of ${total} logged. Light the fire.`;
  if (logged >= total) return `${logged} of ${total} logged. The fire is high.`;
  return `${logged} of ${total} logged. The fire grows.`;
}

/** Seconds each flame frame stays up; embers glow slower. */
const FLAME_SLOT = 0.24;
const EMBER_SLOT = 0.8;

/**
 * The night tile: the fire, and how much of tonight is logged. A slate tile 112px high; the fire
 * sits in a fixed box so it can grow without moving the text.
 * The fire flickers (stacked frames swapped by CSS), sits as low embers until something is logged,
 * and throws sparks each time the logged count goes up while the screen is open.
 */
export function FireScene({ logged, total }: { logged: number; total: number }) {
  // Drawn at twice the growth scale so the fire carries the tile; still whole pixels.
  const scale = fireScale(logged, total) * 2;
  const text = progressLine(logged, total);
  const embers = isEmbers(logged);
  const frames = embers ? EMBER_FRAMES : FIRE_FRAMES;

  // Derive a burst from the previous render's count (no effect, no timer). The key restarts the CSS.
  const [prev, setPrev] = useState(logged);
  const [burst, setBurst] = useState({ id: 0, sparks: 0 });
  if (logged !== prev) {
    setPrev(logged);
    const sparks = sparkCount(prev, logged);
    if (sparks > 0) setBurst((b) => ({ id: b.id + 1, sparks }));
  }

  const rows = frames[0]!.length;
  const cols = frames[0]![0]!.length;
  const slot = embers ? EMBER_SLOT : FLAME_SLOT;
  const n = frames.length;
  return (
    <div className="tile relative flex h-28 shrink-0 items-center gap-5 px-5 lg:px-6" data-testid="fire-scene">
      <div className="flex h-20 w-20 shrink-0 items-end justify-center">
        <div className="flex items-end">
          <div className="relative" style={{ width: cols * scale, height: rows * scale }} data-testid={embers ? 'fire-embers' : 'fire-flames'}>
            {frames.map((map, i) => (
              <PixelSprite
                key={`${embers ? 'e' : 'f'}${i}`}
                map={map}
                palette={FIRE_PALETTE}
                scale={scale}
                className={`fire-frame${i === 0 ? ' fire-frame-first' : ''} ${n === 3 ? 'fire-flicker-3' : 'fire-flicker-2'}`}
                style={{ animationDelay: `${-(((n - i) % n) * slot).toFixed(2)}s` }}
              />
            ))}
            {burst.sparks > 0 ? (
              <div key={burst.id} aria-hidden="true" data-testid="fire-sparks">
                {SPARK_PATHS.slice(0, burst.sparks).map((p, i) => (
                  <span
                    key={i}
                    className={`fire-spark ${i % 2 ? 'bg-chalk' : 'bg-ember'}`}
                    style={
                      {
                        width: scale,
                        height: scale,
                        left: 3 * scale,
                        bottom: (rows - 2) * scale,
                        animationDelay: `${i * 0.06}s`,
                        '--spark-dx': `${p.dx * scale}px`,
                        '--spark-dy': `${p.dy * scale}px`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="text-[15px]">{text}</span>
        <ProgressLine value={total ? logged / total : 0} label={`${logged} of ${total} logged`} />
      </div>
    </div>
  );
}
