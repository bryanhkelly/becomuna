interface CompletionAttempt {
  eventKey: string;
  occurredAt: string;
  idempotencyKey: string;
  eventAccepted: boolean;
}

/** Retain exact command identities across ambiguous and partial failures. */
export function createStudyJournal(
  nextId: () => string = () => crypto.randomUUID(),
  now: () => string = () => new Date().toISOString(),
) {
  const starts = new Map<
    string,
    { clientId: string; idempotencyKey: string }
  >();
  const completions = new Map<string, Map<string, CompletionAttempt>>();
  return {
    start(enrollmentId: string) {
      let attempt = starts.get(enrollmentId);
      if (!attempt) {
        attempt = { clientId: nextId(), idempotencyKey: nextId() };
        starts.set(enrollmentId, attempt);
      }
      return attempt;
    },
    acceptStart(enrollmentId: string) {
      starts.delete(enrollmentId);
    },
    completion(studyId: string, activityId: string) {
      let activities = completions.get(studyId);
      if (!activities) {
        activities = new Map();
        completions.set(studyId, activities);
      }
      let attempt = activities.get(activityId);
      if (!attempt) {
        attempt = {
          eventKey: nextId(),
          occurredAt: now(),
          idempotencyKey: nextId(),
          eventAccepted: false,
        };
        activities.set(activityId, attempt);
      }
      return attempt;
    },
    end(studyId: string) {
      completions.delete(studyId);
    },
  };
}
