import { useEffect, useRef, useState } from 'react';

export function useWorkspaceMenu<T extends HTMLElement = HTMLButtonElement>() {
  const trigger = useRef<T>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const element = trigger.current;
    if (!open || !element) return;
    const doc = element.ownerDocument;
    const fullscreen = doc.fullscreenElement;
    if (!fullscreen?.contains(element)) return;

    // WebKit can consume Escape before the menu sees it and move the portal out of fullscreen.
    function onChange() {
      if (doc.fullscreenElement === fullscreen) return;
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    doc.addEventListener('fullscreenchange', onChange);
    return () => doc.removeEventListener('fullscreenchange', onChange);
  }, [open]);

  return { trigger, open, onOpenChange: setOpen };
}
