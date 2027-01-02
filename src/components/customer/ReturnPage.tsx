import React, { useEffect, useState } from 'react';
import { MultiverseLogo } from '../MultiverseBranding.tsx';
import { sendReturnMessage } from '../../lib/returnChannel.ts';

/** The networks people come back from, by address. */
const SIGN_INS = { '/return/linkedin': ['linkedin', 'LinkedIn'], '/return/meta': ['meta', 'Facebook'] } as const;
const findSignIn = () => SIGN_INS[window.location.pathname as keyof typeof SIGN_INS];

/** Landing page after Stripe, LinkedIn or Facebook. Hands the result to the original tab. */
export function ReturnPage() {
  const [text] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const signIn = findSignIn();
    if (signIn) return params.get('error') ? `${signIn[1]} was not connected.` : `${signIn[1]} sign-in finished.`;
    if (window.location.pathname === '/return/facebook-data') return 'Your Facebook data was deleted from this app.';
    if (params.get('result') === 'success') return 'Thank you. Your payment is being confirmed.';
    return params.get('result') === 'cancelled' ? 'Payment cancelled. You have not been charged.' : 'Billing closed.';
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const signIn = findSignIn();
    const code = params.get('code') ?? '';
    const error = params.get('error') ?? '';
    if (signIn && (code || error)) {
      sendReturnMessage({ type: signIn[0], code, state: params.get('state') ?? '', error });
    } else if (window.location.pathname === '/return/billing') {
      sendReturnMessage({ type: 'billing', result: params.get('result') ?? '' });
    }
    // Do not leave a one-time sign-in code in the address bar or history.
    window.history.replaceState(null, '', window.location.pathname + (signIn ? '' : window.location.search));
  }, []);

  return (
    <div className="min-h-screen cockpit-bg flex items-center justify-center p-6 text-center">
      <div className="max-w-sm space-y-3 text-slate-200">
        <MultiverseLogo className="h-10 w-10 mx-auto" />
        <h1 className="font-display text-xl font-bold">{text}</h1>
        <p className="text-sm text-slate-400">{window.location.pathname === '/return/facebook-data' ? 'The connection, its key, and the comments and messages that came through it are gone. Posts at Facebook and Instagram stay there.' : 'Close this tab and go back to your Growth Studio tab.'}</p>
        <button
          type="button"
          onClick={() => window.close()}
          className="btn-main px-4 py-2 text-sm font-semibold cursor-pointer"
        >
          Close this tab
        </button>
      </div>
    </div>
  );
}
