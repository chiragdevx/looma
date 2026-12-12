import React, { useState, useEffect, useRef } from 'react';
import { useGlobalFilters } from '../../context/GlobalFilterContext';
import { useSyncContext } from '../../context/SyncContext';
import { api } from '../../utils/api';
import OverviewAiChatBar from '../ai/OverviewAiChatBar';

export default function CommandCenterView() {
  const { filterParams } = useGlobalFilters();
  const { refreshCounter } = useSyncContext();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    loadOverviewData();
  }, [filterParams.preset, filterParams.startDate, filterParams.endDate, filterParams.productId, filterParams.channel, filterParams.paymentMode, refreshCounter]);

  const loadOverviewData = async () => {
    const currentSeq = ++requestSeqRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      let resData = null;
      const ch = (filterParams.channel || '').toLowerCase();

      if (ch === 'shopify') {
        // Scoped specifically to Shopify Commerce to avoid unnecessary API reads
        const commRes = await api.getIntelligenceCommerce(filterParams);
        resData = {
          channel: 'shopify',
          kpis: commRes?.kpis || {},
          productRanking: commRes?.productRanking || [],
          salesTrend: commRes?.salesTrend || [],
          recentOrders: commRes?.recentOrders || [],
          alerts: []
        };
      } else if (ch === 'shiprocket') {
        // Scoped specifically to Shiprocket Logistics to avoid unnecessary API reads
        const logRes = await api.getIntelligenceLogistics(filterParams);
        resData = {
          channel: 'shiprocket',
          kpis: {
            totalShipments: logRes?.selectedCohort?.cohortShipments || logRes?.kpis?.totalShipments || 0,
            deliveredShipments: logRes?.selectedCohort?.deliveredShipments || logRes?.kpis?.deliveredShipments || 0,
            deliveryRate: logRes?.selectedCohort?.observedDeliveryRate ?? logRes?.kpis?.deliveryRate ?? 0,
            rtoShipments: logRes?.selectedCohort?.rtoShipments || 0,
            rtoRate: logRes?.selectedCohort?.rtoRate ?? 0,
            ndrShipments: logRes?.selectedCohort?.ndrShipments || 0,
            totalFreight: logRes?.selectedCohort?.totalFreight || logRes?.kpis?.totalFreight || 0
          },
          selectedCohort: logRes?.selectedCohort,
          alerts: []
        };
      } else if (ch === 'marketing') {
        // Scoped specifically to Meta Ads to avoid unnecessary API reads
        const mktRes = await api.getIntelligenceMarketing(filterParams);
        resData = {
          channel: 'marketing',
          kpis: mktRes?.kpis || {},
          campaignBreakdown: mktRes?.campaignBreakdown || [],
          alerts: []
        };
      } else {
        // Unified cross-channel overview
        const overviewRes = await api.getIntelligenceOverview(filterParams);
        resData = overviewRes || {};
      }

      if (currentSeq !== requestSeqRef.current) {
        return; // Discard out-of-order stale responses
      }
      setData(resData);
    } catch (err) {
      if (currentSeq === requestSeqRef.current && !controller.signal.aborted) {
        console.error('CommandCenter error:', err);
        setError(err.message || 'Failed to load executive overview');
      }
    } finally {
      if (currentSeq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  return (
    <div className="w-full min-h-[calc(100vh-70px)] flex flex-col justify-start px-4 sm:px-6">
      {error ? (
        <div className="max-w-md mx-auto my-8 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400 text-xs font-medium text-center">
          <p className="font-bold">Failed to load store data</p>
          <p className="mt-1">{error}</p>
          <button 
            onClick={loadOverviewData}
            className="mt-3 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 transition active:scale-95"
          >
            Retry
          </button>
        </div>
      ) : (
        <OverviewAiChatBar 
          overviewData={data} 
          isLoadingData={isLoading}
          filterParams={filterParams} 
        />
      )}
    </div>
  );
}
