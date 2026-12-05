import '@becomuna/brentwood/styles.css';
import './app.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app.js';
import { ApiContextProvider } from './lib/api-context.js';
import { SessionProvider } from './lib/session.js';

const root = document.getElementById('root');
if (!root) throw new Error('Application root element is missing.');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <ApiContextProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </ApiContextProvider>
    </BrowserRouter>
  </StrictMode>,
);
