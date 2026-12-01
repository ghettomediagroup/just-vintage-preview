/** Entry for preview-lab.html (development only; production builds only index.html). */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/global.css';
import { LabApp } from './LabApp';

createRoot(document.getElementById('lab-root')!).render(
  <StrictMode>
    <LabApp />
  </StrictMode>,
);
