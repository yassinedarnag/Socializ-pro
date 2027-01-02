import {createRoot} from 'react-dom/client';
import {loadLanguage} from './i18n/index.ts';
import './index.css';

// The language comes first: the lists of labels in the screens are made while they load.
void loadLanguage().then(async () => {
  const {default: App} = await import('./App.tsx');
  createRoot(document.getElementById('root')!).render(<App />);
});
