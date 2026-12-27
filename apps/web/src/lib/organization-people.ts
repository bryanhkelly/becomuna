import type { ReactNode } from 'react';

/** One organization's directory, opened as a part of People. */
export interface OrganizationPeopleProps {
  organizationId: string;
  organizationName: string;
  actions: ReactNode;
  /** The rest of People, so it stays one choice away. */
  placeGroups: readonly {
    id: string;
    title?: string;
    items: readonly { id: string; label: string }[];
  }[];
  onSelectPlace: (id: string) => void;
}
