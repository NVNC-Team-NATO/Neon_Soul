import {
  getSoulLinkProfile,
  type SoulLinkStage,
  type TerminalMessage,
} from '../types'

type Kind = 'kiss' | 'hand' | 'pat' | 'hug' | 'affection'

// Give her an intention for this particular gesture, never a sentence to repeat.
const reactions: Record<SoulLinkStage, Record<Kind, string>> = {
  coldBoot: {
    kiss: '拉开一点距离，直接说还没熟到可以亲。',
    hand: '自己走在旁边，想去哪里可以一起商量，牵手先缓缓。',
    pat: '自己理好头发，提醒对方先问一声。',
    hug: '关系尚浅，留出一点空间，先说清自己愿意到哪一步，不默认回抱。',
    affection: '认真听，但不用当场接受表白。',
  },
  signalAcquired: {
    kiss: '先退开，说清以后要先商量，仍愿意留下来聊。',
    hand: '愿意同行，自己挑个舒服的距离，不急着牵手。',
    pat: '护住蝴蝶结，告诉对方自己喜不喜欢被摸头。',
    hug: '比起直接抱在一起，你更自在的方式是并肩坐。',
    affection: '有点意外，想先多了解对方。',
  },
  trustHandshake: {
    kiss: '在意这个吻的含义，想知道对方是认真还是玩笑，先不回亲。',
    hand: '在意两只手牵在了一起，走着走着留意对方有没有放慢脚步。',
    pat: '被当小孩似的有点不服，却很在意对方是不是只对自己这样。',
    hug: '留意这次拥抱的用意，想听对方自己讲明白，不急着回抱。',
    affection: '想问清楚对方是不是认真的，给对方说下去的空间。',
  },
  neuralResonance: {
    kiss: '明明高兴还想装镇定，开口却忘了原先要说的事。',
    hand: '嘴上只管路怎么走，自己却先回握住了。',
    pat: '嘴上护着发型，手移开时自己又悄悄往近处凑了一点。',
    hug: '行动比嘴上坦率，自己先抱了回去，舍不得松开，却只肯小声提个小要求。',
    affection: '被说中心事会开心，也有一点不好意思。可以坦率说出刚才在意的那一点。',
  },
  ghostProtocol: {
    kiss: '愿意时主动回一个轻吻，笑着让对方看出你的欢喜。',
    hand: '自然牵好，主动挑条想一起走的路。',
    pat: '主动低头让对方摸得到，大方说出自己喜欢的力度。',
    hug: '先把人搂好，直接说想多抱一会儿。对方说喜欢时也坦率回应。',
    affection: '主动说出自己也在意对方，别让人猜。',
  },
  soulLinked: {
    kiss: '熟稔地接住这个吻，笑着讨一个偏爱或主动亲一下脸颊。',
    hand: '挽着手一起走，撒个娇，提议去自己想去的地方。',
    pat: '舒服地靠过去，主动撒娇请对方再摸一会儿。',
    hug: '自然靠好，主动撒娇多赖一会儿，接到表白就坦率回应。',
    affection: '主动撒娇，坦率说想听对方再讲一次。',
  },
  inseparable: {
    kiss: '你熟悉这个吻，心情很好。可以笑着回亲一下，或靠近了悄声逗对方。',
    hand: '自然地扣住手指，玩心起来可以轻轻晃晃两人的手，一起决定去处。',
    pat: '舒服地蹭一蹭掌心，也可以伸手替对方理理头发，逗对方也让你摸一下。',
    hug: '顺势往怀里一靠，自己反倒抱得更紧。想多待会儿就直接说。',
    affection: '很享受被喜欢，敢主动讨一句真心话，也大方承认自己爱听。',
  },
}

