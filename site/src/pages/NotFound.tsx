import { Link } from 'react-router-dom';
export function NotFound() {
  return (
    <div className="container" style={{ padding: '96px 28px' }}>
      <p className="eyebrow"><i /> 404</p>
      <h1>No such frame.</h1>
      <p className="lede" style={{ marginTop: 20 }}>That page isn't here. <Link to="/">Back to the start</Link>, or try <Link to="/learn">Learn</Link>.</p>
    </div>
  );
}
