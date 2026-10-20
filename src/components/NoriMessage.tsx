import { createElement } from 'react'
import { splitNoriNarrative } from '../nori-narrative'

export function NoriMessage({ content }: { content: string }) {
  return createElement('p', { className: 'nori-message roleplay-content' },
    splitNoriNarrative(content).map((segment, index) => createElement(
      segment.kind === 'action' ? 'em' : 'span',
      { className: segment.kind === 'action' ? 'nori-message-action roleplay-action' : 'nori-message-speech', key: index },
      segment.text,
    )),
  )
}
