"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const A4_WIDTH = 794;
const A4_HEIGHT = 1123;

export function A4PreviewScaler({ children }: { children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    function updateScale() {
      const availableWidth = Math.max(0, container!.clientWidth - 24);
      setScale(Math.min(1, availableWidth / A4_WIDTH));
    }

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="a4-scale-container">
      <div
        className="a4-scale-shell"
        style={{ width: A4_WIDTH * scale, height: A4_HEIGHT * scale }}
      >
        <div
          className="a4-scale-inner"
          style={{
            width: A4_WIDTH,
            height: A4_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

