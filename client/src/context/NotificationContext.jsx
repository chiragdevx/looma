import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const [dismissedIds, setDismissedIds] = useState(new Set());

  const upsertNotification = useCallback((notif) => {
    if (!notif || !notif.id) return;
    setNotifications(prev => {
      const existingIdx = prev.findIndex(n => n.id === notif.id);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], ...notif, timestamp: notif.timestamp || Date.now() };
        return updated;
      }
      return [...prev, { ...notif, timestamp: notif.timestamp || Date.now() }];
    });
  }, []);

  const removeNotification = useCallback((id) => {
    if (!id) return;
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const dismissNotification = useCallback((id) => {
    if (!id) return;
    setDismissedIds(prev => new Set(prev).add(id));
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
    setDismissedIds(new Set());
  }, []);

  // Filter out dismissed notifications
  const activeNotifications = useMemo(() => {
    return notifications.filter(n => !dismissedIds.has(n.id));
  }, [notifications, dismissedIds]);

  const value = useMemo(() => ({
    notifications: activeNotifications,
    rawNotifications: notifications,
    upsertNotification,
    removeNotification,
    dismissNotification,
    clearAll
  }), [activeNotifications, notifications, upsertNotification, removeNotification, dismissNotification, clearAll]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    return {
      notifications: [],
      rawNotifications: [],
      upsertNotification: () => {},
      removeNotification: () => {},
      dismissNotification: () => {},
      clearAll: () => {}
    };
  }
  return context;
}

export const useNotification = useNotifications;
