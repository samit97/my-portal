import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ToastProvider } from './ui';
import './styles.css';

// Theme before first paint: saved choice, else the device's setting.
const saved = localStorage.getItem('theme');
document.documentElement.dataset.theme = saved === 'dark' || (!saved && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
      <ToastProvider><App /></ToastProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
