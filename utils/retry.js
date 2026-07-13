// =============================================================================
// GFGHub – Retry Queue Utility
// Manages a persistent queue of failed/pending sync operations
// Implements exponential backoff and deduplication
//
// ARCHITECTURE NOTE: processPending() uses a direct import of the sync
// function rather than chrome.runtime.sendMessage because a service worker
// cannot send messages to itself reliably.
// =============================================================================

import { Storage } from './storage.js';
import { Logger } from './logger.js';

const logger = new Logger('RetryQueue');

const QUEUE_KEY = 'pendingQueue';
const MAX_RETRIES = 5;
const BASE_DELAY_MS = 2000; // 2 seconds

// Lazy-loaded sync function to avoid circular imports
// Set by service-worker.js via RetryQueue.setSyncFunction()
let _syncFn = null;

export const RetryQueue = {

  /**
   * Provide the sync function to use during retry processing.
   * Called once during service worker initialization.
   * @param {function} fn – async (submissionData) => result
   */
  setSyncFunction(fn) {
    _syncFn = fn;
  },

  /**
   * Add a submission to the pending queue.
   * @param {Object} submissionData
   * @param {string} reason – Why it was queued
   */
  async enqueue(submissionData, reason = 'unknown') {
    const queue = await this.getQueue();

    // Dedup by submission ID
    const id = submissionData.submissionId;
    if (id && queue.some(item => item.submissionData.submissionId === id)) {
      logger.debug('Already in queue – skipping duplicate', id);
      return;
    }

    const entry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      submissionData,
      reason,
      retries: 0,
      nextRetryAt: Date.now() + BASE_DELAY_MS,
      queuedAt: new Date().toISOString(),
      lastError: reason,
    };

    queue.push(entry);
    await Storage.set(QUEUE_KEY, queue);
    logger.info('Submission queued', { id: entry.id, reason, problem: submissionData?.problemTitle });
  },

  /**
   * Get all pending items.
   * @returns {Promise<Array>}
   */
  async getQueue() {
    return (await Storage.get(QUEUE_KEY)) || [];
  },

  /**
   * Get the count of pending items.
   * @returns {Promise<number>}
   */
  async getPendingCount() {
    const queue = await this.getQueue();
    return queue.length;
  },

  /**
   * Process all pending items that are due for retry.
   * Called by the alarm handler every 5 minutes and on browser startup.
   */
  async processPending() {
    if (!_syncFn) {
      logger.warn('processPending called before syncFn was set – skipping');
      return { processed: 0, remaining: 0 };
    }

    const queue = await this.getQueue();
    if (queue.length === 0) {
      logger.debug('No pending syncs to retry');
      return { processed: 0, remaining: 0 };
    }

    logger.info(`Processing ${queue.length} pending sync(s)`);
    const now = Date.now();
    const remaining = [];
    let processed = 0;

    for (const entry of queue) {
      // Not yet due for retry
      if (entry.nextRetryAt > now) {
        remaining.push(entry);
        continue;
      }

      // Exceeded max retries — drop
      if (entry.retries >= MAX_RETRIES) {
        logger.warn('Max retries reached – dropping', {
          id: entry.id,
          problem: entry.submissionData?.problemTitle,
          lastError: entry.lastError,
        });
        continue; // Don't push to remaining — drop it
      }

      try {
        logger.info('Retrying sync', {
          id: entry.id,
          attempt: entry.retries + 1,
          problem: entry.submissionData?.problemTitle,
        });

        const result = await _syncFn(entry.submissionData);

        if (result?.skipped) {
          logger.info('Retry: already synced (duplicate)', entry.id);
        } else {
          logger.info('Retry succeeded', { id: entry.id });
        }
        processed++;
        // Success — don't add back to remaining

      } catch (error) {
        entry.retries++;
        entry.lastError = error.message;
        entry.nextRetryAt = now + exponentialBackoff(entry.retries);
        logger.warn('Retry failed', {
          id: entry.id,
          attempt: entry.retries,
          nextRetry: new Date(entry.nextRetryAt).toISOString(),
          error: error.message,
        });
        remaining.push(entry);
      }
    }

    await Storage.set(QUEUE_KEY, remaining);
    logger.info('Retry processing complete', { processed, remaining: remaining.length });
    return { processed, remaining: remaining.length };
  },

  /**
   * Remove a specific entry by ID.
   * @param {string} entryId
   */
  async remove(entryId) {
    const queue = await this.getQueue();
    await Storage.set(QUEUE_KEY, queue.filter(e => e.id !== entryId));
  },

  /**
   * Clear the entire pending queue.
   */
  async clear() {
    await Storage.set(QUEUE_KEY, []);
  },
};

/**
 * Compute exponential backoff delay.
 * Caps at 30 minutes with jitter.
 */
function exponentialBackoff(retryCount) {
  const delay = BASE_DELAY_MS * Math.pow(2, retryCount);
  const jitter = Math.random() * 1000;
  return Math.min(delay + jitter, 30 * 60 * 1000); // max 30 min
}
