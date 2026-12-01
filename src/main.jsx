import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { pageMarkup } from './pageMarkup';
import './styles.css';

function Portfolio() {
  useEffect(() => {
    let cancelled = false;
    const files = [
      '/js/legacy-0.js',
      '/js/legacy-1.mjs',
      '/js/legacy-2.js',
      '/js/legacy-3.js'
    ];
    const loadNext = (index) => {
      if (cancelled || index >= files.length) return;
      const script = document.createElement('script');
      script.src = files[index];
      if (files[index].endsWith('.mjs')) script.type = 'module';
      script.onload = () => loadNext(index + 1);
      script.onerror = () => console.error('Could not load portfolio script:', files[index]);
      document.body.appendChild(script);
    };
    loadNext(0);
    return () => { cancelled = true; };
  }, []);

  return <div id="react-portfolio-root" dangerouslySetInnerHTML={{ __html: pageMarkup }} />;
}

createRoot(document.getElementById('root')).render(<Portfolio />);
