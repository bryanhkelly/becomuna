import type { Config } from '../../config.js';
import { failureForLog } from '../../foundation/errors.js';
import { loadEmailProvider } from './configuration.js';
import type {
  DispatchPassOptions,
  DispatchPassResult,
} from './dispatch-pass.js';
import {
  communicationsLaneFailures,
  dispatchPassInterrupted,
} from './dispatch-pass.js';
import {
  notificationEmailSettings,
  webOriginSetting,
} from './notification-dispatch-repository.js';

const batchSize = 20;

/** The first https origin allowed to call the API: the web application. */
function browserOrigin(config: Config): string | undefined {
  return config.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .find((origin) => origin.startsWith('https://'));
}

/**
 * What the API needs to send queued email itself, or why it does not. It runs
 * on a deployed service with email configured, from the settings the API
 * already has: the account sender, the web origin and Render's own URL. The
 * COMMUNICATIONS_* and BECOMUNA_*_ORIGIN settings take precedence.
 */
export function apiEmailSettings(
  config: Config,
  environment: NodeJS.ProcessEnv = process.env,
): { options: DispatchPassOptions } | { off: string; problem: boolean } {
  const choice = environment['BECOMUNA_EMAIL_DISPATCH']?.trim();
  if (choice === 'off') return { off: 'turned off', problem: false };
  // A development API may point at a shared database, so it sends only when
  // told to.
  if (
    choice !== 'on' &&
    config.NODE_ENV !== 'production' &&
    config.RENDER !== 'true'
  ) {
    return { off: 'not a deployed service', problem: false };
  }
  try {
    const provider = loadEmailProvider(environment);
    if (!provider)
      return { off: 'no email provider is configured', problem: false };
    const effective: NodeJS.ProcessEnv = {
      ...environment,
      COMMUNICATIONS_NOTIFICATION_SENDER:
        environment['COMMUNICATIONS_NOTIFICATION_SENDER']?.trim() ||
        environment['AUTH_EMAIL_FROM'],
      BECOMUNA_WEB_ORIGIN:
        environment['BECOMUNA_WEB_ORIGIN']?.trim() ||
        config.PUBLIC_APP_ORIGIN ||
        browserOrigin(config),
      BECOMUNA_API_ORIGIN:
        environment['BECOMUNA_API_ORIGIN']?.trim() ||
        environment['RENDER_EXTERNAL_URL'],
    };
    const notifications = notificationEmailSettings(effective);
    const origin = webOriginSetting(effective);
    if (!notifications || !origin) {
      return {
        off: 'no sender or web origin is configured: set COMMUNICATIONS_NOTIFICATION_SENDER or AUTH_EMAIL_FROM, and BECOMUNA_WEB_ORIGIN or PUBLIC_APP_ORIGIN',
        problem: true,
      };
    }
    return {
      options: {
        provider,
        origin,
        unsubscribeOrigin: notifications.unsubscribeOrigin,
        notifications,
        limit: batchSize,
      },
    };
  } catch (error) {
    return {
      off: error instanceof Error ? error.message : 'invalid configuration',
      problem: true,
    };
  }
}

/** In-app jobs run in production even without a provider. Development
 * remains opt-in, and an operator can delegate these jobs to a dedicated worker. */
export function apiReminderEnabled(
  config: Config,
  environment: NodeJS.ProcessEnv = process.env,
) {
  const mode = environment['BECOMUNA_REMINDER_DISPATCH']?.trim();
  return (
    mode !== 'off' &&
    (mode === 'on' ||
      config.NODE_ENV === 'production' ||
      config.RENDER === 'true')
  );
}

export interface EmailLoopTiming {
  /** From a change to the pass that sends its email. */
  afterChange: number;
  /** Least time between the end of one pass and the start of the next. */
  gap: number;
  /** After a pass that stopped early or was refused; retries wait 2 minutes. */
  retry: number;
  /** With nothing happening. Calendar reminders need at most 15 minutes. */
  idle: number;
}

const defaultTiming: EmailLoopTiming = {
  afterChange: 2_000,
  gap: 10_000,
  retry: 150_000,
  idle: 15 * 60_000,
};

export interface EmailLoopLog {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
}

export interface EmailLoop {
  /** Something may have queued email; send it soon. */
  wake(): void;
  /** Starts no more messages and waits for the one being sent. */
  stop(): Promise<void>;
}

function emailPasses(result: DispatchPassResult) {
  return [
    result.campaigns,
    result.notifications,
    result.digests,
    result.guestInvitations,
  ].filter((pass) => pass !== null);
}

/**
 * Sends queued email from the API process, one pass at a time. A successful
 * write wakes it, so an invitation goes out within seconds, and the slow idle
 * check covers reminders and retries while letting the database sleep between
 * checks.
 */
export function startEmailLoop(
  pass: (stopping: () => boolean) => Promise<DispatchPassResult>,
  log: EmailLoopLog,
  timing: EmailLoopTiming = defaultTiming,
): EmailLoop {
  let timer: NodeJS.Timeout | undefined;
  let dueAt = Infinity;
  let running: Promise<void> | undefined;
  let woken = false;
  let stopped = false;
  let failing: string | undefined;
  let notBefore = 0;

  const schedule = (delay: number) => {
    if (stopped) return;
    const at = Math.max(Date.now() + delay, notBefore);
    if (at >= dueAt) return;
    clearTimeout(timer);
    dueAt = at;
    timer = setTimeout(start, Math.max(at - Date.now(), 0));
    timer.unref();
  };

  const runOnce = async () => {
    let next = timing.idle;
    try {
      const result = await pass(() => stopped);
      const passes = emailPasses(result);
      const interrupted = dispatchPassInterrupted(result);
      if (interrupted) {
        log.warn({ result }, 'Queued email: the pass stopped early.');
      } else if (passes.some((one) => one.claimed > 0)) {
        log.info({ result }, 'Queued email: sent what was waiting.');
      }
      if (interrupted || passes.some((one) => one.rejected > 0)) {
        next = timing.retry;
      } else if (
        result.reminderBacklog ||
        (result.pushes?.claimed ?? 0) >= batchSize ||
        passes.some((one) => one.claimed >= batchSize)
      ) {
        next = 0;
      }
      failing = undefined;
    } catch (error) {
      const cause = error instanceof Error ? (error.cause ?? error) : error;
      const failure = failureForLog(cause);
      // Once per outage, not on every attempt; again when other parts fail.
      if (failing !== failure.message) {
        const lanes = communicationsLaneFailures(error);
        log.warn(
          lanes.length ? { lanes } : { err: failure },
          'Queued email: the pass failed.',
        );
      }
      failing = failure.message;
      next = timing.retry;
    }
    notBefore = Date.now() + timing.gap;
    running = undefined;
    schedule(woken ? 0 : next);
  };

  const start = () => {
    dueAt = Infinity;
    woken = false;
    running = runOnce();
  };

  schedule(timing.afterChange);
  return {
    wake() {
      // A change during a pass may have come too late for it.
      if (running) woken = true;
      else schedule(timing.afterChange);
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
