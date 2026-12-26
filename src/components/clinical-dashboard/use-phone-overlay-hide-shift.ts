"use client";

import { useLayoutEffect } from "react";

import { phoneMediaQuery } from "@/components/clinical-dashboard/use-hide-on-scroll";

const hideShiftProperty = "--phone-overlay-hide-shift";
const headerStackSelector = ".phone-sticky-header-stack";

/**
 * Pixel length, as a positive number, for the phone overlay hide translation.
 *
 * While the stack is visible this tracks its border-box height, so the hide
 * transition has a real length to interpolate. While it is hidden the length
 * may only grow. A shrink — the bottom composer portaling out of the stack, a
 * late addon row — must not reduce it: `translate: 0 -100%` would retarget
 * toward zero and pull the chrome back into the viewport.
 */
export function nextPhoneOverlayHideShiftPx(currentShiftPx: number, measuredHeightPx: number, hidden: boolean) {
  if (!(measuredHeightPx > 0)) return hidden ? currentShiftPx : 0;
  if (!hidden) return measuredHeightPx;
  return Math.max(currentShiftPx, measuredHeightPx);
}

/**
 * Publishes `--phone-overlay-hide-shift` as a negative pixel length for the
 * phone overlay stacks. Above the phone breakpoint the inline value is removed
 * so the CSS seed is not left pointing at a phone measurement.
 */
export function usePhoneOverlayHideShift(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia(phoneMediaQuery);
    let shift = 0;
    let resizeObserver: ResizeObserver | null = null;
    let attributeObserver: MutationObserver | null = null;
    let mountObserver: MutationObserver | null = null;
    let observedStack: HTMLElement | null = null;

    const disconnectStackObservers = () => {
      resizeObserver?.disconnect();
      attributeObserver?.disconnect();
      resizeObserver = null;
      attributeObserver = null;
      observedStack = null;
    };

    const publish = () => {
      if (!media.matches) {
        shift = 0;
        root.style.removeProperty(hideShiftProperty);
        return;
      }
      const stack = document.querySelector<HTMLElement>(headerStackSelector);
      if (!stack) return;
      const hidden = stack.getAttribute("data-scroll-hidden") === "true";
      const measured = stack.getBoundingClientRect().height;
      shift = nextPhoneOverlayHideShiftPx(shift, measured, hidden);
      if (shift > 0) root.style.setProperty(hideShiftProperty, `${-shift}px`);
    };

    const attach = () => {
      if (!media.matches) return;
      const stack = document.querySelector<HTMLElement>(headerStackSelector);
      if (stack === observedStack) return;
      disconnectStackObservers();
      observedStack = stack;
      if (!stack) return;
      resizeObserver = new ResizeObserver(publish);
      resizeObserver.observe(stack);
      attributeObserver = new MutationObserver(publish);
      attributeObserver.observe(stack, { attributes: true, attributeFilter: ["data-scroll-hidden"] });
      publish();
    };

    const syncMedia = () => {
      if (media.matches) {
        attach();
        if (!mountObserver && document.body) {
          mountObserver = new MutationObserver(attach);
          mountObserver.observe(document.body, { childList: true, subtree: true });
        }
        return;
      }
      mountObserver?.disconnect();
      mountObserver = null;
      disconnectStackObservers();
      shift = 0;
      root.style.removeProperty(hideShiftProperty);
    };

    syncMedia();
    media.addEventListener("change", syncMedia);

    return () => {
      mountObserver?.disconnect();
      disconnectStackObservers();
      media.removeEventListener("change", syncMedia);
      root.style.removeProperty(hideShiftProperty);
    };
  }, []);
}
