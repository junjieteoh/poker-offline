import { expect, it } from 'vitest'

const files = import.meta.glob<string>('./*.css', { query: '?raw', import: 'default', eager: true })
const css = Object.values(files).join('\n')

it('takes every color, text size and corner from theme.css', () => {
  const own = Object.entries(files)
    .filter(([file]) => file !== './theme.css')
    .flatMap(([file, text]) =>
      (text.match(/#[\da-f]{3,8}\b|(?:rgb|hsl)a?\(|(?:font-size|border-radius): *[\d.]+px/gi) ?? []).map(
        (value) => `${file}: ${value}`,
      ),
    )
  expect(own).toEqual([])
})

it('defines every name that the styles use', () => {
  const setByTheApp = /^--(seat|sheet|raise)-/
  const defined = new Set(css.match(/--[\w-]+(?=:)/g))
  const used = [...css.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name)
  expect(used).toContain('--lime')
  expect(used.filter((name) => !defined.has(name) && !setByTheApp.test(name))).toEqual([])
})
