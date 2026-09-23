import { createContext, useCallback, useContext, useState } from "react";
import { api } from "./api.js";

const ShopContext = createContext(null);

export function ShopProvider({ children }) {
  const [shopperId, setShopperId] = useState(null);
  const [cartCount, setCartCount] = useState(0);
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((msg) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  const logEvent = useCallback(
    async (productId, eventType) => {
      if (!shopperId) return;
      try {
        await api.logEvent(shopperId, productId, eventType);
        if (eventType === "cart") {
          setCartCount((c) => c + 1);
          pushToast(`Added to cart · live signal recorded for ${shopperId}`);
        } else if (eventType === "purchase") {
          pushToast(`Purchased · recommendations will re-rank instantly`);
        } else if (eventType === "view") {
          pushToast(`Viewing recorded · ${shopperId}`);
        }
      } catch (e) {
        console.error(e);
      }
    },
    [shopperId, pushToast]
  );

  return (
    <ShopContext.Provider value={{ shopperId, setShopperId, cartCount, toasts, logEvent, pushToast }}>
      {children}
    </ShopContext.Provider>
  );
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used within ShopProvider");
  return ctx;
}
