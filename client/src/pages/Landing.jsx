// Public landing page. The two buttons are wired up in a later task.

export default function Landing() {
  return (
    <section>
      <h1>Achievement Challenges</h1>
      <p>
        Sync your Steam achievements, build challenges (curated, shareable sets of achievements
        that can span multiple games), and earn custom mod achievements that mod authors define
        through a public API.
      </p>
      <div className="button-row">
        <button disabled>Sign in with Steam</button>
        <button disabled>Try the demo account</button>
      </div>
    </section>
  );
}
