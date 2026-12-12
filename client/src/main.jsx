import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import './index.css';

const appUrl = new URL(window.location.href);
if (appUrl.searchParams.has('_loomaReload')) {
  appUrl.searchParams.delete('_loomaReload');
  window.history.replaceState(window.history.state, '', appUrl.href);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);
