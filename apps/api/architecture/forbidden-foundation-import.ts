// @architecture-fixture forbidden
// @architecture-path apps/api/src/foundation/leak.ts
import { createLearningService } from '../modules/learning/service.js';

export const leak = createLearningService;
