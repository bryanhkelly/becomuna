import { createContext, useContext } from 'react';

/** A question on its way: its answer is not in the conversation yet. */
export interface AskPending {
  question: string;
  /** Null for the first question of a new conversation. */
  conversationId: string | null;
  /** Why no answer came back. The question may still have been answered. */
  problem: string | undefined;
}

/** One Ask for the signed-in person, shared by the side panel and /ask. */
export interface AskState {
  /** False until it is known, and for people who may not ask. */
  offered: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  conversationId: string;
  choose: (conversationId: string) => void;
  draft: string;
  setDraft: (draft: string) => void;
  pending: AskPending | undefined;
  /** Why the last question was not taken. The draft holds it again. */
  refusal: string | undefined;
  ask: (question: string) => void;
  /** Sends the same question again; Becomuna answers it only once. */
  resend: () => void;
}

export const AskContext = createContext<AskState | undefined>(undefined);

export function useAsk(): AskState {
  const ask = useContext(AskContext);
  if (!ask) throw new Error('Ask needs its provider.');
  return ask;
}
