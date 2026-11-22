// The few Google Calendar API v3 calls the sync needs (spec §8.5), over fetch. Scopes requested
// are the narrowest that do the job (lib/google/calendarConnect.ts): the calendar list, read-only,
// and events on calendars the person OWNS. Nothing here reads another calendar.

const API = 'https://www.googleapis.com/calendar/v3'

/**
 * The Google event id klnda uses for an appointment. Google accepts ids chosen by the client
 * (characters a-v and 0-9, 5 to 1024 long); a uuid's hex digits qualify. Deriving it from the
 * appointment makes creation idempotent: if the event was created but storing its id failed, the
 * next attempt meets the same id (409) and updates it instead of creating a duplicate.
 */
export function eventIdFor(appointmentId: string): string {
  return `klnda${appointmentId.replace(/-/g, '').toLowerCase()}`.replace(/[^a-v0-9]/g, '')
}

/** Marks the events klnda created, so the import never counts them as outside commitments. */
export const KLNDA_EVENT_PROPERTY = 'klndaAppointmentId'

export class GoogleApiError extends Error {
  constructor(
    readonly operation: string,
    readonly status: number,
  ) {
    super(`google calendar ${operation} failed (HTTP ${status})`)
  }
}

export interface OwnedCalendar {
  id: string
  name: string
  primary: boolean
}

export interface CalendarEventInput {
  appointmentId: string
  summary: string
  description: string
  location: string
  start: Date
  end: Date
  timeZone: string
}

export interface BusyEvent {
  id: string
  start: Date
  end: Date
}

export interface GoogleCalendarApi {
  listOwnedCalendars(accessToken: string): Promise<OwnedCalendar[]>
  /** Brings the event to this content, creating it under `eventId` if needed. Returns the event id. */
  putEvent(accessToken: string, calendarId: string, eventId: string | null, event: CalendarEventInput): Promise<string>
  /** Deletes the event. One that is already gone counts as deleted. */
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>
  /** Events that make the calendar busy between the two instants, klnda's own excluded. */
  listBusy(accessToken: string, calendarId: string, from: Date, to: Date, timeZone: string): Promise<BusyEvent[]>
  watch(accessToken: string, calendarId: string, channel: { id: string; token: string; address: string }): Promise<{ resourceId: string; expiresAt: Date }>
  stopChannel(accessToken: string, channelId: string, resourceId: string): Promise<void>
}

interface RawEvent {
  id?: string
  status?: string
  transparency?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  extendedProperties?: { private?: Record<string, string> }
}

/** Midnight of a calendar date in a time zone, as an instant. */
function startOfDateIn(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const asUtc = Date.UTC(y, m - 1, d)
  // The zone's offset at that moment: format the UTC instant in the zone and measure the gap.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(asUtc))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const localAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return new Date(asUtc - (localAsUtc - asUtc))
}

/** The busy interval an event occupies, or undefined when it does not make the calendar busy. */
export function busyIntervalOf(event: RawEvent, timeZone: string): BusyEvent | undefined {
  if (!event.id || event.status === 'cancelled') return undefined
  // "Disponible" in Google: the owner said this does not block their time.
  if (event.transparency === 'transparent') return undefined
  if (event.extendedProperties?.private?.[KLNDA_EVENT_PROPERTY]) return undefined
  const start = event.start?.dateTime ? new Date(event.start.dateTime) : event.start?.date ? startOfDateIn(event.start.date, timeZone) : undefined
  const end = event.end?.dateTime ? new Date(event.end.dateTime) : event.end?.date ? startOfDateIn(event.end.date, timeZone) : undefined
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return undefined
  return { id: event.id, start, end }
}

