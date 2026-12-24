/// <reference types="vite/client" />
import { createRoot } from 'react-dom/client';
import './styles.css';
import './r24css';
import './api';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
