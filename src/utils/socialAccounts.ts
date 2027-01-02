/** Networks the app can publish to by itself, once the customer connected an account. */
export const AUTO_NETWORKS = ['LinkedIn', 'Facebook', 'Instagram'] as const;
export type AutoNetwork = (typeof AUTO_NETWORKS)[number];
/** A network that is not in here is not connected. */
export type Links = Partial<Record<AutoNetwork, 'live' | 'expired'>>;

export const isAutoNetwork = (platform: string): platform is AutoNetwork => (AUTO_NETWORKS as readonly string[]).includes(platform);
export const linkOf = (links: Links, platform: string) => (isAutoNetwork(platform) ? links[platform] : undefined);
/** The app posts here by itself as soon as a post is approved and due. */
export const goesOutAlone = (links: Links, platform: string) => linkOf(links, platform) === 'live';
/** How a connection is stored. */
export const connectionKey = (network: AutoNetwork) => network.toLowerCase();

export function readLinks(rows: Array<{ platform: string; expiresAt: Date }>, now: Date): Links {
  const links: Links = {};
  for (const network of AUTO_NETWORKS) {
    const row = rows.find((r) => r.platform === connectionKey(network));
    if (row) links[network] = row.expiresAt > now ? 'live' : 'expired';
  }
  return links;
}
export const liveNetworks = (links: Links): AutoNetwork[] => AUTO_NETWORKS.filter((n) => links[n] === 'live');
