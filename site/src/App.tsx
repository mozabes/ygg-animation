import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { LearnIndex, Lesson } from './pages/Learn';
import { Agents, Reference } from './pages/Agents';
import { Roadmap } from './pages/Roadmap';
import { ExampleSheet } from './pages/Sheet';
import { NotFound } from './pages/NotFound';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="learn" element={<LearnIndex />} />
        <Route path="learn/:slug" element={<Lesson />} />
        <Route path="agents" element={<Agents />} />
        <Route path="agents/reference" element={<Reference />} />
        <Route path="roadmap" element={<Roadmap />} />
        <Route path="sheet" element={<ExampleSheet />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
