const http = require('http');
const app = require('./app');
const { initSocket } = require('./shared/socket');
const { env } = require('./config/env');

const PORT = env.PORT || 4000;

async function start() {
  const server = http.createServer(app);

  // Initialize Socket.io on top of HTTP server
  initSocket(server);

  server.listen(PORT, '0.0.0.0', () => {
    // eslint-disable-next-line no-console
    console.log(`ConnectMyTask API listening on port ${PORT}`);
  });

  // Pay providers whose requester left a completed job unconfirmed for 24 hours.
  // Also runs when task pages and dashboards load; this covers quiet periods.
  // Same timer: remind requesters 24h / 2h before the deadline when bids are waiting,
  // and expire tasks whose deadline passed with nobody assigned.
  const { runAutoRelease, runExpiryJob } = require('./modules/tasks/service');
  setInterval(() => { runAutoRelease(); runExpiryJob(); }, 10 * 60 * 1000).unref();
}

start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start server', err);
  process.exit(1);
});
