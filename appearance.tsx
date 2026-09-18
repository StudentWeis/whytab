import { useEffect, useRef } from "react";
import { createEffects } from "./effects";
import type { Settings } from "./types";

export function Appearance({ settings }: { settings: Settings }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const effects = useRef<ReturnType<typeof createEffects> | null>(null);
  useEffect(() => {
    effects.current = createEffects(canvas.current!);
    return () => {
      effects.current?.dispose();
      effects.current = null;
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.search = settings.searchStyle;
    root.dataset.cards = settings.cardStyle;
    for (const [key, value] of Object.entries({
      accent: settings.accent,
      gap: `${settings.gap}px`,
      radius: `${settings.radius}px`,
      opacity: `${settings.opacity}%`,
      overlay: settings.overlay / 100,
    }))
      root.style.setProperty(`--${key}`, String(value));
    effects.current?.configure(settings);
  }, [settings]);
  return (
    <>
      <div
        id="background"
        aria-hidden="true"
        style={{
          backgroundImage: settings.background ? `url("${settings.background}")` : "none",
          filter: `blur(${settings.blur}px)`,
        }}
      />
      <canvas ref={canvas} id="effects" aria-hidden="true" />
    </>
  );
}
