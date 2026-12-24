const { processDeadlines } = require('../services/deadlineService');

function startDeadlineWorker(intervalMs = 60000) {
  const timer = setInterval(() => {
    processDeadlines().catch((err) => {
      console.error('Deadline worker error:', err.message);
    });
  }, intervalMs);
  return () => clearInterval(timer);
}

module.exports = { startDeadlineWorker };
