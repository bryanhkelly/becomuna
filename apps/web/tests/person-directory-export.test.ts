import assert from 'node:assert/strict';
import test from 'node:test';
import {
  directoryCsv,
  directoryExportFilename,
} from '../src/lib/person-directory-export.js';

void test('the directory export lists each person once with every role', () => {
  const csv = directoryCsv(
    [
      {
        personId: 'person-1',
        givenName: 'Ada',
        familyName: 'Lovelace',
        preferredName: null,
        roles: [
          {
            roleCode: 'teacher',
            scopeKind: 'site',
            scopeId: 'site-1',
            state: 'active',
          },
          {
            roleCode: 'guardian',
            scopeKind: 'organization',
            scopeId: 'org-unknown',
            state: 'pending',
          },
        ],
      },
    ],
    new Map([['site-1', 'North campus']]),
  );
  assert.equal(
    csv,
    'Family name,Given name,Preferred name,Roles,Person ID\r\n' +
      'Lovelace,Ada,,Teacher at North campus (active); Guardian at Organization (invited),person-1\r\n',
  );
});

void test('the export file is named for the day it was made', () => {
  assert.equal(
    directoryExportFilename(new Date('2026-12-18T10:00:00.000Z')),
    'people-2026-12-18.csv',
  );
});
