import test from 'node:test';import assert from 'node:assert/strict';
import { AGENTS, isAgentId } from '@research/shared';
test('agent identifiers remain isolated',()=>{assert.equal(isAgentId('ct'),true);assert.equal(isAgentId('depression-drug'),true);assert.equal(isAgentId('shared'),false);assert.notEqual(AGENTS.ct.name,AGENTS['depression-drug'].name);});
