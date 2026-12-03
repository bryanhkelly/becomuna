import '@becomuna/brentwood/styles.css';
import { Button } from '@becomuna/brentwood';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Package smoke root element is missing.');
}

createRoot(root).render(
  <StrictMode>
    <Button type="button">Brentwood package smoke</Button>
  </StrictMode>,
);
