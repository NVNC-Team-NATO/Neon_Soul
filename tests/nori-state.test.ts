import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assess, noriContext } from '../src/personas/nori-state.ts'
import { parseCompanionReply } from '../src/conversation-metadata.ts'
import type { TerminalMessage } from '../src/types.ts'

const user = (content: string): TerminalMessage => ({id:'1', time:'', sender:'operator', content})
const old: TerminalMessage = { ...user('下次我要赢回来'), sender:'construct', personaId:'nori', at:100, expression:'03_Angry', bond:'company', tenths:9 }

test('bond tags fail closed and never appear in displayed dialogue',()=>{
  const reply = parseCompanionReply('[[bond:promise]][[expression:04_Shy]]好啦')
  assert.equal(reply.bond,'promise')
  assert.equal(reply.content,'好啦')
  assert.equal(parseCompanionReply('[[bond:shared]][[bond:shared]]hi').bond,undefined)
  assert.equal(parseCompanionReply('[[bond:100]]hi').bond,undefined)
})

test('greetings and duplicates cannot award trust and fractions survive ordinary turns',()=>{
  assert.equal(assess([old,user('我回来啦！')],12,'shared').next,12)
  assert.equal(assess([user('给你倒杯水'),old,user('给你倒杯水。')],12,'care').next,12)
  assert.equal(assess([old,user('一起去散步吧')],12,'company').next,13)
  assert.equal(assess([old,user('早')],12,'ordinary').details.tenths,9)
})

test('major milestones require stronger evidence and risk is bounded',()=>{
  const turns = [{ ...old, turnId:'before', tenths:0 },user('昨天说好陪你拼的那幅画，终于拼完了')]
  assert.equal(assess(turns.slice(1),69,'shared').next,69)
  assert.equal(assess(turns,69,'care').next,69)
  assert.equal(assess(turns,69,'shared').next,72)
  assert.equal(assess(turns,99,'shared').next,100)
  assert.equal(assess(turns,1,'hurt').next,0)
})

test('mood expires and significant memories persist independently',()=>{
  const turns = [{...old,bond:'shared'}]
  assert.match(noriContext(turns,42,110),/不服气/)
  assert.doesNotMatch(noriContext(turns,42,1300000),/刚才的情绪/)
  assert.match(noriContext(turns,42,1300000),/下次我要赢回来/)
  assert.match(noriContext([...turns,user('还记得上次吗')],42,1300000),/下次我要赢回来/)
  assert.doesNotMatch(noriContext([...turns,user('我去倒杯茶')],42,1300000),/下次我要赢回来/)
})
