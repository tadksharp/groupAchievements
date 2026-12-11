// Shown for any URL that matches no route.
import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <section className="notice not-found">
      <h1 className="page-title">Page not found</h1>
      <p>That page does not exist. <Link to="/">Go home</Link>.</p>
    </section>
  );
}
