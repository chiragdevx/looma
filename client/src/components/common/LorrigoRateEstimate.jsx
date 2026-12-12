import { useEffect, useState } from 'react';
import { api } from '../../utils/api';

export function useLorrigoRateEstimate({ filters, revision, enabled = true }) {
  const selection = JSON.stringify(filters);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    api.getLorrigoRateEstimate(JSON.parse(selection))
      .then(response => { if (current) setResult({ selection, revision, estimate: response?.estimate }); })
      .catch(() => { if (current) setResult({ selection, revision, estimate: null }); });
    return () => { current = false; };
  }, [selection, revision, enabled]);
  const ready = enabled && result?.selection === selection && result.revision === revision;
  return { estimate: ready ? result.estimate : null, loading: enabled && !ready };
}

export function useLorrigoFreightEvidence({ filters, revision, enabled }) {
  const selection = JSON.stringify(filters);
  const [walletResult, setWalletResult] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    api.getLorrigoWalletActivity(JSON.parse(selection))
      .then(data => { if (current) setWalletResult({ selection, revision, evidence: data }); })
      .catch(() => { if (current) setWalletResult({ selection, revision, evidence: null }); });
    return () => { current = false; };
  }, [selection, revision, enabled]);
  const loaded = enabled && walletResult?.selection === selection && walletResult.revision === revision;
  return (loaded && walletResult.evidence) || {};
}
