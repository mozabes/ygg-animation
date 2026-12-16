import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Link, Navbar, SiteFooter, Text } from '@mozabes/ygg-ui';
import { ThemeButton } from './ThemeButton';

const REPO = 'https://github.com/mozabes/ygg-animation';
export const STORYBOOK = `${import.meta.env.BASE_URL}storybook/`;

const Brand = () => (
  <Link href="/" variant="muted" className="brand" aria-label="ygg-animation, home">
    <i /> ygg-animation
  </Link>
);

export function Layout() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
    else document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [pathname, hash]);

  return (
    <>
      {/* ygg-allow */}
      <a href="#main" className="skip">Skip to content</a>
      <Navbar sticky contained="custom" plainLinks collapseLinks linksAlign="end" navLabel="Main" brand={<Brand />} actions={<ThemeButton />}>
        <Link href="/learn" variant="muted">Learn</Link>
        <Link href="/agents" variant="muted">For agents</Link>
        <Link href="/roadmap" variant="muted">Roadmap</Link>
        <Link href={STORYBOOK} variant="muted">Storybook</Link>
        <Link href={REPO} variant="muted">GitHub</Link>
      </Navbar>
      <main id="main"><Outlet /></main>
      <SiteFooter
        className="site-footer"
        contained="custom"
        brand={
          <>
            <Brand />
            <Text tone="muted" className="footer-line">Small files in, beautiful animation out.</Text>
          </>
        }
        columns={[
          {
            title: 'Docs',
            links: [
              { label: 'Learn', href: '/learn' },
              { label: 'For agents', href: '/agents' },
              { label: '.ygga reference', href: '/agents/reference' },
              { label: 'Roadmap', href: '/roadmap' },
            ],
          },
          {
            title: 'Project',
            links: [
              { label: 'GitHub', href: REPO },
              { label: 'Storybook', href: STORYBOOK },
              { label: 'Issues', href: `${REPO}/issues` },
            ],
          },
          {
            title: 'For machines',
            links: [
              { label: 'llms.txt', href: `${import.meta.env.BASE_URL}llms.txt` },
              { label: 'llms-full.txt', href: `${import.meta.env.BASE_URL}llms-full.txt` },
            ],
          },
        ]}
      >
        <span>MIT licensed. Made by <Link href="https://mikeobrien.io">Mike O'Brien</Link>.</span>
      </SiteFooter>
    </>
  );
}
