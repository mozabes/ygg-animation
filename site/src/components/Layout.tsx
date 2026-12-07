import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

const REPO = 'https://github.com/mozabes/ygg-animation';
export const STORYBOOK = `${import.meta.env.BASE_URL}storybook/`;

export function Layout() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
    else document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [pathname, hash]);
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header className="site-header">
        <div className="container">
          <Link to="/" className="brand" aria-label="ygg-animation, home"><i /> <span className="brand-name">ygg-animation</span></Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/learn">Learn</NavLink>
            <NavLink to="/agents">For agents</NavLink>
            <NavLink to="/roadmap" className="hide-sm">Roadmap</NavLink>
            <a href={STORYBOOK}>Storybook</a>
            <a href={REPO}>GitHub</a>
          </nav>
        </div>
      </header>
      <main id="main"><Outlet /></main>
      <footer className="site-footer">
        <div className="container">
          <div className="cols">
            <div>
              <Link to="/" className="brand" style={{ color: 'inherit' }}><i /> ygg-animation</Link>
              <p style={{ marginTop: 12, color: 'var(--code-mute)', maxWidth: 340 }}>
                A vector animation format you can write by hand, and a player that keeps up with lottie-web.
              </p>
            </div>
            <div><h4>Docs</h4><Link to="/learn">Learn</Link><Link to="/agents">For agents</Link><Link to="/agents/reference">.ygga reference</Link><Link to="/roadmap">Roadmap</Link></div>
            <div><h4>Project</h4><a href={REPO}>GitHub</a><a href={STORYBOOK}>Storybook</a><a href={`${REPO}/issues`}>Issues</a></div>
            <div><h4>For machines</h4><a href={`${import.meta.env.BASE_URL}llms.txt`}>llms.txt</a><a href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</a></div>
          </div>
          <p className="fine">MIT licensed. Checked against lottie-web frame by frame; the numbers on this site were measured on one machine and are described where they appear.</p>
        </div>
      </footer>
    </>
  );
}
