import React from 'react';
import type { MetaStatus } from '../../services/metaAccounts.ts';
import type { Links } from '../../utils/socialAccounts.ts';
import { LinkedInConnection, type LinkedInStatus } from './LinkedInConnection.tsx';
import { MetaConnection } from './MetaConnection.tsx';

export interface SocialStatus {
  linkedin: LinkedInStatus;
  meta: MetaStatus;
  links: Links;
}
interface SocialConnectionsProps {
  workspaceId: string;
  social: SocialStatus;
  /** Only the connection this network needs. */
  only?: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
}

export function SocialConnections({ social, only, ...rest }: SocialConnectionsProps) {
  const one = only === undefined ? null : only === 'LinkedIn' ? 'linkedin' : 'meta';
  return (
    <div className={`grid grid-cols-1 items-start gap-4 ${one ? '' : 'lg:grid-cols-2'}`}>
      {one !== 'meta' && <LinkedInConnection linkedin={social.linkedin} {...rest} />}
      {one !== 'linkedin' && <MetaConnection meta={social.meta} {...rest} />}
    </div>
  );
}
