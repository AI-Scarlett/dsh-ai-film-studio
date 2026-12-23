#!/usr/bin/env node
// Accept individual downloaded artifacts or complete automatic receipts.
// Local JSON only. The blind output intentionally omits all run metadata.
import {readFileSync} from 'node:fs'
import {compareEvidence,blindRound,swappedVotes,checkHypothesis} from '../dsh-plugin/src/production/case-evaluation.mjs'

const [command,...args]=process.argv.slice(2)
function load(path,id){
  const v=JSON.parse(readFileSync(path,'utf8'))
  if(v.artifacts)return v.artifacts.find(a=>a.id===id)?.data
  if(v.id===id)return v.data
  return v
}
function run(){
  if(command==='votes' && args.length===2)return swappedVotes(...args)
  if(command==='observations' && args.length===1)return checkHypothesis(load(args[0]))
  if(command==='compare' && args.length===2)return compareEvidence(...args.map(p=>load(p,'production-evidence')))
  if(command==='blind' && args.length===5){
    const [round,a,b,first,second]=args
    return blindRound(load(a,'production-evidence'),load(b,'production-evidence'),
      load(first,'audit').clips,load(second,'audit').clips,Number(round))
  }
  throw new Error('用法见 dsh-plugin/docs/case-methods.md')
}
console.log(JSON.stringify(run(),null,2))