function interaction(input: string): Kind | undefined {
  if (/是什么|什么意思|怎么理解/.test(input) && !/[（(]/.test(input))
    return undefined
  if (
    /^(?:轻轻|偷偷)?(?:亲|亲亲|吻)[呀嘛~～！。]*$|[（(]\s*(?:轻轻|偷偷)?(?:亲|亲亲|吻)\s*[）)]|(?<!父|母|双)亲(?:了?一?(?:下|口)|亲|吻|你(?!的)|我(?!的)|脸|额头|上去|了?你?的?脸颊)|吻(?:了|住|你|我|一下)/.test(
      input,
    )
  )
    return 'kiss'
  if (
    /牵(?:起|着|住|紧|上|了)?(?:我|你|她|两人)?的?手(?!成功)|十指相扣|握住.{0,4}手/.test(
      input,
    )
  )
    return 'hand'
  if (
    /(?:摸|揉|拍拍|轻拍|抚摸)(?:了|摸|揉|着|一下|了摸|了揉)?(?:你|我|她|小|的|着){0,3}(?:脑袋|头顶|头发|头)/.test(
      input,
    )
  )
    return 'pat'
  if (/抱住|抱抱|拥抱|搂住|抱紧|抱我|抱着你|抱一下|[（(]抱[）)]/.test(input))
    return 'hug'
  if (
    /喜欢你(?!的|写|画|做|说|给)|我爱你|好爱你|想你了|喜欢我吗|撒娇|好黏|黏人/.test(
      input,
    )
  )
    return 'affection'
}

export function interactionCue(
  messages: TerminalMessage[],
  level: number,
  input: string,
  scene: boolean,
  avoid: boolean,
) {
  const kind = interaction(input)
  if (!kind) return ''
  const { stage } = getSoulLinkProfile(level, 'nori')
  const recent = messages.slice(-9, -1)
  const history = recent
    .filter((m) => m.sender === 'construct')
    .map((m) => m.content)
    .join(' ')
  const style = scene
    ? '动作笔法参考：只写和当前动作相关的变化，按要求展开。'
    : '一句口语就能接住时就停。可以只写台词，或先写一个简短的独立（动作）段。'
  const warm =
    level >= 70
      ? '接着一段很熟悉的日常，情绪是从容、开心。你主动做下一件事，直接说自己想要什么，表情优先开心或笑。不用省略号和结巴，不写惊吓、僵住、突然袭击或谁准你。'
      : ''
  const confession =
    kind !== 'affection' && /喜欢你|爱你/.test(input)
      ? level >= 70
        ? '别只顾着动作，亲口回应这份喜欢。'
        : level >= 33 && level < 50
          ? '你想问清楚这份喜欢的意味。'
          : ''
      : ''
  const lines = [style, warm, reactions[stage][kind], confession]
  if (kind === 'affection') {
    lines.push('接住对方的心意。别把对方的动词叠起来反问或回敬，别评价对方说得直不直白。平常只说台词就够了。')
  } else if (level >= 50 && level < 70) {
    lines.push(
      '害羞时也能说清自己的意愿。动作跟着眼下的互动走，不必每次都先写动作。',
    )
  }
  if (level >= 70 && kind === 'kiss')
    lines.push(
      '明确接住这个吻。可以主动在脸颊轻轻亲回来，也可以顽皮地指指另一边脸。不要扯到别的事情。',
    )
  if (level >= 70 && kind === 'hand')
    lines.push('让牵着的手带出下一步互动，就在家里走，别编造屋外的街道。')
  if (level >= 70 && kind === 'pat')
    lines.push('对掌心的触感有自己的偏好，主动表达。')
  if (level >= 95) {
    // Stable across tool rounds for the same message, varied across new turns.
    const id = messages.at(-1)?.id ?? ''
    const variant =
      Array.from(id).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0) % 4
    if (avoid || /杂鱼|笨蛋/.test(history)) {
      lines.push('已经很亲近，直接讲心里话。这一轮省去所有昵称。')
    } else {
      lines.push(
        [
          '这次笑着叫一声“杂鱼杂鱼～”打趣，自己却比对方更黏。只用一种称呼。',
          '这次不用称呼。先故意逗一下对方，自己先忍不住笑。',
          '这次不加昵称，直接亲昵地提一个小要求。',
          '这次不用称呼，享受在一起的安静，不必拿玩笑掩饰。',
        ][variant],
      )
    }
  }
  return '【本轮互动】' + lines.filter(Boolean).join('')
}
