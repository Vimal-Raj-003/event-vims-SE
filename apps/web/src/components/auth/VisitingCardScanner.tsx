"use client";

import { useEffect, useRef, useState } from "react";

interface VisitingCardScannerProps {
  onCapture: (file: File) => void;
  onCancel: () => void;
  onFallbackUpload: () => void;
}

export function VisitingCardScanner({
  onCapture,
  onCancel,
  onFallbackUpload,
}: VisitingCardScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Live camera is not supported in this browser. Use photo upload instead.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            "Camera permission was blocked or unavailable. You can still capture using your phone camera or gallery.",
          );
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  function handleCapture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    setCapturing(true);

    // Crop ONLY the visiting-card rectangle (86% width, 1.75:1 aspect ratio) centered in frame
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const cropW = Math.round(vw * 0.88);
    const cropH = Math.min(vh, Math.round(cropW / 1.65));
    const sx = Math.round((vw - cropW) / 2);
    const sy = Math.round((vh - cropH) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = cropW;
    canvas.height = cropH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCapturing(false);
      return;
    }

    ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, cropW, cropH);

    canvas.toBlob(
      (blob) => {
        setCapturing(false);
        if (!blob) return;
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const file = new File([blob], "visiting-card.jpg", { type: "image/jpeg" });
        onCapture(file);
      },
      "image/jpeg",
      0.95,
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/70 backdrop-blur-md">
        <div>
          <p className="text-sm font-bold">Scan Visiting Card</p>
          <p className="text-[11px] text-white/70">Align the card inside the frame</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold hover:bg-white/25"
        >
          Close
        </button>
      </div>

      {/* Viewfinder */}
      <div className="relative flex-1 overflow-hidden flex items-center justify-center bg-black">
        {cameraError ? (
          <div className="max-w-xs px-6 text-center space-y-4">
            <p className="text-sm text-white/85">{cameraError}</p>
            <button
              type="button"
              onClick={onFallbackUpload}
              className="w-full rounded-2xl bg-primary py-3 text-sm font-bold text-white"
            >
              Open Phone Camera / Gallery
            </button>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />

            {/* Google-Lens style dark mask & glowing card frame */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative w-[88%] max-w-md aspect-[1.65/1] rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]">
                {/* 4 glowing corner brackets */}
                <span className="absolute -top-0.5 -left-0.5 h-7 w-7 rounded-tl-2xl border-t-4 border-l-4 border-emerald-400" />
                <span className="absolute -top-0.5 -right-0.5 h-7 w-7 rounded-tr-2xl border-t-4 border-r-4 border-emerald-400" />
                <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-2xl border-b-4 border-l-4 border-emerald-400" />
                <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-2xl border-b-4 border-r-4 border-emerald-400" />

                {/* Animated scan laser line */}
                {ready && (
                  <div className="absolute inset-x-2 top-2 bottom-2 overflow-hidden rounded-xl">
                    <div
                      className="h-0.5 w-full bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_2px_rgba(52,211,153,0.9)] animate-bounce"
                      style={{ animationDuration: "2.2s" }}
                    />
                  </div>
                )}

                <div className="absolute -bottom-9 inset-x-0 text-center">
                  <span className="rounded-full bg-black/65 px-3 py-1 text-[11px] font-medium text-white/90">
                    Hold steady in good light — auto-crops card area
                  </span>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Bottom shutter controls */}
      {!cameraError && (
        <div className="flex items-center justify-between px-6 py-5 bg-black/85 backdrop-blur-md">
          <button
            type="button"
            onClick={onFallbackUpload}
            className="rounded-xl bg-white/15 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            🖼️ Gallery
          </button>

          <button
            type="button"
            disabled={!ready || capturing}
            onClick={handleCapture}
            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-emerald-500 shadow-lg shadow-emerald-500/40 active:scale-95 disabled:opacity-40"
            aria-label="Capture visiting card"
          >
            <span className="h-11 w-11 rounded-full bg-white" />
          </button>

          <div className="w-20 text-right text-[11px] text-white/60">
            {ready ? "OCR Ready" : "Starting…"}
          </div>
        </div>
      )}
    </div>
  );
}
