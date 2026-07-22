// Background job scheduler for reminders.
// With REDIS_URL set: durable delayed jobs via BullMQ (survive restarts).
// Without it: in-process setTimeout fallback — fine for local dev and demos,
// but jobs are lost if the server restarts.
import { notify } from '../utils/notify.js';

const REDIS_URL = process.env.REDIS_URL;
const QUEUE_NAME = 'repairhub-jobs';

let queue = null;

const handlers = {
  // 1 hour before a scheduled appointment.
  appointment_reminder: async ({ customerUserId, technicianUserId, title, scheduledAt }) => {
    const when = new Date(scheduledAt).toLocaleString('en-NG');
    await notify(customerUserId, 'appointment_reminder', 'Upcoming repair appointment',
      `Reminder: your repair "${title}" is scheduled for ${when}.`);
    await notify(technicianUserId, 'appointment_reminder', 'Upcoming repair job',
      `Reminder: you have a repair job "${title}" scheduled for ${when}.`);
  },
  // 7 days before a warranty expires.
  warranty_expiry: async ({ customerUserId, title, expiresAt }) => {
    await notify(customerUserId, 'warranty_reminder', 'Warranty expiring soon',
      `The warranty on your repair "${title}" expires on ${new Date(expiresAt).toDateString()}.`);
  },
};

export async function initScheduler() {
  if (!REDIS_URL) {
    console.log('Scheduler: no REDIS_URL — using in-process timers (non-durable).');
    return;
  }
  const { Queue, Worker } = await import('bullmq');
  const { default: IORedis } = await import('ioredis');
  const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });
  queue = new Queue(QUEUE_NAME, { connection });
  new Worker(QUEUE_NAME, async (job) => {
    const handler = handlers[job.name];
    if (handler) await handler(job.data);
  }, { connection });
  console.log('Scheduler: BullMQ worker connected to Redis.');
}

export async function scheduleJob(name, runAt, data) {
  const delay = new Date(runAt).getTime() - Date.now();
  if (Number.isNaN(delay) || delay <= 0) return; // moment already passed — skip
  if (queue) {
    await queue.add(name, data, { delay, removeOnComplete: true, removeOnFail: true });
  } else {
    // setTimeout caps at ~24.8 days; longer delays only matter with Redis anyway.
    const timer = setTimeout(
      () => handlers[name]?.(data).catch((err) => console.error(`Job ${name} failed:`, err.message)),
      Math.min(delay, 2 ** 31 - 1)
    );
    timer.unref?.(); // never keep the process alive just for a reminder
  }
}
