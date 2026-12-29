interface LocationCounts {
  siteId: string | null;
  joined: number;
  completed: number;
  waiting: number;
  home: number;
}

/** One line for a location. Programs with no recorded location have no members. */
export function locationCounts(item: LocationCounts): string {
  return [
    `Joined through this location: ${item.joined}`,
    `Completed: ${item.completed}`,
    `Waiting now: ${item.waiting}`,
    ...(item.siteId ? [`Members taking part anywhere: ${item.home}`] : []),
  ].join(' · ');
}
