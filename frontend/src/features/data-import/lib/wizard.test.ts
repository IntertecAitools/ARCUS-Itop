import { describe, expect, it } from 'vitest';
import { suggestMapping } from '@/features/records';
import { organizationInfo, userRequestInfo } from '@/mocks/fixtures/records';
import type { ImportClass } from '../types';
import { defaultKeys, duration, fileToBase64, importInfo, LOOKUPS, suggestSyncColumns, syncTargets, templateCsv } from './wizard';

describe('data import wizard helpers', () => {
  it('matches references by name, and people by full name or email', () => {
    expect(suggestMapping(organizationInfo, ['Name', 'Parent'], LOOKUPS)).toEqual(['name', 'parent_id->name']);
    expect(suggestMapping(userRequestInfo, ['Title', 'Caller'], LOOKUPS)).toEqual(['title', 'caller_id->friendlyname']);
    expect(LOOKUPS.lookups?.('Person').map((l) => l.value)).toEqual(['friendlyname', 'email']);
    // Without options the records import keeps its friendly-name match.
    expect(suggestMapping(organizationInfo, ['Parent'])).toEqual(['parent_id->friendlyname']);
  });

  it('spells the class keys as the mapped columns do, leaving out what the file lacks', () => {
    const server: ImportClass = { name: 'Server', label: 'Server', kind: 'records', defaultKeys: ['name', 'org_id->name'], template: [] };
    expect(defaultKeys(server, ['name', 'org_id->name', 'nb_u'])).toEqual(['name', 'org_id->name']);
    expect(defaultKeys(server, ['name', 'org_id'])).toEqual(['name', 'org_id']);
    expect(defaultKeys(server, ['nb_u'])).toEqual([]);
    expect(defaultKeys(undefined, ['name'])).toEqual([]);
  });

  it('shows a historical ticket import only the fields it takes, plus the previous reference', async () => {
    const historical: ImportClass = {
      name: 'UserRequest',
      label: 'User Request',
      kind: 'historical_tickets',
      defaultKeys: ['legacy_ref'],
      template: ['legacy_ref', 'title', 'caller_id->email'],
      extraFields: [{ code: 'legacy_ref', label: 'Reference in the previous tool', required: true }],
      allowedFields: ['title', 'description', 'caller_id', 'status'],
    };
    const info = importInfo(userRequestInfo, historical);
    expect(info.writable).toEqual(['legacy_ref', 'caller_id', 'description', 'status', 'title']);
    expect(info.labels.fields['legacy_ref']).toBe('Reference in the previous tool');
    // "Ref" is iTop's own reference, not offered; the previous tool's is found by its label.
    expect(suggestMapping(info, ['Reference in the previous tool', 'Title', 'Ref'], LOOKUPS)).toEqual(['legacy_ref', 'title', null]);
    // A records class is left as it is.
    const { extraFields: _e, allowedFields: _a, ...plain } = historical;
    expect(importInfo(organizationInfo, { ...plain, kind: 'records' })).toBe(organizationInfo);
    // The bytes, BOM first (so Excel reads it as UTF-8).
    const bytes = atob(await fileToBase64(templateCsv(historical)));
    expect(bytes).toBe('\xef\xbb\xbflegacy_ref,title,caller_id->email\n');
  });

  it('suggests a feed file’s columns: exact names, and an id column as primary_key', () => {
    const targets = syncTargets([
      { attcode: 'name', update: true, reconcile: true, updatePolicy: 'master_locked' },
      { attcode: 'org_id', update: true, reconcile: false, updatePolicy: 'master_locked', lookup: 'name' },
      { attcode: 'status', update: false, reconcile: false, updatePolicy: 'master_locked' },
    ]);
    expect(targets).toEqual(['primary_key', 'name', 'org_id']);
    expect(suggestSyncColumns(['External ID', 'Name', 'org_id', 'Status', 'name'], targets)).toEqual([
      'primary_key',
      'name',
      'org_id',
      null,
      null,
    ]);
  });

  it('reads durations and files', async () => {
    expect(duration(0)).toBe('never');
    expect(duration(86_400 * 30)).toBe('30 days');
    expect(duration(7200)).toBe('2 h');
    expect(duration(90)).toBe('2 min');
    expect(await fileToBase64(new Blob(['name\nweb-01\n']))).toBe(btoa('name\nweb-01\n'));
  });
});