export class HttpGoogleCalendarApi implements GoogleCalendarApi {
  constructor(private readonly options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {}

  private async call(operation: string, accessToken: string, url: string, init: RequestInit = {}): Promise<Response> {
    const response = await (this.options.fetchImpl ?? fetch)(url, {
      ...init,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
    })
    if (!response.ok) throw new GoogleApiError(operation, response.status)
    return response
  }

  async listOwnedCalendars(accessToken: string): Promise<OwnedCalendar[]> {
    const calendars: OwnedCalendar[] = []
    let pageToken: string | undefined
    do {
      const url = new URL(`${API}/users/me/calendarList`)
      url.searchParams.set('minAccessRole', 'owner')
      url.searchParams.set('showHidden', 'false')
      if (pageToken) url.searchParams.set('pageToken', pageToken)
      const json = (await (await this.call('calendarList.list', accessToken, url.toString())).json()) as {
        items?: { id?: string; summary?: string; summaryOverride?: string; primary?: boolean }[]
        nextPageToken?: string
      }
      for (const item of json.items ?? []) {
        if (item.id) calendars.push({ id: item.id, name: item.summaryOverride ?? item.summary ?? item.id, primary: item.primary === true })
      }
      pageToken = json.nextPageToken
    } while (pageToken)
    return calendars
  }

  async putEvent(accessToken: string, calendarId: string, eventId: string | null, event: CalendarEventInput): Promise<string> {
    const id = eventId ?? eventIdFor(event.appointmentId)
    const body = JSON.stringify({
      id,
      // An event deleted by hand in Google keeps its id as "cancelled"; updating it brings it back.
      status: 'confirmed',
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: { dateTime: event.start.toISOString(), timeZone: event.timeZone },
      end: { dateTime: event.end.toISOString(), timeZone: event.timeZone },
      extendedProperties: { private: { [KLNDA_EVENT_PROPERTY]: event.appointmentId } },
      // The owner's own copy: no invitation is sent to anyone.
      guestsCanSeeOtherGuests: false,
    })
    const base = `${API}/calendars/${encodeURIComponent(calendarId)}/events`
    const update = async () => {
      const res = await this.call('events.update', accessToken, `${base}/${encodeURIComponent(id)}?sendUpdates=none`, { method: 'PUT', body })
      return ((await res.json()) as { id: string }).id
    }
    if (eventId) {
      try {
        return await update()
      } catch (err) {
        // Gone for good on Google's side: create it again under the same id.
        if (!(err instanceof GoogleApiError) || (err.status !== 404 && err.status !== 410)) throw err
      }
    }
    try {
      const res = await this.call('events.insert', accessToken, `${base}?sendUpdates=none`, { method: 'POST', body })
      return ((await res.json()) as { id: string }).id
    } catch (err) {
      // 409: an event with this id exists already, from an attempt whose id was never stored.
      if (err instanceof GoogleApiError && err.status === 409) return update()
      throw err
    }
  }

  async deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
    try {
      await this.call(
        'events.delete',
        accessToken,
        `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`,
        { method: 'DELETE' },
      )
    } catch (err) {
      if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) return
      throw err
    }
  }

  async listBusy(accessToken: string, calendarId: string, from: Date, to: Date, timeZone: string): Promise<BusyEvent[]> {
    const busy: BusyEvent[] = []
    let pageToken: string | undefined
    do {
      const url = new URL(`${API}/calendars/${encodeURIComponent(calendarId)}/events`)
      url.searchParams.set('timeMin', from.toISOString())
      url.searchParams.set('timeMax', to.toISOString())
      url.searchParams.set('singleEvents', 'true')
      url.searchParams.set('maxResults', '2500')
      // Only what is needed to know when the calendar is busy: no titles, attendees or notes.
      url.searchParams.set('fields', 'nextPageToken,items(id,status,transparency,start,end,extendedProperties/private)')
      if (pageToken) url.searchParams.set('pageToken', pageToken)
      const json = (await (await this.call('events.list', accessToken, url.toString())).json()) as { items?: RawEvent[]; nextPageToken?: string }
      for (const item of json.items ?? []) {
        const interval = busyIntervalOf(item, timeZone)
        if (interval) busy.push(interval)
      }
      pageToken = json.nextPageToken
    } while (pageToken)
    return busy
  }

  async watch(accessToken: string, calendarId: string, channel: { id: string; token: string; address: string }) {
    const res = await this.call('events.watch', accessToken, `${API}/calendars/${encodeURIComponent(calendarId)}/events/watch`, {
      method: 'POST',
      body: JSON.stringify({ id: channel.id, type: 'web_hook', address: channel.address, token: channel.token }),
    })
    const json = (await res.json()) as { resourceId?: string; expiration?: string }
    if (!json.resourceId) throw new GoogleApiError('events.watch', res.status)
    return { resourceId: json.resourceId, expiresAt: new Date(Number(json.expiration ?? Date.now() + 7 * 86_400_000)) }
  }

  async stopChannel(accessToken: string, channelId: string, resourceId: string): Promise<void> {
    try {
      await this.call('channels.stop', accessToken, `${API}/channels/stop`, { method: 'POST', body: JSON.stringify({ id: channelId, resourceId }) })
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 404) return
      throw err
    }
  }
}
