import type { Settings } from "./types";
// 按需动画；后台和减少动态效果模式下不创建动画循环。
export function createEffects(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let settings: Pick<Settings, "effect" | "intensity" | "accent"> = {
    effect: "off",
    intensity: 35,
    accent: "#577965",
  };
  let frame = 0,
    previous = 0,
    width = 0,
    height = 0,
    points: { x: number; y: number; r: number; speed: number; phase: number }[] = [];
  function resize() {
    width = innerWidth;
    height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    points = Array.from({ length: Math.round(settings.intensity * 0.8) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1 + Math.random() * 3,
      speed: 0.25 + Math.random() * 0.6,
      phase: Math.random() * 10,
    }));
  }
  function tick(time: number) {
    frame = requestAnimationFrame(tick);
    if (time - previous < 32) return;
    const delta = Math.min((time - previous) / 33, 2);
    previous = time;
    context.clearRect(0, 0, width, height);
    context.fillStyle = settings.accent;
    for (const point of points) {
      point.y -= point.speed * delta * (settings.effect === "fire" ? 2 : 1);
      if (point.y < -30) {
        point.y = height + 20;
        point.x = Math.random() * width;
      }
      const pulse = 0.18 + (Math.sin(time / 1700 + point.phase) + 1) * 0.16;
      context.globalAlpha = pulse;
      if (settings.effect === "fire") {
        const cell = 22;
        context.fillRect(
          Math.floor(point.x / cell) * cell,
          Math.floor(point.y / cell) * cell,
          17,
          17,
        );
      } else {
        context.beginPath();
        context.arc(
          point.x + Math.sin(time / 2200 + point.phase) * 18,
          point.y,
          point.r,
          0,
          Math.PI * 2,
        );
        context.fill();
      }
    }
    context.globalAlpha = 1;
  }
  function restart() {
    cancelAnimationFrame(frame);
    frame = 0;
    context.clearRect(0, 0, width, height);
    if (settings.effect === "off" || reduced.matches || document.hidden) return;
    resize();
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", restart);
  reduced.addEventListener("change", restart);
  return {
    dispose() {
      cancelAnimationFrame(frame);
      context.clearRect(0, 0, width, height);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", restart);
      reduced.removeEventListener("change", restart);
    },
    configure(next: Settings) {
      if (
        next.effect === settings.effect &&
        next.intensity === settings.intensity &&
        next.accent === settings.accent
      )
        return;
      settings = { effect: next.effect, intensity: next.intensity, accent: next.accent };
      restart();
    },
  };
}
