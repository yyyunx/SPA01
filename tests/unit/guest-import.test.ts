import { expect, it } from 'vitest'
import { createGuestTrip, upsertGuestPlace, setGuestVote } from '../../src/guest/guest-trip'
import { placeValues, draftPlace } from '../../src/places/PlaceEditor'
import { prepareGuestImport } from '../../src/guest/guest-import'

it('匯入白名單保留自己的景點與有效時刻，排除本機偏好及非旅程欄位且不刪改來源', () => {
  const day = Date.UTC(2026, 11, 4) / 86400000
  let source = createGuestTrip({
    name: '自己的台南行',
    destination: '台南',
    startDay: day,
    endDay: day,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '自己填的說明',
  })
  source = upsertGuestPlace(
    source,
    'museum',
    placeValues(draftPlace({ name: '自己的展館', location: { lat: 23, lng: 120 } })),
  )
  source = setGuestVote(source, 'museum', true)
  source.days[0] = {
    day,
    revision: 1,
    draft: {
      ...source.days[0].draft,
      items: [
        {
          id: 'museum-visit',
          name: '自己的展館',
          kind: 'visit',
          placeId: 'museum',
          start: 600,
          minutes: 30,
          opening: null,
          location: { lat: 23, lng: 120 },
        },
      ],
    },
  }
  const before = structuredClone(source)
  const plan = prepareGuestImport({ ...source, privateEmail: '不得帶入@example.test' })
  expect(plan.sourceId).toBe(source.localId)
  expect(plan.sourceRevision).toBe(source.revision)
  expect(plan.settings).toEqual(source.settings)
  expect(plan.places).toHaveLength(1)
  expect(plan.places[0]).toMatchObject({
    id: 'museum',
    value: { name: '自己的展館', location: { lat: 23, lng: 120 } },
  })
  expect(plan.days).toMatchObject([
    {
      day,
      timeZone: 'Asia/Taipei',
      draft: {
        items: [{ id: 'museum-visit', placeId: 'museum', start: 600, minutes: 30 }],
      },
    },
  ])
  expect(Object.keys(plan).sort()).toEqual([
    'days',
    'places',
    'settings',
    'sourceId',
    'sourceRevision',
  ])
  expect(JSON.stringify(plan)).not.toContain('local-self')
  expect(JSON.stringify(plan)).not.toContain('不得帶入')
  expect(source).toEqual(before)
  expect(() => prepareGuestImport({ ...source, kind: 'fictional-demo' })).toThrow(
    '只接受自己的本機旅程',
  )
})
