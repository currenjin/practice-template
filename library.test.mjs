import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadLibrary} from './library.mjs';
const set={id:'demo/v1',topic:'공부',title:'샘플',questions:[{id:'q1',prompt:'질문',choices:['답','오답'],answer:1,explanation:'이유'}]};
async function fixture(t){const root=await mkdtemp(join(tmpdir(),'practice-room-'));t.after(()=>rm(root,{recursive:true,force:true}));return {root,async add(d,s){await mkdir(join(root,d));await writeFile(join(root,d,'set.json'),JSON.stringify(s));}};}
test('directory rename preserves IDs',async t=>{const {root,add}=await fixture(t);await add('a',set);assert.equal((await loadLibrary(root))[0].id,set.id);await rename(join(root,'a'),join(root,'b'));assert.deepEqual((await loadLibrary(root))[0].questions,set.questions);});
test('reject conflicting set IDs and bad answers',async t=>{const {root,add}=await fixture(t);await add('a',set);await add('b',set);await assert.rejects(loadLibrary(root),/duplicate set/);await rm(join(root,'b'),{recursive:true});await add('b',{...set,id:'new',questions:[{...set.questions[0],answer:0}]});await assert.rejects(loadLibrary(root),/answer/);});
