"use client";

import { useEffect } from "react";

interface PreHydrationCapture {
  values: Map<Element, string>;
  activeEl: Element | null;
  cleanup?: () => void;
}

declare global {
  interface Window {
    __vimsPreHydration?: PreHydrationCapture;
  }
}

type ReactTrackedElement = (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) & {
  _valueTracker?: {
    setValue: (value: string) => void;
  };
};

function syncReactControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;

  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  const tracked = el as ReactTrackedElement;
  const sentinel = value === "" ? "__vims_reset__" : "";

  if (tracked._valueTracker) {
    tracked._valueTracker.setValue(sentinel);
  }

  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }

  const eventName = el instanceof HTMLSelectElement ? "change" : "input";
  el.dispatchEvent(new Event(eventName, { bubbles: true }));
}

/**
 * Preserves anything a user typed into an input/textarea during the brief window
 * between SSR HTML paint and React client hydration (especially on mobile / tunnels).
 */
export function HydrationInputSync() {
  useEffect(() => {
    const capture = window.__vimsPreHydration;
    if (!capture) return;

    capture.cleanup?.();

    const activeBefore = capture.activeEl;
    const entries = Array.from(capture.values.entries());
    capture.values.clear();
    capture.activeEl = null;
    delete window.__vimsPreHydration;

    if (entries.length === 0) return;

    const raf = window.requestAnimationFrame(() => {
      for (const [el, value] of entries) {
        if (
          el.isConnected &&
          (el instanceof HTMLInputElement ||
            el instanceof HTMLTextAreaElement ||
            el instanceof HTMLSelectElement)
        ) {
          syncReactControlValue(el, value);
        }
      }

      if (
        activeBefore &&
        activeBefore.isConnected &&
        activeBefore instanceof HTMLElement &&
        document.activeElement !== activeBefore
      ) {
        activeBefore.focus({ preventScroll: true });
      }
    });

    return () => window.cancelAnimationFrame(raf);
  }, []);

  return null;
}
