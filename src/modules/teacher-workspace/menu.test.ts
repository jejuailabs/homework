import assert from 'node:assert/strict';
import {SECTION_PAGES, WORKSPACE_GROUPS, WORKSPACE_TABS, groupOf, isTab, sectionHref, type WorkspaceSection} from './menu';

const all = [...WORKSPACE_TABS, ...Object.keys(SECTION_PAGES)] as WorkspaceSection[];
assert.deepEqual(WORKSPACE_GROUPS.map(group => group.label), ['오늘', '달력', '수업', '교실 하루', '업무 서랍']);
assert.deepEqual(WORKSPACE_GROUPS.flatMap(group => group.sections.map(section => section.id)).sort(), [...all].sort(), 'every section sits in exactly one group');
// A group opens on its first section, so that one must always be there: never a section that can be closed to a teacher.
for (const group of WORKSPACE_GROUPS) assert.ok(isTab(group.sections[0].id));
assert.equal(groupOf('notebook').id, 'day');
assert.equal(groupOf('documents').id, 'drawer');
// Addresses used before the regrouping.
assert.deepEqual((['home', 'calendar', 'lessons', 'records'] as const).map(sectionHref), ['/teacher/me/workspace', '/teacher/me/workspace#calendar', '/teacher/me/workspace#lessons', '/teacher/me/records']);
assert.equal(isTab('constructor'), false);
console.log('workspace menu tests passed');
