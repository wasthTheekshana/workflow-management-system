const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

// Ten years: a limit that long never comes due, and the search has to end.
const MAX_DAYS_AHEAD = 3660;

// Midnight at the end of a day is written 00:00, as in "from 14:00 to 00:00".
const opensAt = ({ from }) => toMinutes(from);
const closesAt = ({ to }) => toMinutes(to) || 24 * 60;

function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// Local times are held as if they were UTC, so that adding a day is always
// adding 24 hours, whatever the clocks do in that time zone.
function createZone(timeZone) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const offsetAt = (instant) => {
    const part = Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    const local = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
    return local - Math.floor(instant / 1000) * 1000;
  };
  return {
    toLocal: (instant) => instant + offsetAt(instant),
    // The offset is looked up twice because the first guess can fall on the
    // other side of a clock change.
    toInstant: (local) => local - offsetAt(local - offsetAt(local)),
  };
}

// `days`: [{ day: 0-6 from Sunday, from: '09:00', to: '17:00' }], working days
// only. `holidays`: [{ date: '2027-01-14' }].
function createCalendar({ timeZone, days, holidays }) {
  const zone = createZone(timeZone);
  const hoursByDay = new Map(days.map((hours) => [hours.day, hours]));
  const closedDates = new Set(holidays.map((holiday) => holiday.date));
  const known = new Map();

  // The working period of a local day as instants, or null on a day off.
  function periodOf(localDay) {
    if (!known.has(localDay)) {
      const date = new Date(localDay);
      const hours = closedDates.has(date.toISOString().slice(0, 10)) ? null : hoursByDay.get(date.getUTCDay());
      known.set(
        localDay,
        hours
          ? { start: zone.toInstant(localDay + opensAt(hours) * MINUTE), end: zone.toInstant(localDay + closesAt(hours) * MINUTE) }
          : null,
      );
    }
    return known.get(localDay);
  }

  const localDayOf = (instant) => Math.floor(zone.toLocal(instant) / DAY) * DAY;

  function add(start, milliseconds) {
    const from = start.getTime();
    const firstDay = localDayOf(from);
    const lastDay = firstDay + MAX_DAYS_AHEAD * DAY;
    let left = milliseconds;
    for (let day = firstDay; day < lastDay; day += DAY) {
      const period = periodOf(day);
      if (!period || period.end <= from) continue;
      const begins = Math.max(period.start, from);
      if (begins + left <= period.end) return new Date(begins + left);
      left -= period.end - begins;
    }
    return new Date(zone.toInstant(lastDay));
  }

  function between(start, end) {
    let total = 0;
    for (let day = localDayOf(start.getTime()); day <= end.getTime() + DAY; day += DAY) {
      const period = periodOf(day);
      if (period) total += Math.max(0, Math.min(period.end, end.getTime()) - Math.max(period.start, start.getTime()));
    }
    return total;
  }

  return { add, between };
}

// For companies that have not set working hours.
const AROUND_THE_CLOCK = {
  add: (start, milliseconds) => new Date(start.getTime() + milliseconds),
  between: (start, end) => Math.max(0, end.getTime() - start.getTime()),
};

module.exports = { createCalendar, AROUND_THE_CLOCK };
