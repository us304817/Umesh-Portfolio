
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { pageMarkup } from './pageMarkup';
import './styles.css';

function Portfolio() {
  useEffect(() => {
    let cancelled = false;

    const base = import.meta.env.BASE_URL;

    const files = [
      `${base}js/legacy-0.js`,
      `${base}js/legacy-1.mjs`,
      `${base}js/legacy-2.js`,
      `${base}js/legacy-3.js`
    ];

    const loadNext = (index) => {
      if (cancelled || index >= files.length) return;

      const script = document.createElement('script');

      script.src = files[index];

      if (files[index].endsWith('.mjs')) {
        script.type = 'module';
      }

      script.onload = () => loadNext(index + 1);

      script.onerror = () => {
        console.error(
          'Could not load portfolio script:',
          files[index]
        );
      };

      document.body.appendChild(script);
    };

    loadNext(0);

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      id="react-portfolio-root"
      dangerouslySetInnerHTML={{ __html: pageMarkup }}
    />
  );
}

createRoot(document.getElementById('root')).render(<Portfolio />);
