import { StrictMode, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, useLocation } from 'react-router-dom';
import { LinkProvider, matchHref } from '@mozabes/ygg-ui';
import { App } from './App';
import '@mozabes/ygg-ui/styles';
import './theme.css';
import './styles.css';

const BASE = import.meta.env.BASE_URL;

/** ygg-ui's links through the router. Storybook and the .txt files are served beside the app, not by it. */
function RouterLink({ href = '', ...rest }: ComponentProps<'a'>) {
  if (href.startsWith('#') || href.startsWith(`${BASE}storybook`) || href.endsWith('.txt')) return <a href={href} {...rest} />;
  return <Link to={href} {...rest} />; // ygg-allow: the adapter itself
}

function Root() {
  const { pathname } = useLocation();
  return (
    <LinkProvider component={RouterLink} isActive={(href, end) => matchHref(pathname, href, end)}>
      <App />
    </LinkProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={BASE.replace(/\/$/, '')}>
      <Root />
    </BrowserRouter>
  </StrictMode>,
);
