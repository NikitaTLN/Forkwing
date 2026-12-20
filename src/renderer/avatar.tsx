import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Person, Session } from '../shared/model'
import { call } from './api'

export const AvatarSession = createContext<Pick<Session, 'key' | 'mode' | 'who'> | undefined>(undefined)

// Original artwork for the four fictional contributors. The demo stays offline.
function Portrait({ login }: { login: string }) {
  const mina = login === 'mina'
  const iris = login === 'iris'
  const theo = login === 'theo'
  const skin = mina ? '#ffd5b3' : iris ? '#b96747' : theo ? '#76412f' : '#f2b68e'
  const hair = mina ? '#252439' : iris ? '#3d2334' : theo ? '#242137' : '#793f32'
  const shirt = mina ? '#ad364d' : iris ? '#973965' : theo ? '#184557' : '#354889'
  return (
    <svg viewBox="0 0 48 48" focusable="false">
      {mina && <path fill={hair} d="M7 39 9 18C10-2 39-2 40 19L42 40Z" />}
      {iris && (
        <g fill={hair}>
          <circle cx="23" cy="21" r="17" />
          <circle cx="10" cy="28" r="7" />
          <circle cx="37" cy="28" r="8" />
          <circle cx="30" cy="11" r="8" />
        </g>
      )}
      <path d="M3 51Q6 35 23 35Q42 35 45 51Z" fill={shirt} />
      <path d="M19 30V36Q24 42 29 36V30" fill={skin} />
      <ellipse cx="24" cy="22" rx="12.5" ry="14" fill={skin} />
      <path
        fill={hair}
        d={
          mina
            ? 'M11 20Q11 4 25 6Q38 7 37 21L31 14 30 18 21 17 20 13 18 18Z'
            : iris
              ? 'M11 23Q8 8 25 6Q39 9 37 21L29 14Q23 19 15 18Z'
              : theo
                ? 'M10 19Q7 14 11 11Q10 7 16 7Q18 2 24 5Q28 1 32 6Q41 6 37 18L34 16Q25 12 14 16Z'
                : 'M10 24Q6 18 11 12L9 8 16 9Q29 0 36 11Q40 15 37 23L32 14Q24 19 14 16Z'
        }
      />
      <g fill="#20192c">
        <circle cx="19" cy="22" r="1.45" />
        <circle cx="30" cy="22" r="1.45" />
      </g>
      <path
        d="M21 28Q24 31 28 27.5"
        fill="none"
        stroke={theo || iris ? '#ffdab9' : '#80372b'}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {(mina || theo) && (
        <g fill="none" stroke={theo ? '#eedba7' : '#462b48'} strokeWidth="1.4">
          <circle cx="18" cy="22" r="4.3" />
          <circle cx="30.5" cy="22" r="4.3" />
          <path d="M22 22h4" />
        </g>
      )}
    </svg>
  )
}

export function Avatar({ person }: { person: Person }) {
  const session = useContext(AvatarSession)
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [broken, setBroken] = useState<string>()
  const demo = session?.mode === 'demo'
  const key = !demo && session && person.avatar
  useEffect(() => {
    if (!key || !ref.current || visible) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setVisible(true)
        observer.disconnect()
      },
      { rootMargin: '96px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [visible, key])
  const input = { session: session?.key ?? '', key: key || '' }
  const photo = useQuery({
    queryKey: ['avatar', session?.mode, session?.who.id, input.key],
    queryFn: () => call('avatar', input),
    enabled: !!key && visible,
    staleTime: 'static',
  })
  const initials = (person.name?.trim() || person.login)
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => Array.from(p)[0])
    .join('')
    .toUpperCase()
  return (
    <span ref={ref} className={'avatar tone-' + (person.id % 5)} aria-hidden="true" title={person.login}>
      {demo ? (
        <Portrait login={person.login} />
      ) : photo.data && broken !== key ? (
        <img alt="" src={photo.data} onError={() => setBroken(key || undefined)} />
      ) : (
        initials
      )}
    </span>
  )
}
