// Test helper: start the Express app on a random free port so tests can call it with fetch.

export function startTestServer(app) {
  return new Promise((resolve) => {
    // Port 0 asks the OS for any free port.
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}
