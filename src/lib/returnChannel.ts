/**
 * Stripe, LinkedIn and Facebook open in a separate tab, because the sign-in session lives in this
 * tab's memory and a full redirect would log the customer out. The page they come back to
 * reports the result to the original tab over a same-origin channel.
 */
const CHANNEL = 'growth-studio-return';

export type ReturnMessage =
  | { type: 'billing'; result: string }
  | { type: 'linkedin' | 'meta'; code: string; state: string; error: string };

export function sendReturnMessage(message: ReturnMessage): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(message);
  channel.close();
}

export function onReturnMessage(handler: (message: ReturnMessage) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e) => handler(e.data as ReturnMessage);
  return () => channel.close();
}

/**
 * Opens a tab straight away (browsers block tabs opened after a network call), then sends it
 * to the address the server returns. A null address means there is nothing to open.
 */
export async function openInNewTab(getUrl: () => Promise<string | null>): Promise<void> {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
  try {
    const url = await getUrl();
    if (url) tab.location.href = url;
    else tab.close();
  } catch (err) {
    tab.close();
    throw err;
  }
}
