import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AnonymousIdentity, Identity } from '@icp-sdk/core/agent';
import { useQueryClient } from '@tanstack/react-query';

interface IIdentityContext {
  identity: Identity;
  setIdentity: (value: Identity) => void;
}

const IdentityContext = createContext<IIdentityContext>({
  identity: new AnonymousIdentity(),
  setIdentity: () => null,
});

interface IdentityProviderProps {
  children: React.ReactNode;
}

export const IdentityProvider = ({ children }: IdentityProviderProps) => {
  const [identity, setIdentity] = useState<Identity>(new AnonymousIdentity());
  const queryClient = useQueryClient();
  const principalText = useMemo(() => identity?.getPrincipal?.().toText?.() ?? '2vxsx-fae', [identity]);

  // Centralized cache invalidation on identity change (exclude price-history)
  useEffect(() => {
    if (!principalText) return;
    // Invalidate identity-scoped queries so the active tab refreshes immediately
    try {
      queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
      queryClient.invalidateQueries({ queryKey: ['myCredits'] });
      queryClient.invalidateQueries({ queryKey: ['myBids'] });
      queryClient.invalidateQueries({ queryKey: ['myAsks'] });
      queryClient.invalidateQueries({ queryKey: ['dark-order-books'] });
      queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
      queryClient.invalidateQueries({ queryKey: ['transaction-history'] });
      queryClient.invalidateQueries({ queryKey: ['myPoints'] });
      queryClient.invalidateQueries({ queryKey: ['userSettings'] });
    } catch (_e) {
      // no-op
    }
  }, [principalText, queryClient]);

  return <IdentityContext.Provider value={{ identity, setIdentity }}>{children}</IdentityContext.Provider>;
};

export const useIdentity = () => useContext(IdentityContext);
