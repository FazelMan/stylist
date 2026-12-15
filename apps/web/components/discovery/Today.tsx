'use client';
import {
  CITIES,
  roomEndpoints,
  closetEndpoints,
  planCapsule,
  type ClosetItem,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { api, authedCall } from '../../lib/api';
import { loadOffline, saveOffline } from '../../lib/offline';
type Weather = 'warm' | 'cool' | 'cold' | 'rain';
export function Today({ signed, onChoose }: { signed: boolean; onChoose: (text: string) => void }) {
  const [dayNumber] = useState(() => Math.floor((Date.now() + 12600000) / 86400000));
  const [city, setCity] = useState('');
  const [weather, setWeather] = useState<Weather>('cool');
  const [temp, setTemp] = useState<number | null>(null);
  const [manual, setManual] = useState(false);
  const [worn, setWorn] = useState<string[]>([]);
  const [items, setItems] = useState<ClosetItem[]>([]);
  useEffect(() => {
    const saved = loadOffline<string>('city');
    const timer = setTimeout(() => {
      if (saved) setCity(saved.value);
      const last = loadOffline<{ day: number; items: string[] }>('worn')?.value;
      if (last && last.day >= dayNumber - 1) setWorn(last.items);
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [dayNumber]);
  useEffect(() => {
    let live = true;
    if (city)
      void api
        .call(roomEndpoints.weather, undefined, { params: { city } })
        .catch(() => null)
        .then((data) => {
          if (!live) return;
          setManual(!data);
          setTemp(data?.temp ?? null);
          if (data)
            setWeather(
              data.rain ? 'rain' : data.temp < 12 ? 'cold' : data.temp > 25 ? 'warm' : 'cool',
            );
        });
    return () => {
      live = false;
    };
  }, [city]);
  useEffect(() => {
    if (signed)
      void authedCall(closetEndpoints.list)
        .then((r) => {
          setItems(r.items);
        })
        .catch(() => undefined);
  }, [signed]);
  const plan = planCapsule(items, {
    days: 7,
    climate: weather === 'warm' ? 'HOT' : weather === 'cool' ? 'MILD' : 'COLD',
    occasion: 'CASUAL',
  });
  const pick = dayNumber % Math.max(1, plan.days.length);
  const choices = plan.days.slice(pick).concat(plan.days.slice(0, pick));
  const day = choices.find((d) => d.items.some((id) => !worn.includes(id))) ?? choices[0];
  const [recorded, setRecorded] = useState(false);
  const prompt = t(`fitting.${weather}Prompt`);
  return (
    <details className="daily">
      <summary>{t('fitting.daily')}</summary>
      <div className="space-y-3 py-2">
        <select
          className="h-11 w-full rounded-lg bg-white px-2"
          value={city}
          aria-label={t('fitting.city')}
          onChange={(e) => {
            setTemp(null);
            setManual(false);
            setCity(e.target.value);
            saveOffline('city', e.target.value);
          }}
        >
          <option value="">{t('fitting.city')}</option>
          {CITIES.map((c) => (
            <option key={c} value={c}>
              {t(`fitting.${c}`)}
            </option>
          ))}
        </select>
        {manual && <p role="status">{t('fitting.manual')}</p>}
        {temp !== null && (
          <p>
            {t('fitting.deg', { n: toFaDigits(temp) })} ·{' '}
            <a
              href="https://api.met.no/weatherapi/locationforecast/2.0/documentation"
              rel="noreferrer"
            >
              MET Norway
            </a>{' '}
            ·{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer">
              CC BY 4.0
            </a>
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          {(['warm', 'cool', 'cold', 'rain'] as const).map((w) => (
            <button
              key={w}
              type="button"
              className="min-h-11 rounded-full px-3 aria-pressed:bg-brand-600 aria-pressed:text-white"
              aria-pressed={weather === w}
              onClick={() => {
                setWeather(w);
                setRecorded(false);
              }}
            >
              {t(`fitting.${w}`)}
            </button>
          ))}
        </div>
        {day && (
          <p>
            {t('fitting.closet')} ·{' '}
            {items
              .filter((i) => day.items.includes(i.id))
              .map((i) => i.title)
              .join('، ')}
            <button
              className="block min-h-11 text-brand-700"
              type="button"
              onClick={() => {
                saveOffline('worn', { day: dayNumber, items: day.items });
                setRecorded(true);
              }}
            >
              {t(recorded ? 'fitting.worn' : 'fitting.wear')}
            </button>
          </p>
        )}
        <button
          type="button"
          className="min-h-11 text-start font-bold text-brand-700"
          onClick={() => {
            onChoose(prompt);
          }}
        >
          {prompt} ←
        </button>
      </div>
    </details>
  );
}
