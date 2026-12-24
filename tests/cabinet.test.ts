import test from 'node:test'
import assert from 'node:assert/strict'
import {cups} from '../src/cabinet'
test('outer pockets mirror each other',()=>assert.deepEqual([...cups].reverse(),cups))
