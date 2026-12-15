import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ThemeButton } from './ThemeButton';

const REPO = 'https://github.com/mozabes/ygg-animation';
export const STORYBOOK = `${import.meta.env.BASE_URL}storybook/`;

export function Layout() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
    else document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [pathname, hash]);

  // On a phone the links sit behind a menu button; a new page, Escape or a click outside closes it.
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setMenuOpen(false), [pathname, hash]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <header ref={headerRef} className={menuOpen ? 'site-header open' : 'site-header'}>
        <div className="container">
          <Link to="/" className="brand" aria-label="ygg-animation, home"><i /> <span className="brand-name">ygg-animation</span></Link>
          <nav id="site-nav" className="nav" aria-label="Main" onClick={(e) => (e.target as HTMLElement).closest('a') && setMenuOpen(false)}>
            <NavLink to="/learn">Learn</NavLink>
            <NavLink to="/agents">For agents</NavLink>
            <NavLink to="/roadmap" className="hide-sm">Roadmap</NavLink>
            <a href={STORYBOOK}>Storybook</a>
            <a href={REPO}>GitHub</a>
          </nav>
          <ThemeButton />
          <button
            ref={menuButtonRef}
            type="button"
            className="menu-button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
      </header>
      <main id="main"><Outlet /></main>
      <footer className="site-footer">
        <div className="container">
          <div className="cols">
            <div>
              <Link to="/" className="brand" style={{ color: 'inherit' }}><i /> ygg-animation</Link>
              <p style={{ marginTop: 12, color: 'var(--code-mute)', maxWidth: 340 }}>
                Small files in, beautiful animation out.
              </p>
            </div>
            <div><h4>Docs</h4><Link to="/learn">Learn</Link><Link to="/agents">For agents</Link><Link to="/agents/reference">.ygga reference</Link><Link to="/roadmap">Roadmap</Link></div>
            <div><h4>Project</h4><a href={REPO}>GitHub</a><a href={STORYBOOK}>Storybook</a><a href={`${REPO}/issues`}>Issues</a></div>
            <div><h4>For machines</h4><a href={`${import.meta.env.BASE_URL}llms.txt`}>llms.txt</a><a href={`${import.meta.env.BASE_URL}llms-full.txt`}>llms-full.txt</a></div>
          </div>
          <p className="fine">MIT licensed. Made by <a href="https://mikeobrien.io">Mike O'Brien</a>.</p>
        </div>
      </footer>
    </>
  );
}
