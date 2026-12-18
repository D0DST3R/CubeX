import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export function useFileDrop(
  enabled: boolean,
  onDrop: (paths: string[]) => void | Promise<void>
): boolean {
  const [isDragging, setIsDragging] = useState(false);
  const cbRef = useRef(onDrop);
  cbRef.current = onDrop;

  useEffect(() => {
    if (!enabled) {
      setIsDragging(false);
      return;
    }
    let active = true;
    const unlistenPromise = getCurrentWebview().onDragDropEvent((event) => {
      if (!active) return;
      if (event.payload.type === "over" || event.payload.type === "enter") {
        setIsDragging(true);
      } else if (event.payload.type === "leave") {
        setIsDragging(false);
      } else if (event.payload.type === "drop") {
        setIsDragging(false);
        const paths = event.payload.paths;
        if (paths && paths.length > 0) {
          cbRef.current(paths);
        }
      }
    });

    return () => {
      active = false;
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, [enabled]);

  return isDragging;
}
