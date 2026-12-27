import { Button, Drawer } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';

/** A button that opens one form beside the records it adds to. */
export function DrawerAction({
  label,
  title,
  description,
  variant = 'outline',
  children,
}: {
  label: string;
  title: string;
  description: string;
  variant?: 'default' | 'outline';
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Drawer
        title={title}
        description={description}
        open={open}
        onClose={() => setOpen(false)}
      >
        {children}
      </Drawer>
    </>
  );
}
