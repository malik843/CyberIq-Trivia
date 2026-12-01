"use client";

import { useMemo } from "react";
import { encode } from "uqr";

type QrCodeProps = {
  value: string;
  label: string;
  className?: string;
};

export default function QrCode({ value, label, className }: QrCodeProps) {
  const { size, path } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 2 });
    const segments: string[] = [];
    for (let y = 0; y < qr.size; y += 1) {
      const row = qr.data[y];
      for (let x = 0; x < qr.size; x += 1) {
        if (row[x]) segments.push(`M${x},${y}h1v1h-1z`);
      }
    }
    return { size: qr.size, path: segments.join("") };
  }, [value]);

  return (
    <svg
      className={className}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#142033" />
    </svg>
  );
}
