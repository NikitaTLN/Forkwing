'use strict'

const views = {
  sheet: [
    'sheet',
    'narrow-sheet',
    'The Lumen project in Sheet, with Mina’s review request at the top.',
    'Sheet brings your review requests to the top of the project.',
  ],
  index: [
    'index',
    'narrow-index',
    'The same project in Index, with a floating navigation bar.',
    'Index keeps navigation within reach while you scroll.',
  ],
  tabs: [
    'tabs-overview',
    'tabs-compact',
    'Open repositories above a project overview with recent commits.',
    'Switch repositories and return to the line you were editing.',
  ],
  thread: [
    'comment',
    'comment-index-compact',
    'A linked comment in a sample GitHub discussion.',
    'Jump straight to a comment and read the replies around it.',
  ],
}

const choices = document.querySelector('.choices')
const buttons = [...choices.querySelectorAll('button')]
const screenImage = document.querySelector('#screen')
const source = document.querySelector('picture source')

function show(button) {
  const [wide, narrow, alt, caption] = views[button.dataset.view]
  const url = 'media/' + wide + '.png'
  source.srcset = 'media/' + narrow + '.png'
  screenImage.src = url
  screenImage.alt = alt
  document.querySelector('#caption').textContent = caption
  document.querySelector('#full').href = url
  document.querySelector('#original').href = url
  for (const item of buttons) item.setAttribute('aria-pressed', String(item === button))
}

buttons.forEach((button, i) => {
  button.addEventListener('click', () => show(button))
  button.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const next = {
      ArrowLeft: (i + buttons.length - 1) % buttons.length,
      ArrowRight: (i + 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key]
    if (typeof next !== 'number') return
    event.preventDefault()
    buttons[next].focus()
    show(buttons[next])
  })
})
choices.hidden = false

const copy = document.querySelector('#copy')
const commands = document.querySelector('#commands')
const feedback = document.querySelector('#feedback')
copy.hidden = false
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(commands.textContent)
    feedback.textContent = 'Commands copied.'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(commands)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    feedback.textContent = 'Commands selected. Use Ctrl+C or ⌘C to copy.'
  }
})
