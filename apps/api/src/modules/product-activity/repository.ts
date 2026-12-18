import { ApiError } from '../../foundation/errors.js';
import type { Sql } from '../../foundation/database.js';
import type { Principal } from '../../foundation/context.js';
import type { ProductActivityEvent } from './contracts.js';

export function recordProductActivity(
  sql: Sql,
  principal: Principal,
  clientId: string,
  event: ProductActivityEvent,
) {
  return sql
    .query<{ id: string }>(
      'SELECT becomuna_auth.record_product_activity($1,$2,$3,$4,$5,$6,$7,$8) AS id',
      [
        principal.sessionId,
        principal.digest,
        principal.grantId,
        clientId,
        event.eventId,
        event.kind,
        event.pageId,
        event.actionId ?? null,
      ],
    )
    .catch((error: unknown) => {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P0429'
      ) {
        throw new ApiError(
          429,
          'rate_limited',
          'Activity collection is temporarily limited.',
        );
      }
      throw error;
    });
}

export function readCurrentProductActivity(
  sql: Sql,
  digest: string,
  limit: number,
) {
  return sql.query<{
    id: string;
    event_kind: 'page_view' | 'action';
    page_id: string;
    action_id: string | null;
    received_at: Date;
  }>(
    'SELECT id,event_kind,page_id,action_id,received_at FROM becomuna_auth.read_current_product_activity($1,$2)',
    [digest, limit],
  );
}

export function eraseMyProductActivity(sql: Sql, principal: Principal) {
  return sql.query<{ erased: number }>(
    'SELECT becomuna_auth.erase_my_product_activity($1,$2) AS erased',
    [principal.sessionId, principal.digest],
  );
}

export function exportMyProductActivity(sql: Sql, principal: Principal) {
  return sql.query<{
    id: string;
    auth_session_id: string;
    event_kind: 'page_view' | 'action';
    page_id: string;
    action_id: string | null;
    received_at: Date;
  }>(
    'SELECT id, auth_session_id, event_kind, page_id, action_id, received_at FROM becomuna_auth.export_my_product_activity($1,$2)',
    [principal.sessionId, principal.digest],
  );
}
