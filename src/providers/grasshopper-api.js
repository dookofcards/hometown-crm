// Read-only access to Grasshopper's data API, using the auth token of the
// running desktop app. No clicks in the app's UI are needed.
import { getPage } from './grasshopper.js';

const UI = 'https://unified-inbox.us.grasshopper.com';
const FILTERS = encodeURIComponent('Text,Call,Voicemail,Fax');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens a session: resolves account ids and returns API helpers. */
export async function openSession() {
  const page = await getPage();
  const { mapi, params } = await page.evaluate(() => ({
    mapi: window.GhWebClientData.getMapiURL(),
    params: window.GhWebClientData.getDeviceUrlParams(),
  }));

  async function call(url, { method = 'GET', body } = {}) {
    for (let attempt = 1; ; attempt++) {
      const r = await page.evaluate(async ({ url, method, body }) => {
        const res = await fetch(url, {
          method,
          headers: {
            // Read fresh each call so token refreshes in the app carry over.
            Authorization: 'OAuth ' + window.GhWebClientData.getClientUserAuthToken(),
            Accept: 'application/json',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, text: await res.text() };
      }, { url, method, body });
      if (r.status === 200) return r.text ? JSON.parse(r.text) : null;
      if (attempt >= 3 || (r.status >= 400 && r.status < 500 && r.status !== 429)) {
        throw new Error(`${method} ${url.split('?')[0]} -> ${r.status} ${r.text.slice(0, 200)}`);
      }
      await sleep(2000 * attempt);
    }
  }

  const user = await call(`${mapi}/users/details?${params}`);
  const vpsId = user.VpsId;
  const extensionIds = user.ExtensionIds;
  const accessPoints = await call(`${mapi}/vps/${vpsId}/accessPoints?${params}`);
  const vpsNumber = accessPoints.find((a) => a.IsSmsEnabled)?.Number ?? accessPoints[0]?.Number;
  const vps = encodeURIComponent(vpsNumber);
  const pageTs = (items) => Math.floor(Number(items.at(-1).epochTime) / 1000);

  return {
    vpsId, vpsNumber, extensionIds,

    /** One page (50) of conversations, newest first. Pass the previous page's last item to continue. */
    conversationsPage: ({ archived = false, before } = {}) => call(
      `${UI}/unifiedview/conversations?vpsNumber=${vps}&version=3&limit=50${archived ? '&isArchived=true' : ''}`
      + `${before ? `&filterTimeStamp=${pageTs([before])}` : ''}&itemFilters=${FILTERS}&${params}`),

    /** Every conversation (active + archived). */
    async allConversations() {
      const all = [];
      for (const archived of [false, true]) {
        let before = null;
        for (;;) {
          const page = await this.conversationsPage({ archived, before });
          if (!page?.length) break;
          all.push(...page);
          if (page.length < 50 || (before && pageTs(page) === pageTs([before]))) break;
          before = page.at(-1);
          await sleep(300);
        }
      }
      return all;
    },

    /** Timeline for one number, newest first. Stops early once items are older than `sinceEpochMs`. */
    async timeline(otherNumber, { sinceEpochMs = 0 } = {}) {
      const items = [];
      let ts = 0;
      for (;;) {
        const page = await call(`${UI}/unifiedview/timelines?vpsNumber=${vps}&limit=50&otherNumber=${encodeURIComponent(otherNumber)}`
          + `&itemFilters=${FILTERS}&filterTimeStamp=${ts}&${params}`);
        if (!page?.length) break;
        items.push(...page);
        const next = pageTs(page);
        if (page.length < 50 || next === ts || Number(page.at(-1).epochTime) < sinceEpochMs) break;
        ts = next;
        await sleep(250);
      }
      return items.filter((i) => Number(i.epochTime) > sinceEpochMs);
    },

    callLogs: () => call(`${UI}/calllogs/fetch?${params}`, { method: 'POST', body: { extensionIds, maxResultCount: 5000 } }),
    voicemails: () => call(`${mapi}/vps/${vpsId}/extensions/${extensionIds[0]}/messages/multilist?${params}`, {
      method: 'POST', body: { multipleExtensions: extensionIds, numResults: 5000 },
    }),
    contacts: () => call(`${UI}/contacts/v3/fetch?${params}`),
    blocked: () => call(`${mapi}/vps/${vpsId}/blockednumbers?${params}`),
    transcript: (callGroupId) => call(`${mapi}/vps/${vpsId}/recording/GetTranscript?${params}&callGroupId=${callGroupId}`, { method: 'POST' }),
  };
}
