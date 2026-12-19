import { expect, it } from 'vitest';
import { forecast } from '../../src/modules/stylist/style-room.controller';

const now = Date.parse('2026-12-15T17:15:00Z');
const current = {
  time: '2026-12-15T17:00:00Z',
  data: {
    instant: { details: { air_temperature: 7.6 } },
    next_1_hours: { details: { precipitation_amount: 0.1 } },
  },
};
it('uses only the current UTC hour and rounds Celsius', () => {
  const raw = {
    properties: { timeseries: [{ ...current, time: '2026-12-15T16:00:00Z' }, current] },
  };
  expect(forecast(raw, now)).toEqual({ temp: 8, rain: true });
  expect(forecast(raw, now + 3600000)).toBeNull();
});
it('does not silently infer dry weather from missing precipitation', () => {
  expect(
    forecast(
      { properties: { timeseries: [{ ...current, data: { instant: current.data.instant } }] } },
      now,
    ),
  ).toBeNull();
  expect(forecast({ properties: { timeseries: [] } }, now)).toBeNull();
});
