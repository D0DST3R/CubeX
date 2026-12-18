import { useEffect, useRef } from "react";

export function AtmosphericCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      const w = (canvas.width = window.innerWidth);
      const h = (canvas.height = window.innerHeight);
      ctx.clearRect(0, 0, w, h);

      const g1 = ctx.createRadialGradient(w * 0.2, h * 0.1, 20, w * 0.22, h * 0.12, w * 0.58);
      g1.addColorStop(0, "rgba(56, 139, 253, 0.13)");
      g1.addColorStop(1, "rgba(11, 14, 20, 0)");
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const g2 = ctx.createRadialGradient(w * 0.84, h * 0.82, 20, w * 0.82, h * 0.8, w * 0.5);
      g2.addColorStop(0, "rgba(99, 102, 241, 0.1)");
      g2.addColorStop(1, "rgba(11, 14, 20, 0)");
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, []);

  return <canvas ref={canvasRef} className="atmospheric-canvas" aria-hidden="true" />;
}
