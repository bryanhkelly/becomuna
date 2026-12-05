export interface MeetingSchedule {
  deliveryMode?: string | null;
  state?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface MeetingAvailability {
  status:
    | 'eligible'
    | 'upcoming'
    | 'ended'
    | 'cancelled'
    | 'not_online'
    | 'staff_only'
    | 'unscheduled';
  canJoin: boolean;
  message: string | null;
}

/** Presentation eligibility only. The canonical API makes every join decision. */
export function meetingAvailability(
  meeting: MeetingSchedule,
  at: number,
  audience: 'learner' | 'staff' = 'staff',
): MeetingAvailability {
  if (
    meeting.deliveryMode &&
    !['online_live', 'blended', 'facilitated'].includes(meeting.deliveryMode)
  ) {
    return { status: 'not_online', canJoin: false, message: null };
  }
  if (audience === 'learner' && meeting.deliveryMode === 'facilitated') {
    return { status: 'staff_only', canJoin: false, message: null };
  }
  if (meeting.state && ['cancelled', 'canceled'].includes(meeting.state)) {
    return {
      status: 'cancelled',
      canJoin: false,
      message: 'This session was cancelled.',
    };
  }
  if (
    meeting.state &&
    ['completed', 'finished', 'closed'].includes(meeting.state)
  ) {
    return {
      status: 'ended',
      canJoin: false,
      message: 'This session has ended.',
    };
  }
  if (!meeting.startsAt || !meeting.endsAt) {
    return {
      status: 'unscheduled',
      canJoin: false,
      message: 'A scheduled time is required before a meeting can be opened.',
    };
  }
  const startsAt = Date.parse(meeting.startsAt);
  const endsAt = Date.parse(meeting.endsAt);
  if (
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    endsAt <= startsAt
  ) {
    return {
      status: 'unscheduled',
      canJoin: false,
      message: 'The session schedule is not available.',
    };
  }
  if (at < startsAt) {
    return {
      status: 'upcoming',
      canJoin: false,
      message: 'Meeting access opens when the scheduled session begins.',
    };
  }
  if (at >= endsAt) {
    return {
      status: 'ended',
      canJoin: false,
      message: 'This session has ended.',
    };
  }
  return { status: 'eligible', canJoin: true, message: null };
}
