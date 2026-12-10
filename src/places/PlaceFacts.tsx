import { ExternalLink, Landmark, MapPin, ShoppingBag, Trees, Utensils, Ticket } from 'lucide-react'
import type { PlaceCategory, PlaceValues } from './place'
import { displayOpeningDay, placeCategories, weekdayKeys, weekdays } from './place'
import { placeMapSearch, placeSourceLink } from './place-links'
import './places.css'

const categoryIcons = {
  culture: Landmark, nature: Trees, food: Utensils, shopping: ShoppingBag,
  activity: Ticket, other: MapPin,
}

export function PlaceCategoryLabel({ category }: { category: PlaceCategory }) {
  const Icon = categoryIcons[category]
  return <span className="place-category-label"><Icon size={15} aria-hidden="true" /> {placeCategories[category]}</span>
}

export function PlaceDirections({ place, destination }: {
  place: Parameters<typeof placeMapSearch>[0]
  destination: string
}) {
  const link = placeMapSearch(place, destination)
  return (
    <div className="place-links">
      {link.kind !== 'details' && <small>找不到已確認的景點連結</small>}
      {link.kind !== 'unconfirmed' && (
        <a className="context-link" href={link.url} target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" />{' '}
          {link.kind === 'details' ? 'Google Maps 查看景點' : '在 Google Maps 搜尋'}
        </a>
      )}
      {link.coordinates && (
        <small><a href={link.coordinates} target="_blank" rel="noreferrer">座標定位（備援）</a></small>
      )}
    </div>
  )
}

export function PlaceFacts({ place, destination }: { place: PlaceValues; destination: string }) {
  const source = placeSourceLink(place.sourceUrl)
  const knownHours = weekdayKeys.filter((day) => place.hours[day] !== null)
  return (
    <>
      {place.address && <p className="place-muted"><MapPin size={14} aria-hidden="true" /> {place.address}</p>}
      <p className="place-muted">
        停留 {place.stayMinutes} 分鐘 · {place.location ? '已定位' : '待定位'}
        {!knownHours.length && ' · 營業時間待確認'}
      </p>
      {knownHours.length > 0 && (
        <details className="place-muted">
          <summary>查看營業時間</summary>
          <dl className="place-opening-times">
            {weekdayKeys.map((day) => (
              <div key={day}><dt>{weekdays[day]}</dt><dd>{displayOpeningDay(place.hours[day]) || '待確認'}</dd></div>
            ))}
          </dl>
        </details>
      )}
      <PlaceDirections place={place} destination={destination} />
      {source && <a className="context-link" href={source} target="_blank" rel="noreferrer">景點來源</a>}
    </>
  )
}
