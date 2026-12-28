'use strict';
const assert=require('node:assert/strict'),{applyRunoutOptions}=require('../runout-options.cjs');
const buttons={dealTwice:{style:{}},dealThreeTimes:{style:{}}};
const document={getElementById:id=>buttons[id]};
for(const allowedCounts of [[2],[2,3],[],[3],[2,3]]){
 applyRunoutOptions(document,{allowedCounts});
 for(const [count,id] of [[2,'dealTwice'],[3,'dealThreeTimes']]){
  assert.equal(buttons[id].disabled,!allowedCounts.includes(count));
  assert.equal(buttons[id].style.display,allowedCounts.includes(count)?'':'none');
 }
}
applyRunoutOptions(document,undefined);assert(!buttons.dealTwice.disabled&&!buttons.dealThreeTimes.disabled);
console.log('PASS: runout choices hide unavailable counts and restore them on later offers');
