const { createCalendar, AROUND_THE_CLOCK } = require('../src/utils/workingTime');

const HOUR = 3600 * 1000;
const OFFICE_WEEK = [1, 2, 3, 4, 5].map((day) => ({ day, from: '09:00', to: '17:00' }));
const calendar = (settings = {}) => createCalendar({ timeZone: 'UTC', days: OFFICE_WEEK, holidays: [], ...settings });
const after = (start, hours, settings) => calendar(settings).add(new Date(start), hours * HOUR).toISOString();
const hoursBetween = (start, end, settings) => calendar(settings).between(new Date(start), new Date(end)) / HOUR;

// 4 January 2027 is a Monday.
describe('adding working time', () => {
  it.each([
    ['stays inside one day', '2027-01-04T10:00:00Z', 3, '2027-01-04T13:00:00.000Z'],
    ['ends exactly at closing time, not the next morning', '2027-01-04T09:00:00Z', 8, '2027-01-04T17:00:00.000Z'],
    ['skips the night', '2027-01-04T16:00:00Z', 3, '2027-01-05T11:00:00.000Z'],
    ['skips the weekend', '2027-01-08T16:00:00Z', 3, '2027-01-11T11:00:00.000Z'],
    ['waits for opening time', '2027-01-04T03:00:00Z', 2, '2027-01-04T11:00:00.000Z'],
    ['starts on Monday when it arrives on Saturday', '2027-01-09T12:00:00Z', 2, '2027-01-11T11:00:00.000Z'],
    ['spreads 24 hours over three days', '2027-01-04T09:00:00Z', 24, '2027-01-06T17:00:00.000Z'],
  ])('%s', (_, start, hours, expected) => {
    expect(after(start, hours)).toBe(expected);
  });

  it('skips a holiday', () => {
    expect(after('2027-01-04T16:00:00Z', 3, { holidays: [{ date: '2027-01-05' }] })).toBe('2027-01-06T11:00:00.000Z');
  });

  it('follows different hours on different days', () => {
    const days = [...OFFICE_WEEK, { day: 6, from: '09:00', to: '13:00' }];
    expect(after('2027-01-08T16:00:00Z', 6, { days })).toBe('2027-01-11T10:00:00.000Z');
  });

  it('reads the hours in the time zone of the company', () => {
    // 09:00 in Colombo is 03:30 UTC.
    expect(after('2027-01-04T00:00:00Z', 2, { timeZone: 'Asia/Colombo' })).toBe('2027-01-04T05:30:00.000Z');
    // Sunday evening in UTC is already Monday morning in Auckland (UTC+13).
    expect(after('2027-01-03T21:00:00Z', 1, { timeZone: 'Pacific/Auckland' })).toBe('2027-01-03T22:00:00.000Z');
  });

  it('keeps opening time when the clocks change', () => {
    // London moves to summer time on Sunday 28 March 2027.
    expect(after('2027-03-26T16:00:00Z', 2, { timeZone: 'Europe/London' })).toBe('2027-03-29T09:00:00.000Z');
    // New York moves back to winter time on Sunday 7 November 2027.
    expect(after('2027-11-05T20:00:00Z', 2, { timeZone: 'America/New_York' })).toBe('2027-11-08T15:00:00.000Z');
  });

  it('takes 00:00 as the end of the day', () => {
    const days = [{ day: 1, from: '22:00', to: '00:00' }, { day: 2, from: '00:00', to: '00:00' }];
    expect(after('2027-01-04T10:00:00Z', 3, { days })).toBe('2027-01-05T01:00:00.000Z');
    expect(after('2027-01-04T10:00:00Z', 26, { days })).toBe('2027-01-06T00:00:00.000Z');
  });

  it('gives an endless limit a far date instead of searching for ever', () => {
    const started = Date.now();
    const due = calendar({ days: [{ day: 1, from: '09:00', to: '09:01' }] }).add(new Date('2027-01-04T09:00:00Z'), 2147483647 * HOUR);
    expect(due.getUTCFullYear()).toBeGreaterThanOrEqual(2036);
    expect(due.getUTCFullYear()).toBeLessThan(2040);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('measuring working time', () => {
  it.each([
    ['inside one day', '2027-01-04T10:00:00Z', '2027-01-04T12:30:00Z', 2.5],
    ['over a night', '2027-01-04T16:00:00Z', '2027-01-05T10:00:00Z', 2],
    ['over a weekend', '2027-01-08T16:00:00Z', '2027-01-11T10:00:00Z', 2],
    ['only outside working hours', '2027-01-09T10:00:00Z', '2027-01-10T10:00:00Z', 0],
    ['when the end comes first', '2027-01-05T10:00:00Z', '2027-01-04T10:00:00Z', 0],
  ])('%s', (_, start, end, expected) => {
    expect(hoursBetween(start, end)).toBe(expected);
  });

  it('gives back what was added', () => {
    const settings = { timeZone: 'America/New_York', holidays: [{ date: '2027-11-11' }] };
    const start = '2027-11-04T18:00:00Z';
    expect(hoursBetween(start, after(start, 100, settings), settings)).toBe(100);
  });
});

it('counts every hour when a company has no working hours', () => {
  const start = new Date('2027-01-08T16:00:00Z');
  const end = AROUND_THE_CLOCK.add(start, 24 * HOUR);
  expect(end.toISOString()).toBe('2027-01-09T16:00:00.000Z');
  expect(AROUND_THE_CLOCK.between(start, end)).toBe(24 * HOUR);
  expect(AROUND_THE_CLOCK.between(end, start)).toBe(0);
});
