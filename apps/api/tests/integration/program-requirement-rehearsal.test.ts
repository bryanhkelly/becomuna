import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

void test(
  'PAP unallocated requirement draft graph rehearsal on canonical disposable PostgreSQL',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1' &&
      process.env['BECOMUNA_ADMIN_URL']
        ? false
        : 'local disposable admin URL not provided',
  },
  () => {
    const script = fileURLToPath(
      new URL(
        '../../../../packages/database/schema/closure/run_program_requirement_rehearsal.py',
        import.meta.url,
      ),
    );
    execFileSync('python', [script], { stdio: 'inherit' });
  },
);
