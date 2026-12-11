import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Settings2 } from 'lucide-react';
import { usePaneVisible } from './Panes';

/** Portal out of the blurred composer: filters create a containing/stacking
 * context, so a fixed or absolute child can still sit beneath the rail. */
export default function ComposerSettings({ children, onOpen }: { children: ReactNode; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, bottom: 8, width: 280, maxHeight: 520 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const visible = usePaneVisible();

  useEffect(() => { if (!visible) setOpen(false); }, [visible]);
  useLayoutEffect(() => {
    if (!open || !visible) return;
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      if (!anchor) return;
      const viewport = window.visualViewport;
      const leftEdge = (viewport?.offsetLeft ?? 0) + 8;
      const rightEdge = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - 8;
      const topEdge = (viewport?.offsetTop ?? 0) + 8;
      const workspace = trigger.current?.closest('[data-chat-workspace]')?.getBoundingClientRect();
      const leftBound = Math.max(leftEdge, (workspace?.left ?? 0) + 8);
      const width = Math.min(280, rightEdge - leftBound);
      setPosition({ left: Math.max(leftBound, Math.min(anchor.left, rightEdge - width)),
        bottom: window.innerHeight - anchor.top + 8, width,
        maxHeight: Math.max(0, Math.min(520, anchor.top - topEdge - 8)) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    const observer = new ResizeObserver(place);
    if (trigger.current) observer.observe(trigger.current);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      observer.disconnect();
    };
  }, [open, visible]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    panel.current?.focus();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return <>
    <button ref={trigger} className="pill pill-icon composer-settings-trigger" aria-label="Chat settings" title="Chat settings"
      aria-expanded={open && visible} aria-controls={open && visible ? id : undefined}
      onClick={() => { if (!open) onOpen(); setOpen(value => !value); }}><Settings2 size={15} /></button>
    {open && visible && createPortal(<div id={id} ref={panel} tabIndex={-1} role="region" aria-label="Chat settings"
      className="card p-3 flex flex-col gap-2 composer-menu composer-settings-popover"
      style={{ position: 'fixed', zIndex: 120, ...position }}>{children}</div>, document.body)}
  </>;
}
