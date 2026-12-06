'use client';
import { type ReactNode, useEffect, useRef } from 'react';
import { type ClientEventName, track } from '../../lib/analytics';

/** Records one view event when the page mounts (storefront pages are cached, Q164). */
export function TrackView({
  name,
  shopSlug,
  props,
}: {
  name: ClientEventName;
  shopSlug: string;
  props?: Record<string, string>;
}) {
  const key = JSON.stringify(props ?? {});
  useEffect(() => {
    track(name, shopSlug, JSON.parse(key) as Record<string, string>);
  }, [name, shopSlug, key]);
  return null;
}

/** Records the event once, the first time half of the children are on screen. */
export function TrackInView({
  name,
  shopSlug,
  props,
  children,
}: {
  name: ClientEventName;
  shopSlug: string;
  props?: Record<string, string>;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(props ?? {});
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          track(name, shopSlug, JSON.parse(key) as Record<string, string>);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [name, shopSlug, key]);
  return <div ref={ref}>{children}</div>;
}
