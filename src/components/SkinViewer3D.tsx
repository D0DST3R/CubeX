import { useEffect, useRef } from "react";
import { IdleAnimation, SkinViewer } from "skinview3d";
import steveSkinUrl from "../assets/steve.png";

interface Props {
  skinUrl: string | null;
  slim?: boolean;
  capeUrl?: string | null;
}

export function SkinViewer3D({ skinUrl, slim = false, capeUrl = null }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const viewer = new SkinViewer({
      canvas,
      width: 240,
      height: 240,
      skin: skinUrl || steveSkinUrl,
      model: slim ? "slim" : "default",
      cape: capeUrl || undefined,
    });

    viewer.zoom = 0.88;
    viewer.autoRotate = true;
    viewer.autoRotateSpeed = 0.45;
    viewer.controls.enableZoom = false;
    viewer.controls.enablePan = false;
    viewer.animation = new IdleAnimation();

    viewerRef.current = viewer;

    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer
      .loadSkin(skinUrl || steveSkinUrl, {
        model: slim ? "slim" : "default",
      })
      .catch(() => {
        viewer.loadSkin(steveSkinUrl, { model: "default" }).catch(() => {});
      });
  }, [skinUrl, slim]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (capeUrl) {
      viewer.loadCape(capeUrl).catch(() => {});
    } else {
      viewer.resetCape();
    }
  }, [capeUrl]);

  return (
    <canvas
      ref={canvasRef}
      width={240}
      height={240}
      className="skin-3d-canvas"
      title="Потяните, чтобы повернуть скин"
    />
  );
}
