'use client'

import { useState, useCallback, useRef } from 'react'

interface Suggestion {
  place_id: number
  display_name: string
  lat: string
  lon: string
  type: string
  class: string
}

interface Props {
  label: string
  placeholder: string
  value?: string
  onSelect: (location: { name: string; lat: number; lng: number }) => void
  onClear?: () => void
  action?: {
    label: string
    message: string
    status: 'idle' | 'loading' | 'ready' | 'error'
    disabled?: boolean
    onClick: () => void
  }
}

export default function LocationSearch({ label, placeholder, value, onSelect, onClear, action }: Props) {
  const [query, setQuery] = useState(value ?? '')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSelected, setIsSelected] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const debounceRef = useRef<NodeJS.Timeout | null>(null)

  const search = useCallback(async (value: string) => {
    if (value.length < 1) { setSuggestions([]); setHasSearched(false); return }
    setHasSearched(true)
    setIsLoading(true)
    try {
      // Search with Kenya bias — finds streets and landmarks
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?` +
        `format=json&q=${encodeURIComponent(value)}&limit=8` +
        `&countrycodes=ke&addressdetails=1&extratags=1` +
        `&viewbox=33.9,-4.7,41.9,5.0&bounded=0`,
        { headers: { 'Accept-Language': 'en' } }
      )
      const data: Suggestion[] = await res.json()
      setSuggestions(data)
    } catch {
      setSuggestions([])
    } finally {
      setIsLoading(false)
    }
  }, [])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setQuery(val)
    setIsSelected(false)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => search(val), 250)
  }

  const handleSelect = (s: Suggestion) => {
    const parts = s.display_name.split(',')
    const name = parts.slice(0, 3).join(',').trim()
    setQuery(name)
    setIsSelected(true)
    setSuggestions([])
    onSelect({ name, lat: parseFloat(s.lat), lng: parseFloat(s.lon) })
  }

  return (
    <div className="relative">
      <div className={`rounded-md border bg-slate-950/92 backdrop-blur px-3 py-3 shadow-xl transition-all ${isFocused ? 'border-cyan-300/70 ring-2 ring-cyan-300/10' : 'border-slate-700/80'}`}>
        <div className="flex items-center gap-3">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${label === 'Starting point' ? 'bg-cyan-300' : 'bg-orange-400'}`} />
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              {label}
            </span>
            <input
              type="text"
              value={query}
              onChange={handleChange}
              onFocus={() => { setIsFocused(true); if (query.length > 0) search(query) }}
              onBlur={() => setTimeout(() => { setIsFocused(false); setSuggestions([]) }, 200)}
              className="mt-0.5 w-full text-white text-sm placeholder-slate-500 outline-none bg-transparent"
              placeholder={placeholder}
              autoComplete="off"
            />
          </div>
          {isLoading && (
            <div className="w-4 h-4 border-2 border-cyan-300 border-t-transparent rounded-full animate-spin shrink-0" />
          )}
          {isSelected && !isLoading && (
            <span className="text-cyan-200 text-xs font-semibold shrink-0">Set</span>
          )}
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              disabled={action.disabled}
              title="Use current GPS location"
              className="shrink-0 rounded-md border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition-colors hover:border-cyan-300/60 hover:bg-cyan-300/15 disabled:border-slate-700 disabled:bg-slate-900 disabled:text-slate-500"
            >
              {action.label}
            </button>
          )}
          {query.length > 0 && (
            <button
              onClick={() => { setQuery(''); setSuggestions([]); setIsSelected(false); onClear?.() }}
              className="text-slate-500 hover:text-slate-200 text-xs font-semibold shrink-0"
            >Clear</button>
          )}
        </div>
        {action && (
          <p className={`mt-2 pl-5 text-xs ${action.status === 'error' ? 'text-red-300' : action.status === 'ready' ? 'text-cyan-200' : 'text-slate-500'}`}>
            {action.message}
          </p>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="absolute z-[9999] w-full mt-2 rounded-md overflow-hidden shadow-2xl border border-slate-800 bg-slate-950">
          <div className="border-b border-slate-800 px-4 py-2 text-[10px] uppercase tracking-[0.14em] text-slate-500">
            OpenStreetMap Nominatim
          </div>
          {suggestions.map((s) => (
            <button
              key={s.place_id}
              onMouseDown={() => handleSelect(s)}
              className="w-full text-left px-4 py-3 text-sm hover:bg-slate-900 transition-colors border-b border-slate-800 last:border-0 flex items-start gap-3"
            >
              <span className="mt-1 h-2 w-2 rounded-full bg-cyan-300/80 shrink-0" />
              <div className="min-w-0">
                <p className="text-white font-medium text-sm truncate">
                  {s.display_name.split(',')[0]}
                </p>
                <p className="text-slate-500 text-xs truncate mt-0.5">
                  {s.display_name.split(',').slice(1, 3).join(',').trim()}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
      {hasSearched && !isLoading && suggestions.length === 0 && isFocused && query.length > 0 && (
        <div className="absolute z-[9999] w-full mt-2 rounded-md border border-slate-800 bg-slate-950 px-4 py-3 shadow-2xl">
          <p className="text-sm font-semibold text-slate-200">No matches found</p>
          <p className="mt-1 text-xs text-slate-500">Try a nearby street, landmark, estate, or building name.</p>
        </div>
      )}
    </div>
  )
}
