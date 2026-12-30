import React, { useEffect, useState } from 'react';
import { MultiverseLogo } from '../MultiverseBranding.tsx';
import { sendReturnMessage } from '../../lib/returnChannel.ts';

/** Landing page after Stripe or LinkedIn. Hands the result to the original tab. */
export function ReturnPage() {
  const [text] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === '/return/linkedin') {
      return params.get('error') ? 'LinkedIn was not connected.' : 'LinkedIn sign-in finished.';
    }
    if (params.get('result') === 'success') return 'Thank you. Your payment is being confirmed.';
    return params.get('result') === 'cancelled' ? 'Payment cancelled. You have not been charged.' : 'Billing closed.';
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const isLinkedIn = window.location.pathname === '/return/linkedin';
    const code = params.get('code') ?? '';
    const error = params.get('error') ?? '';
    if (isLinkedIn && (code || error)) {
      sendReturnMessage({ type: 'linkedin', code, state: params.get('state') ?? '', error });
    } else if (!isLinkedIn) {
      sendReturnMessage({ type: 'billing', result: params.get('result') ?? '' });
    }
    // Do not leave a one-time sign-in code in the address bar or history.
    window.history.replaceState(null, '', window.location.pathname + (isLinkedIn ? '' : window.location.search));
  }, []);

  return (
    <div className="min-h-screen cockpit-bg flex items-center justify-center p-6 text-center">
      <div className="max-w-sm space-y-3 text-slate-200">
        <MultiverseLogo className="h-10 w-10 mx-auto" />
        <h1 className="font-display text-xl font-bold">{text}</h1>
        <p className="text-sm text-slate-400">Close this tab and go back to your Growth Studio tab.</p>
        <button
          type="button"
          onClick={() => window.close()}
          className="rounded-lg bg-orange-500 hover:bg-orange-400 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
        >
          Close this tab
        </button>
      </div>
    </div>
  );
}
