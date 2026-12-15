-- Candidate-only execution on the existing disposable schema. The original
-- installed-command scenario remains unchanged in normal execution. The
-- additional function, exact grant and business fixtures all roll back.
\set curriculum_purchase_readback_rehearsal on
SET becomuna.curriculum_activation_rehearsal = 'on';
\ir curriculum-license-fulfillment-scenario.sql
