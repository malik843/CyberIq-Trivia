"use client";

import { useEffect, useRef } from "react";

export default function WelcomeAnimation() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPlayback = () => {
      if (!video) return;
      if (preference.matches) video.pause();
      else void video.play().catch(() => { /* Autoplay can be blocked by a browser. */ });
    };
    syncPlayback();
    preference.addEventListener("change", syncPlayback);
    return () => {
      preference.removeEventListener("change", syncPlayback);
      video?.pause();
    };
  }, []);

  return (
    <>
      <video
        ref={videoRef}
        className="welcome-animation"
        src="/welcome-animation.mp4"
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
      />
    </>
  );
}
