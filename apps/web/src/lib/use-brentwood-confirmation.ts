import { useEffect, useRef, useState } from 'react';

/** Route-owned decision state; all visual and focus behavior belongs to Brentwood ActionDialog. */
export function useBrentwoodConfirmation() {
  const [message, setMessage] = useState<string>();
  const resolver = useRef<(confirmed: boolean) => void>(undefined);

  useEffect(() => {
    return () => {
      resolver.current?.(false);
      resolver.current = undefined;
    };
  }, []);

  function resolve(confirmed: boolean) {
    const settle = resolver.current;
    resolver.current = undefined;
    setMessage(undefined);
    settle?.(confirmed);
  }

  function ask(description: string): Promise<boolean> {
    if (resolver.current) return Promise.resolve(false);
    return new Promise<boolean>((settle) => {
      resolver.current = settle;
      setMessage(description);
    });
  }

  return {
    ask,
    dialog: {
      open: message !== undefined,
      title: 'Confirm action',
      description: message ?? '',
      confirmLabel: 'Confirm',
      onConfirm: () => resolve(true),
      onClose: () => resolve(false),
    },
  };
}
